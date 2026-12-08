import { createHash, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { copyFile, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'

import { readZip, createZip } from './zip.js'

let Schema
try {
  const mod = await import('@deepseek-ai/schemastery')
  Schema = mod.default ?? mod
} catch {
  // Fallback: a minimal Standard Schema-compatible builder when schemastery is not resolvable.
  const wrap = (validate) => ({
    '~standard': { version: 1, vendor: 'skill-hub', validate },
    default(value) { return wrap((v) => validate(v === undefined ? value : v)) },
    loose() { return this },
    optional() { return this },
  })
  Schema = {
    string: () => wrap((v) => ({ value: v == null ? '' : String(v) })),
    boolean: () => wrap((v) => ({ value: v === true || v === 'true' })),
    number: () => wrap((v) => ({ value: v == null || Number.isNaN(Number(v)) ? 0 : Number(v) })),
    array: () => wrap((v) => ({ value: Array.isArray(v) ? v : [] })),
    object: () => wrap((v) => ({ value: v && typeof v === 'object' && !Array.isArray(v) ? v : {} })),
  }
}

// Module-level, per-process progress state. Keyed by operation token so the UI
// can poll /progress while install/update runs. Bounded: each entry self-expires.
const progressStore = new Map()
function progressSet(token, data) {
  if (!token) return
  progressStore.set(token, { ts: Date.now(), ...data })
}
function progressGet(token) {
  if (!token) return null
  const p = progressStore.get(token)
  if (!p) return null
  if (Date.now() - p.ts > 10 * 60 * 1000) { progressStore.delete(token); return null }
  return p
}
function progressClear(token) {
  if (token) progressStore.delete(token)
}

const DEFAULTS = {
  serverUrl: 'http://192.168.1.10:8000/skills',
  // Portable default: ~/.agents/skills on every OS (Windows: C:\Users\<user>\.agents\skills).
  skillsDir: join(homedir(), '.agents', 'skills'),
  tokenRef: 'SKILLHUB_PUBLISH_TOKEN',
  publishedSkills: [],
  autoUpdate: false,
}

export const Config = Schema.object({
  serverUrl: Schema.string().default(DEFAULTS.serverUrl),
  skillsDir: Schema.string().default(DEFAULTS.skillsDir),
  tokenRef: Schema.string().default(DEFAULTS.tokenRef),
  publishedSkills: Schema.array(Schema.string()).default([]),
}).loose()

const EXCLUDE_DIRS = new Set(['logs', '__pycache__', '.git'])
const EXCLUDE_FILES = new Set(['updated.txt'])
const EXCLUDE_SUFFIX = ['.pyc']
const WEB_PREFIX = '/skill-hub/api'

/**
 * Persisted address file. configEditor.edit() does not leave a readable value
 * in any of the profile's text config, so we keep our own small JSON file in
 * DSH_HOME to survive restarts. Falls back to ~/.dsh then the OS home dir.
 */
function configFilePath() {
  const roots = [process.env.DSH_HOME, join(homedir(), '.dsh'), homedir()].filter(Boolean)
  for (const root of roots) {
    try { return join(root, 'skill-hub-config.json') } catch { /* try next */ }
  }
  return join(tmpdir(), 'skill-hub-config.json')
}

function loadPersistedConfig() {
  try {
    const parsed = JSON.parse(readFileSync(configFilePath(), 'utf8'))
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

async function savePersistedConfig(patch) {
  const file = configFilePath()
  const merged = { ...loadPersistedConfig(), ...patch }
  await mkdir(join(file, '..'), { recursive: true })
  await writeFile(file, JSON.stringify(merged, null, 2), 'utf8')
}

function sha256(buf) {
  return createHash('sha256').update(buf).digest('hex')
}

function joinUrl(base, path) {
  return `${String(base).replace(/\/+$/, '')}${path}`
}

function safeName(name) {
  return typeof name === 'string' && /^[A-Za-z0-9._-]+$/.test(name) && name !== '.' && name !== '..'
}

async function httpFetch(url, options = {}) {
  const res = await fetch(url, { ...options, signal: options.signal })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`HTTP ${res.status} ${res.statusText} for ${url}${text ? `: ${text.slice(0, 300)}` : ''}`)
  }
  return res
}

/** Resolve the publish token: credential ref first, then environment variable. */
async function resolveToken(ctx, config) {
  const ref = config.tokenRef || DEFAULTS.tokenRef
  if (ctx.credentials && typeof ctx.credentials.resolve === 'function' && ref) {
    try {
      const resolved = await ctx.credentials.resolve(ref)
      if (resolved) {
        const value = typeof resolved === 'string'
          ? resolved
          : (resolved.value ?? resolved.token ?? resolved.secret)
        if (typeof value === 'string' && value) return value
      }
    } catch {
      // fall through to env
    }
  }
  const fromEnv = process.env[ref] || process.env.SKILLHUB_PUBLISH_TOKEN
  if (fromEnv) return fromEnv
  throw new Error('No publish token: set a credential ref or the SKILLHUB_PUBLISH_TOKEN environment variable')
}

async function collectFiles(root, rel = '', out = []) {
  const entries = await readdir(join(root, rel), { withFileTypes: true })
  for (const entry of entries) {
    const child = rel ? `${rel}/${entry.name}` : entry.name
    if (entry.isDirectory()) {
      if (EXCLUDE_DIRS.has(entry.name) || entry.name.startsWith('.')) continue
      await collectFiles(root, child, out)
    } else if (entry.isFile()) {
      if (EXCLUDE_FILES.has(entry.name) || EXCLUDE_SUFFIX.some((s) => entry.name.endsWith(s))) continue
      out.push({ name: child, data: await readFile(join(root, child)) })
    }
  }
  return out
}

function isUnder(base, target) {
  const rel = target.slice(base.length)
  return rel === '' || rel.startsWith(sep) || rel.startsWith('/')
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms))
}

/** Recursive copy used when rename cannot cross a device boundary (EXDEV). */
async function copyDir(src, dst) {
  await mkdir(dst, { recursive: true })
  for (const entry of await readdir(src, { withFileTypes: true })) {
    const from = join(src, entry.name)
    const to = join(dst, entry.name)
    if (entry.isDirectory()) await copyDir(from, to)
    else if (entry.isFile()) await copyFile(from, to)
  }
}

/**
 * Move a directory robustly. Windows `rename` fails with:
 *  - EXDEV when src/dst are on different drives (e.g. TEMP on D:, skills on C:)
 *  - EPERM/EBUSY when a file is briefly locked by an antivirus/indexer/watcher.
 * We retry transient locks, then fall back to copy+delete which works across
 * devices. The destination is only considered ready after the move succeeds.
 */
async function moveDir(src, dst) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      await rename(src, dst)
      return
    } catch (err) {
      if (err.code === 'EXDEV') break // never going to work across devices
      if (err.code !== 'EPERM' && err.code !== 'EBUSY' && err.code !== 'ENOTEMPTY') throw err
      await sleep(150 * (attempt + 1))
    }
  }
  // Fallback: copy then delete source (same result, works across drives).
  await copyDir(src, dst)
  await rm(src, { recursive: true, force: true })
}

/** Extract only the expected top-level skill directory, rejecting path traversal. */
async function extractSkill(buffer, target, expectedName) {
  const entries = readZip(buffer)
  for (const entry of entries) {
    if (entry.name.includes('\\') || entry.name.startsWith('/')) {
      throw new Error(`unsafe zip entry name: ${entry.name}`)
    }
  }
  await mkdir(target, { recursive: true })
  // Stage AND back up on the same drive as the target so the final rename never
  // crosses a device boundary — this fixes EXDEV when TEMP is on another drive.
  const stage = join(target, `.dsh-skill-hub-stage-${randomUUID()}`)
  await mkdir(stage, { recursive: true })
  try {
    for (const entry of entries) {
      const parts = entry.name.split('/')
      if (parts[0] !== expectedName) continue
      const safeParts = parts.filter((p) => p !== '' && p !== '.' && p !== '..')
      if (safeParts.length !== parts.length) throw new Error(`unsafe zip entry name: ${entry.name}`)
      const dest = join(stage, ...safeParts)
      if (!isUnder(stage, dest)) throw new Error(`unsafe zip entry name: ${entry.name}`)
      await mkdir(join(dest, '..'), { recursive: true })
      await writeFile(dest, entry.data)
    }
    const src = join(stage, expectedName)
    try {
      await stat(src)
    } catch {
      throw new Error(`archive did not contain skill directory ${expectedName}`)
    }
    const dst = join(target, expectedName)
    if (!isUnder(target, dst)) throw new Error('unsafe target path')
    let backup
    try {
      await stat(dst)
      backup = join(target, `.dsh-skill-hub-backup-${randomUUID()}`)
      await moveDir(dst, backup)
    } catch (err) {
      if (backup) throw err // an existing skill was there and backup failed — do not proceed
      backup = undefined // no existing skill
    }
    try {
      await moveDir(src, dst)
      if (backup) await rm(backup, { recursive: true, force: true })
    } catch (err) {
      if (backup) {
        await rm(dst, { recursive: true, force: true }).catch(() => {})
        await moveDir(backup, dst).catch(() => {})
      }
      throw err
    }
  } finally {
    await rm(stage, { recursive: true, force: true }).catch(() => {})
  }
}

async function readLocalManifest(target) {
  try {
    return JSON.parse(await readFile(join(target, '.manifest.json'), 'utf8'))
  } catch {
    return {}
  }
}

async function writeLocalManifest(target, manifest) {
  await mkdir(target, { recursive: true })
  await writeFile(join(target, '.manifest.json'), JSON.stringify(manifest, null, 2), 'utf8')
}

async function fetchManifest(cfg) {
  if (!cfg.serverUrl) throw new Error('serverUrl is not configured (set it in plugin settings)')
  const res = await httpFetch(joinUrl(cfg.serverUrl, '/manifest.json'))
  return res.json()
}

function humanError(err) {
  return err instanceof Error ? err.message : String(err)
}

/**
 * Full diagnostic text for an error. The UI shows this verbatim (in red) so a
 * colleague can actually see code/syscall/path/stack instead of a bare message
 * like "EPERM: operation not permitted, rename ...".
 */
function fullError(err) {
  if (!(err instanceof Error)) return String(err)
  const parts = [`${err.name}: ${err.message}`]
  for (const key of ['code', 'errno', 'syscall', 'path', 'dest']) {
    const v = err[key]
    if (v !== undefined && v !== null && v !== '') parts.push(`${key}: ${v}`)
  }
  if (err.stack) {
    const lines = String(err.stack).split('\n').slice(1).map((s) => s.trim()).filter(Boolean)
    if (lines.length) parts.push(`stack:\n${lines.join('\n')}`)
  }
  return parts.join('\n')
}

/**
 * The single implementation of every skill-hub operation. Both the agent tool
 * and the browser settings page call into these functions, so behavior cannot
 * drift between the two callers.
 */
export function createOperations(ctx, inputConfig) {
  // Persisted address wins over the bundle's default so a URL changed in the
  // settings page survives a DSH restart.
  const persisted = loadPersistedConfig()
  const cfg = { ...DEFAULTS, ...(inputConfig || {}), ...persisted }

  async function targetDir() {
    const dir = resolve(cfg.skillsDir || DEFAULTS.skillsDir)
    await mkdir(dir, { recursive: true })
    return dir
  }

  /**
   * Determine the on-disk state of one skill. "installed" must reflect what is
   * actually on disk, not only our own manifest: skills installed earlier by
   * pull.py / skill-updater also count. Freshness uses our manifest SHA256 when
   * available, otherwise falls back to comparing the local updated.txt time with
   * the server's per-skill updatedAt.
   */
  async function checkFreshness(name, meta, target, local) {
    let onDisk = false
    if (safeName(name)) {
      try {
        await stat(join(target, name))
        onDisk = true
      } catch {
        // not present
      }
    }
    const recorded = !!local.skills?.[name]
    let upToDate = recorded && local.skills?.[name]?.sha256 === meta.sha256
    if (onDisk && !upToDate && meta.updatedAt) {
      try {
        const stamp = (await readFile(join(target, name, 'updated.txt'), 'utf8')).split('\n')[0].replace(/^\uFEFF/, '').trim()
        if (stamp && Date.parse(stamp) >= Date.parse(meta.updatedAt)) upToDate = true
      } catch {
        // no updated.txt -> treat as needs update
      }
    }
    return { onDisk, recorded, upToDate }
  }

  async function list() {
    const remote = await fetchManifest(cfg)
    const target = await targetDir()
    const local = await readLocalManifest(target)
    const skills = await Promise.all(Object.entries(remote.skills || {}).map(async ([name, meta]) => {
      const { onDisk, recorded, upToDate } = await checkFreshness(name, meta, target, local)
      return {
        name,
        description: meta.description || '',
        // This skill's OWN last-update time from the server manifest, not the
        // site-wide version (site time is returned separately as `version`).
        updatedAt: meta.updatedAt || '',
        files: meta.files ?? 0,
        size: meta.size ?? 0,
        installed: onDisk,
        recorded,
        upToDate,
      }
    }))
    return {
      // Site-wide last update = manifest version/generatedAt. The UI shows this
      // once at the top of the page, not inside each skill.
      version: remote.version || '',
      generatedAt: remote.generatedAt || '',
      total: skills.length,
      skills,
    }
  }

  async function install(names, all, token) {
    const report = (phase, current, total, name, extra) => progressSet(token, {
      phase, current, total, name: name || '', ...(extra || {}),
    })
    report('fetch', 0, 0, '')
    const remote = await fetchManifest(cfg)
    const remoteSkills = remote.skills || {}
    const target = await targetDir()
    const local = await readLocalManifest(target)

    let namesToInstall
    if (all) {
      namesToInstall = Object.keys(remoteSkills)
    } else {
      namesToInstall = (names || []).map((n) => String(n).trim()).filter(Boolean)
      if (!namesToInstall.length) throw new Error('provide at least one skill name, or set all=true')
      const missing = namesToInstall.filter((n) => !remoteSkills[n])
      if (missing.length) throw new Error(`skill(s) not on server: ${missing.join(', ')}`)
    }

    // A skill needs (re)install when forced (all), when its recorded SHA differs
    // from the server, OR when the SHA matches but the directory is actually
    // missing on disk. That last case is a real bug: after a failed extract
    // rollback (or a manual delete) the local manifest still says "up to date",
    // so a plain install would skip the skill forever and neither "install one"
    // nor "select all" could restore it — only all=true could. Treat a missing
    // directory as needing install so both paths self-heal.
    const changed = (await Promise.all(namesToInstall.map(async (name) => {
      if (all) return name
      if (local.skills?.[name]?.sha256 !== remoteSkills[name]?.sha256) return name
      if (!safeName(name)) return name
      const onDisk = await stat(join(target, name)).then(() => true, () => false)
      return onDisk ? null : name
    }))).filter(Boolean)
    if (!changed.length) {
      return { installed: [], skipped: namesToInstall, version: remote.version || '', message: 'all already up to date' }
    }

    // Install each skill independently. A single failure must NOT abort the
    // whole batch — otherwise "select all" leaves a random subset installed and
    // the rest silently skipped (the failure used to throw here). Collect
    // failures with their full diagnostic and report them alongside successes.
    const installed = []
    const failed = []
    const total = changed.length
    let current = 0
    for (const name of changed) {
      current += 1
      try {
        report('download', current, total, name)
        const meta = remoteSkills[name]
        if (!meta?.archive || !safeName(meta.archive)) throw new Error(`bad archive name for ${name}`)
        const pkg = await httpFetch(joinUrl(cfg.serverUrl, `/files/${meta.archive}`)).then((r) => r.arrayBuffer())
        const buf = Buffer.from(pkg)
        const digest = sha256(buf)
        if (digest !== meta.sha256) {
          throw new Error(`SHA256 mismatch for ${name}: expected ${meta.sha256}, got ${digest}`)
        }
        report('extract', current, total, name)
        await extractSkill(buf, target, name)
        installed.push(name)
        report('step', current, total, name)
      } catch (err) {
        // Keep going with the remaining skills; record this one's full cause.
        failed.push({ name, error: fullError(err) })
        report('step', current, total, name, { failed: true })
      }
    }

    // Only record skills that actually installed, so a failed one is retried
    // next time instead of being mistaken for up-to-date.
    const newLocal = { ...local, ...remote }
    for (const name of installed) {
      newLocal.skills = newLocal.skills || {}
      newLocal.skills[name] = remoteSkills[name]
    }
    await writeLocalManifest(target, newLocal)
    report('finish', total, total, '')
    return {
      installed,
      skipped: namesToInstall.filter((n) => !changed.includes(n)),
      failed,
      version: remote.version || '',
    }
  }

  /**
   * Auto-update: re-download only skills that are already installed AND have an
   * update available. Never installs a skill that isn't on disk. Used when the
   * "auto update" switch is on (the UI calls this before refreshing the list).
   */
  async function autoUpdate(token) {
    const remote = await fetchManifest(cfg)
    const remoteSkills = remote.skills || {}
    const target = await targetDir()
    const local = await readLocalManifest(target)
    const outdated = []
    for (const [name, meta] of Object.entries(remoteSkills)) {
      const { onDisk, upToDate } = await checkFreshness(name, meta, target, local)
      if (onDisk && !upToDate) outdated.push(name)
    }
    if (!outdated.length) {
      return { updated: [], skipped: [], message: 'all installed skills are up to date' }
    }
    const result = await install(outdated, false, token)
    return { updated: result.installed || [], skipped: result.skipped || [], version: result.version || '' }
  }

  async function uninstall(names) {
    const target = await targetDir()
    const list = (names || []).map((n) => String(n).trim()).filter(Boolean)
    if (!list.length) throw new Error('provide at least one skill name')
    const removed = []
    const missing = []
    for (const name of list) {
      if (!safeName(name)) throw new Error(`unsafe skill name: ${name}`)
      const dir = join(target, name)
      if (!isUnder(target, dir)) throw new Error(`unsafe skill name: ${name}`)
      try {
        await stat(dir)
        await rm(dir, { recursive: true, force: true })
        removed.push(name)
      } catch {
        missing.push(name)
      }
    }
    const local = await readLocalManifest(target)
    if (local.skills) {
      for (const name of removed) delete local.skills[name]
      await writeLocalManifest(target, local)
    }
    return { removed, missing, target }
  }

  /** Download a verified archive from the server, for the browser's save-as flow. */
  async function download(name) {
    const clean = String(name || '').trim()
    if (!safeName(clean)) throw new Error(`unsafe skill name: ${clean}`)
    const remote = await fetchManifest(cfg)
    const meta = remote.skills?.[clean]
    if (!meta?.archive || !safeName(meta.archive)) throw new Error(`skill not on server: ${clean}`)
    const buf = Buffer.from(await httpFetch(joinUrl(cfg.serverUrl, `/files/${meta.archive}`)).then((r) => r.arrayBuffer()))
    const digest = sha256(buf)
    if (digest !== meta.sha256) {
      throw new Error(`SHA256 mismatch for ${clean}: expected ${meta.sha256}, got ${digest}`)
    }
    return { fileName: meta.archive, buffer: buf }
  }

  async function publish(names) {
    const token = await resolveToken(ctx, cfg)
    const source = resolve(cfg.skillsDir || DEFAULTS.skillsDir)
    let list = (names || []).map((n) => String(n).trim()).filter(Boolean)
    if (!list.length) list = (cfg.publishedSkills || []).map((n) => String(n).trim()).filter(Boolean)
    if (!list.length) {
      const entries = await readdir(source, { withFileTypes: true })
      list = entries.filter((e) => e.isDirectory() && !e.name.startsWith('.')).map((e) => e.name)
    }
    if (!list.length) throw new Error('no skills to publish')

    const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)
    const version = new Date().toISOString()
    const manifest = { version, generatedAt: version, skills: {} }
    const archives = []

    for (const name of list) {
      if (!safeName(name)) throw new Error(`unsafe skill name: ${name}`)
      const dir = join(source, name)
      try {
        await stat(dir)
      } catch {
        throw new Error(`skill directory not found: ${name}`)
      }
      const files = await collectFiles(dir)
      const archiveName = `${name}-${stamp}.zip`
      const buf = createZip(files.map((f) => ({ name: `${name}/${f.name}`, data: f.data })))
      let description = ''
      try {
        const skillMd = await readFile(join(dir, 'SKILL.md'), 'utf8')
        const m = skillMd.match(/^description:\s*>\-\s*\n((?:[ \t]+.*\n?)+)/m)
          || skillMd.match(/^description:\s*(.+)$/m)
        if (m) description = m[1].split(/\bUse when\b|\bTo refresh\b|更新本地副本/)[0].replace(/\s+/g, ' ').trim().slice(0, 160)
      } catch {
        // no description
      }
      let updatedAt = ''
      try {
        updatedAt = (await readFile(join(dir, 'updated.txt'), 'utf8')).split('\n')[0].replace(/^\uFEFF/, '').trim()
      } catch {
        // no updated.txt
      }
      manifest.skills[name] = {
        description: description || '（无简介）',
        updatedAt,
        archive: archiveName,
        sha256: sha256(buf),
        size: buf.length,
        files: files.length,
      }
      archives.push([archiveName, buf])
    }

    if (!Object.keys(manifest.skills).length) throw new Error('nothing packaged')

    const allName = `all-${stamp}.zip`
    const allFiles = []
    for (const name of Object.keys(manifest.skills)) {
      allFiles.push(...(await collectFiles(join(source, name))).map((f) => ({ name: `${name}/${f.name}`, data: f.data })))
    }
    const allBuf = createZip(allFiles)
    manifest.all = { archive: allName, sha256: sha256(allBuf), size: allBuf.length, count: Object.keys(manifest.skills).length }
    archives.push([allName, allBuf])

    const headers = { 'X-Publish-Token': token, 'Content-Type': 'application/octet-stream' }
    for (const [fileName, buf] of archives) {
      await httpFetch(joinUrl(cfg.serverUrl, `/publish/file/${fileName}`), { method: 'PUT', headers, body: buf })
    }
    await httpFetch(joinUrl(cfg.serverUrl, '/publish/manifest'), {
      method: 'PUT',
      headers,
      body: Buffer.from(JSON.stringify(manifest, null, 2), 'utf8'),
    })
    await httpFetch(joinUrl(cfg.serverUrl, '/publish/commit'), { method: 'POST', headers: { 'X-Publish-Token': token } })
    return { published: Object.keys(manifest.skills), version, count: manifest.all.count }
  }

  /** Read the current (runtime) configuration. */
  function getConfig() {
    return {
      serverUrl: cfg.serverUrl,
      skillsDir: cfg.skillsDir,
      tokenRef: cfg.tokenRef,
      autoUpdate: !!cfg.autoUpdate,
    }
  }

  /** Update settings at runtime and persist them to DSH_HOME. */
  async function setConfig(patch) {
    if (!patch) return getConfig()
    const saved = {}
    if (patch.serverUrl !== undefined) {
      const url = String(patch.serverUrl || '').trim()
      if (!/^https?:\/\/[^\s]+$/i.test(url)) throw new Error('serverUrl 必须是 http(s) 地址')
      cfg.serverUrl = url.replace(/\/+$/, '')
      saved.serverUrl = cfg.serverUrl
    }
    if (patch.autoUpdate !== undefined) {
      cfg.autoUpdate = patch.autoUpdate === true
      saved.autoUpdate = cfg.autoUpdate
    }
    if (Object.keys(saved).length) {
      try {
        await savePersistedConfig(saved)
      } catch (err) {
        throw new Error(`设置已更新，但写入配置文件失败：${humanError(err)}`)
      }
    }
    return getConfig()
  }

  function getProgress(token) {
    return progressGet(token) || { phase: 'idle', current: 0, total: 0, name: '' }
  }
  // Update only the named skills that are actually installed AND outdated.
  // Non-installed or already-current skills are reported as skipped.
  async function updateSelected(names, token) {
    const remote = await fetchManifest(cfg)
    const remoteSkills = remote.skills || {}
    const target = await targetDir()
    const local = await readLocalManifest(target)
    const wanted = (names || []).map((n) => String(n).trim()).filter(Boolean)
    const outdated = []
    for (const name of wanted) {
      const meta = remoteSkills[name]
      if (!meta) continue
      const { onDisk, upToDate } = await checkFreshness(name, meta, target, local)
      if (onDisk && !upToDate) outdated.push(name)
    }
    if (!outdated.length) return { updated: [], skipped: wanted, version: remote.version || '' }
    const result = await install(outdated, false, token)
    return {
      updated: result.installed || [],
      skipped: wanted.filter((n) => !outdated.includes(n)),
      version: result.version || '',
    }
  }

  return { list, install, autoUpdate, updateSelected, uninstall, download, publish, getConfig, setConfig, getProgress, config: cfg }
}

async function readBody(req, limit = 4 * 1024 * 1024) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > limit) throw new Error('request body too large')
    chunks.push(chunk)
  }
  const text = Buffer.concat(chunks).toString('utf8')
  if (!text) return {}
  try {
    return JSON.parse(text)
  } catch {
    throw new Error('invalid JSON body')
  }
}

/** Register same-origin HTTP endpoints that the browser settings page calls. */
function registerWebRoutes(ctx, ops) {
  ctx.effect(() => {
    if (!ctx.webServer || typeof ctx.webServer.register !== 'function') return
    const json = (res, status, data) => {
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
      res.end(JSON.stringify(data))
    }
    const wrap = (fn) => async (req, res) => {
      try {
        // Reject requests DSH does not trust. Without this fence, any web page
        // open in the browser could call these local HTTP routes.
        const connection = ctx.connection
        if (connection && typeof connection.requestRejection === 'function') {
          const rejection = connection.requestRejection(req)
          if (rejection !== undefined) {
            res.statusCode = rejection
            res.end()
            return
          }
        }
        await fn(req, res)
      } catch (err) {
        json(res, 500, { ok: false, error: humanError(err), detail: fullError(err) })
      }
    }
    const routes = [
      { kind: 'exact', path: `${WEB_PREFIX}/config`, handler: wrap(async (req, res) => {
        if (req.method === 'POST') {
          const body = await readBody(req)
          json(res, 200, await ops.setConfig(body))
        } else {
          json(res, 200, ops.getConfig())
        }
      }) },
      { kind: 'exact', path: `${WEB_PREFIX}/list`, handler: wrap(async (_req, res) => json(res, 200, await ops.list())) },
      { kind: 'exact', path: `${WEB_PREFIX}/auto-update`, handler: wrap(async (req, res) => {
        const body = await readBody(req).catch(() => ({}))
        json(res, 200, await ops.autoUpdate(body.token))
      }) },
      { kind: 'exact', path: `${WEB_PREFIX}/progress`, handler: wrap(async (req, res) => {
        const url = new URL(req.url || '/', 'http://localhost')
        json(res, 200, ops.getProgress(url.searchParams.get('token') || ''))
      }) },
      {
        kind: 'exact', path: `${WEB_PREFIX}/install`, handler: wrap(async (req, res) => {
          const body = await readBody(req)
          json(res, 200, await ops.install(body.names, body.all === true, body.token))
        }),
      },
      {
        kind: 'exact', path: `${WEB_PREFIX}/update-selected`, handler: wrap(async (req, res) => {
          const body = await readBody(req)
          json(res, 200, await ops.updateSelected(body.names, body.token))
        }),
      },
      {
        kind: 'exact', path: `${WEB_PREFIX}/uninstall`, handler: wrap(async (req, res) => {
          const body = await readBody(req)
          json(res, 200, await ops.uninstall(body.names))
        }),
      },
      {
        kind: 'exact', path: `${WEB_PREFIX}/publish`, handler: wrap(async (req, res) => {
          const body = await readBody(req)
          json(res, 200, await ops.publish(body.names))
        }),
      },
      {
        kind: 'exact', path: `${WEB_PREFIX}/download`, handler: wrap(async (req, res) => {
          const url = new URL(req.url || '/', 'http://localhost')
          const { fileName, buffer } = await ops.download(url.searchParams.get('name') || '')
          res.writeHead(200, {
            'content-type': 'application/zip',
            'content-disposition': `attachment; filename="${fileName}"`,
            'content-length': buffer.length,
            'cache-control': 'no-store',
          })
          res.end(buffer)
        }),
      },
    ]
    const disposers = routes.map((route) => ctx.webServer.register(route))
    return () => { for (const dispose of disposers) { try { dispose() } catch { /* ignore */ } } }
  }, 'skill-hub web routes')
}

export const inject = ['tools', 'credentials', 'webServer', 'connection']

export function apply(ctx, config) {
  const ops = createOperations(ctx, config)

  const tool = {
    name: 'skill_hub',
    description: 'Intranet skill distribution via skill-dist-server. Actions: list remote skills; install/refresh skills (SHA256 verified, incremental); uninstall local skills; publish local skills to the server (needs write token).',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['list', 'install', 'uninstall', 'publish'],
          description: 'list=show server manifest; install=download+verify+install skills; uninstall=remove installed skills; publish=package+upload local skills (write token required)',
        },
        names: {
          type: 'array',
          items: { type: 'string' },
          description: 'skill names (required for install/uninstall; optional for publish — defaults to plugin publishedSkills or all local dirs)',
        },
        all: {
          type: 'boolean',
          description: 'install: force reinstall of all remote skills (ignore local manifest cache)',
        },
      },
      required: ['action'],
      additionalProperties: false,
    },
    output: {
      schema: { type: 'object' },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }],
    },
    async execute(args) {
      try {
        switch (args.action) {
          case 'list': return await ops.list()
          case 'install': return await ops.install(args.names, args.all === true)
          case 'uninstall': return await ops.uninstall(args.names)
          case 'publish': return await ops.publish(args.names)
          default: return { ok: false, error: `unknown action: ${args.action}` }
        }
      } catch (err) {
        return { ok: false, error: humanError(err) }
      }
    },
    presentCall(args) {
      return { card: 'generic', title: 'Skill Hub', kind: args.action === 'uninstall' ? 'edit' : 'read', rawInput: args && args.action }
    },
  }

  ctx.effect(() => ctx.tools.register(tool), 'skill-hub skill_hub tool')
  registerWebRoutes(ctx, ops)

  // Auto-update on Host startup. apply() runs when DSH activates this bundle on
  // boot; run once after services settle, gated by the persisted autoUpdate flag.
  // No agent/session is involved — this is pure Host-side file work.
  ctx.effect(() => {
    if (!ops.config.autoUpdate) return
    const timer = setTimeout(async () => {
      try {
        const result = await ops.autoUpdate()
        const updated = (result && result.updated) || []
        const msg = updated.length
          ? `[skill-hub] startup auto-update: ${updated.length} skill(s) updated (${updated.join(', ')})`
          : `[skill-hub] startup auto-update: all installed skills are up to date`
        if (ctx.logger && ctx.logger.info) ctx.logger.info(msg)
        else console.info(msg)
      } catch (err) {
        const msg = `[skill-hub] startup auto-update failed: ${humanError(err)}`
        if (ctx.logger && ctx.logger.warn) ctx.logger.warn(msg)
        else console.warn(msg)
      }
    }, 5000)
    return () => clearTimeout(timer)
  }, 'skill-hub startup auto-update')
}

export default { apply, Config, inject, name: 'skill-hub', createOperations }
