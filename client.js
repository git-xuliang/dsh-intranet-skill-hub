/**
 * Browser half: an independent "Skill Hub" page inside DSH Settings.
 * Registers one `settings.section` entry and calls the Host's same-origin
 * HTTP routes (registered by index.js) for list/install/uninstall/download.
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-intranet-skill-hub',
  factory(require) {
    const React = require('react')
    const { useEffect, useRef, useState } = React
    const h = React.createElement

    const NS = 'skill-hub'
    const API = '/skill-hub/api'
    const PREFIX = 'SkillHub_'

    const dict = {
      en: {
        nav: 'Intranet Skill Manager',
        title: 'Intranet Skill Manager',
        intro: 'Browse skills on the distribution server and install, update, uninstall or download them.',
        serverUrl: 'Server address',
        serverUrlHint: 'skill-dist-server base URL, e.g. http://192.168.1.10:8000/skills',
        save: 'Save address',
        saved: 'Address saved.',
        saveFailed: 'Failed to save address',
        autoUpdate: 'Auto-update installed skills',
        autoUpdateHint: 'When on, installed skills with a newer version are refreshed automatically on load.',
        autoUpdateSaved: 'Auto-update setting saved.',
        autoUpdating: 'Auto-updating…',
        autoUpdateDone: 'Auto-updated: {names}',
        siteUpdated: 'Site last updated: {at}',
        skillUpdated: 'Skill updated: {at}',
        search: 'Search skills by name or description…',
        summary: '{total} total · {installed} installed · {updates} updatable',
        clearSearch: 'Clear',
        refresh: 'Refresh list',
        loading: 'Loading…',
        install: 'Install',
        reinstall: 'Update',
        installed: 'Installed',
        upToDate: 'Up to date',
        update: 'Update available',
        uninstall: 'Uninstall',
        download: 'Download',
        selectAll: 'Select all',
        invert: 'Invert',
        selected: '{n} selected',
        empty: 'No skills on the server.',
        updated: 'Updated',
        files: 'files',
        confirmUninstallA: 'Uninstall skill "',
        confirmUninstallB: '"?',
        confirmTitle: 'Confirm uninstall',
        cancel: 'Cancel',
        error: 'Error',
        okInstall: 'Installed / updated: {names}',
        okUninstall: 'Uninstalled: {names}',
        upToDateMsg: 'Already up to date: {names}',
        downloadStarting: 'Downloading {name}…',
        downloadStarted: 'Downloaded: {name}',
        downloading: 'Downloading {pct}%',
        saving: 'Saving…',
      },
      zh: {
        nav: '内网技能管理',
        title: '内网技能管理',
        intro: '浏览分发服务器上的 skill，可安装、更新、卸载或下载到本地。',
        serverUrl: '网站地址',
        serverUrlHint: '分发服务器地址，例如 http://192.168.1.10:8000/skills',
        save: '保存地址',
        saved: '地址已保存。',
        saveFailed: '保存地址失败',
        autoUpdate: '自动更新已安装的 skill',
        autoUpdateHint: '开启后，加载时自动把已安装且有新版本的 skill 更新到最新。默认关闭。',
        autoUpdateSaved: '自动更新设置已保存。',
        autoUpdating: '正在自动更新…',
        autoUpdateDone: '已自动更新：{names}',
        siteUpdated: '网站最后更新：{at}',
        skillUpdated: '本 skill 更新于：{at}',
        search: '按名称或描述搜索 skill…',
        summary: '共 {total} 个 · 已安装 {installed} 个 · 可更新 {updates} 个',
        clearSearch: '清除',
        refresh: '刷新列表',
        loading: '加载中…',
        install: '安装',
        reinstall: '更新',
        installed: '已安装',
        upToDate: '已是最新',
        update: '有更新',
        uninstall: '卸载',
        download: '下载',
        selectAll: '全选',
        invert: '反选',
        selected: '已选 {n} 个',
        empty: '服务器上没有 skill。',
        updated: '更新于',
        files: '个文件',
        confirmUninstallA: '确定卸载 skill「',
        confirmUninstallB: '」？',
        confirmTitle: '确认卸载',
        cancel: '取消',
        error: '出错',
        okInstall: '已安装/更新：{names}',
        okUninstall: '已卸载：{names}',
        upToDateMsg: '已是最新：{names}',
        downloadStarting: '正在下载 {name}…',
        downloadStarted: '已下载：{name}',
        downloading: '下载中 {pct}%',
        saving: '正在保存…',
      },
    }

    function fmt(tpl, vars) {
      return String(tpl || '').replace(/\{(\w+)\}/g, (_m, key) => (vars && vars[key] != null ? vars[key] : ''))
    }

    async function api(path, options) {
      const res = await fetch(`${API}${path}`, {
        cache: 'no-store',
        ...options,
        headers: options && options.body ? { 'content-type': 'application/json' } : undefined,
      })
      const text = await res.text()
      let data
      try { data = text ? JSON.parse(text) : {} } catch { data = { error: text } }
      if (!res.ok || (data && data.ok === false)) {
        throw new Error((data && data.error) || `HTTP ${res.status}`)
      }
      return data
    }

    // Settings navigation icon. Rendered by the shell in `settings.section.icon`
    // with {size, active}; mirrors the bundle's icon.svg (skill chip + down arrow).
    function SkillHubIcon({ size, active }) {
      const s = size || 16
      const color = active ? 'var(--dsw-alias-brand-primary, #4f46e5)' : 'currentColor'
      return h('svg', {
        width: s, height: s, viewBox: '0 0 24 24', fill: 'none',
        xmlns: 'http://www.w3.org/2000/svg', 'aria-hidden': 'true',
      },
        h('rect', {
          x: 3.5, y: 3.5, width: 17, height: 17, rx: 4,
          stroke: color, 'stroke-width': 1.6,
        }),
        h('rect', {
          x: 8.5, y: 9, width: 7, height: 6, rx: 1.4,
          stroke: color, 'stroke-width': 1.6,
        }),
        h('path', {
          d: 'M12 5.5v4m0 0L10.2 7.7M12 9.5l1.8-1.8',
          stroke: color, 'stroke-width': 1.6,
          'stroke-linecap': 'round', 'stroke-linejoin': 'round',
        }),
      )
    }

    function SkillHubSection(props) {
      // DSH's locale t() swallows `{name}`-style placeholders when no variables
      // reach it, so interpolated strings are rendered from our own dictionary.
      // Pick zh/en from the localized nav label returned by the locale service.
      function template(key) {
        const browserLang = (typeof navigator !== 'undefined' && navigator.language) || ''
        const nav = props.t ? String(props.t('nav') || '') : ''
        const isZh = /zh/i.test(browserLang) || /[\u4e00-\u9fa5]/.test(nav)
        const lang = isZh ? 'zh' : 'en'
        return dict[lang][key] !== undefined ? dict[lang][key] : dict.en[key]
      }
      const t = (key, vars) => {
        const local = template(key)
        const hasPlaceholder = /\{(\w+)\}/.test(String(local))
        if (hasPlaceholder) {
          // Keep the placeholder intact so callers that interpolate afterwards
          // via fmt(t(key), vars) still receive "{n}" / "{name}" / "{pct}".
          return vars !== undefined ? fmt(local, vars) : local
        }
        return fmt(props.t ? props.t(key) : local)
      }
      const [skills, setSkills] = useState([])
      const [status, setStatus] = useState('')
      const [busy, setBusy] = useState('')
      const [serverUrl, setServerUrl] = useState('')
      const [autoUpdate, setAutoUpdate] = useState(false)
      const [siteUpdatedAt, setSiteUpdatedAt] = useState('')
      const [selected, setSelected] = useState(() => new Set())
      const [progress, setProgress] = useState({})
      const [query, setQuery] = useState('')
      // In-app confirm dialog state; replaces the native window.confirm so the
      // styling matches DSH and the skill name always renders correctly.
      const [confirm, setConfirm] = useState(null) // { names: string[] }
      const alive = useRef(true)

      useEffect(() => {
        alive.current = true
        return () => { alive.current = false }
      }, [])

      async function load() {
        setBusy('load')
        setStatus('')
        try {
          const data = await api('/list')
          if (alive.current) {
            const list = Array.isArray(data.skills) ? data.skills : []
            setSkills(list)
            // Site-wide last update time (manifest version) — shown once at top.
            setSiteUpdatedAt(data.version || data.generatedAt || '')
            setSelected((prev) => new Set([...prev].filter((n) => list.some((s) => s.name === n))))
          }
        } catch (err) {
          if (alive.current) setStatus(`${t('error')}: ${err.message}`)
        } finally {
          if (alive.current) setBusy('')
        }
      }

      async function refresh(shouldAuto = autoUpdate) {
        // When auto-update is on, refresh installed skills before listing so the
        // displayed "up to date" state reflects the just-updated packages.
        setBusy('load')
        setStatus('')
        try {
          if (shouldAuto) {
            setStatus(t('autoUpdating'))
            const result = await api('/auto-update')
            const updated = (result && result.updated) || []
            if (updated.length && alive.current) {
              setStatus(fmt(t('autoUpdateDone'), { names: updated.join(', ') }))
            }
          }
          await load()
        } catch (err) {
          if (alive.current) setStatus(`${t('error')}: ${err.message}`)
          await load()
        } finally {
          if (alive.current) setBusy('')
        }
      }

      async function loadConfig() {
        try {
          const data = await api('/config')
          if (alive.current && data) {
            if (data.serverUrl !== undefined) setServerUrl(data.serverUrl || '')
            if (data.autoUpdate !== undefined) setAutoUpdate(data.autoUpdate === true)
            return data.autoUpdate === true
          }
        } catch { /* keep defaults if config is unavailable */ }
        return false
      }

      // Load the persisted switch FIRST, then refresh with that value — otherwise
      // the first render's refresh() would read the initial autoUpdate=false and
      // skip updating even when the user had turned it on.
      useEffect(() => {
        let cancelled = false
        ;(async () => {
          const shouldAuto = await loadConfig()
          if (!cancelled) await refresh(shouldAuto)
        })()
        return () => { cancelled = true }
      }, [])

      async function saveAddress() {
        setBusy('save')
        setStatus('')
        try {
          const data = await api('/config', { method: 'POST', body: JSON.stringify({ serverUrl }) })
          if (alive.current) {
            if (data && data.serverUrl !== undefined) setServerUrl(data.serverUrl || '')
            setStatus(t('saved'))
            await refresh()
          }
        } catch (err) {
          if (alive.current) setStatus(`${t('saveFailed')}: ${err.message}`)
        } finally {
          if (alive.current) setBusy('')
        }
      }

      async function toggleAutoUpdate(next) {
        setAutoUpdate(next)
        try {
          const data = await api('/config', { method: 'POST', body: JSON.stringify({ autoUpdate: next }) })
          if (alive.current && data && data.autoUpdate !== undefined) setAutoUpdate(data.autoUpdate === true)
          if (alive.current) setStatus(t('autoUpdateSaved'))
          if (next) await refresh(true)
        } catch (err) {
          if (alive.current) {
            setAutoUpdate(!next)
            setStatus(`${t('saveFailed')}: ${err.message}`)
          }
        }
      }

      // Ask for confirmation through an in-app dialog instead of window.confirm.
      function askUninstall(names) {
        setConfirm({ names })
      }

      function confirmUninstall() {
        const names = confirm ? confirm.names : []
        setConfirm(null)
        if (names.length) run('uninstall', names, 'okUninstall')
      }

      function toggle(name) {
        setSelected((prev) => {
          const next = new Set(prev)
          if (next.has(name)) next.delete(name)
          else next.add(name)
          return next
        })
      }

      function selectAll() {
        setSelected(new Set(visible.map((s) => s.name)))
      }

      function invert() {
        setSelected((prev) => new Set(visible.map((s) => s.name).filter((n) => !prev.has(n))))
      }

      async function run(action, names, messageKey) {
        if (!names.length) return
        setBusy(action)
        setStatus('')
        try {
          const data = await api(`/${action}`, { method: 'POST', body: JSON.stringify({ names }) })
          if (alive.current) {
            const changed = data.installed || data.removed || []
            const skipped = data.skipped || []
            const parts = []
            if (changed.length) parts.push(fmt(t(messageKey), { names: changed.join(', ') }))
            if (skipped.length) parts.push(fmt(t('upToDateMsg'), { names: skipped.join(', ') }))
            setStatus(parts.join(' · '))
            await load()
          }
        } catch (err) {
          if (alive.current) setStatus(`${t('error')}: ${err.message}`)
        } finally {
          if (alive.current) setBusy('')
        }
      }

      /** Stream the archive so the browser can show real download progress. */
      async function download(name) {
        setBusy(`download:${name}`)
        setStatus(fmt(t('downloadStarting'), { name }))
        setProgress((p) => ({ ...p, [name]: { pct: 0, phase: 'start' } }))
        try {
          const res = await fetch(`${API}/download?name=${encodeURIComponent(name)}`, { cache: 'no-store' })
          if (!res.ok) {
            const text = await res.text().catch(() => '')
            let msg = `HTTP ${res.status}`
            try { const d = JSON.parse(text); msg = d.error || msg } catch { /* keep */ }
            throw new Error(msg)
          }
          const total = Number(res.headers.get('content-length') || 0)
          const reader = res.body && res.body.getReader ? res.body.getReader() : null
          const chunks = []
          let loaded = 0
          if (reader) {
            for (;;) {
              const { done, value } = await reader.read()
              if (done) break
              chunks.push(value)
              loaded += value.length
              const pct = total ? Math.min(100, Math.round((loaded / total) * 100)) : 0
              setProgress((p) => ({ ...p, [name]: { pct, phase: 'download', loaded, total } }))
            }
          } else {
            const buf = await res.arrayBuffer()
            chunks.push(new Uint8Array(buf))
            loaded = buf.byteLength
          }
          setProgress((p) => ({ ...p, [name]: { pct: 100, phase: 'save', loaded, total } }))
          const blob = new Blob(chunks, { type: 'application/zip' })
          let fileName = `${name}.zip`
          const cd = res.headers.get('content-disposition') || ''
          const m = cd.match(/filename="?([^";]+)"?/)
          if (m) fileName = m[1]
          const url = URL.createObjectURL(blob)
          const a = document.createElement('a')
          a.href = url
          a.download = fileName
          document.body.appendChild(a)
          a.click()
          a.remove()
          setTimeout(() => URL.revokeObjectURL(url), 60000)
          // Download finished: clear the status and progress UI — no lingering
          // "已下载：" label after completion.
          if (alive.current) setStatus('')
          setProgress((p) => { const n = { ...p }; delete n[name]; return n })
        } catch (err) {
          if (alive.current) setStatus(`${t('error')}: ${err.message}`)
          setProgress((p) => { const n = { ...p }; delete n[name]; return n })
        } finally {
          if (alive.current) setBusy('')
        }
      }

      const anySelected = selected.size > 0
      const selectedNames = Array.from(selected)
      const busyAll = !!busy
      // Filter by name/description (case-insensitive). Counts are computed from
      // the full list so the summary stays stable while searching.
      const q = query.trim().toLowerCase()
      const visible = q
        ? skills.filter((s) => (s.name || '').toLowerCase().includes(q) || (s.description || '').toLowerCase().includes(q))
        : skills
      const installedCount = skills.filter((s) => s.installed).length
      const updatableCount = skills.filter((s) => s.installed && !s.upToDate).length

      function installLabel(skill) {
        if (skill.installed && skill.upToDate) return t('installed')
        if (skill.installed && !skill.upToDate) return t('reinstall')
        return t('install')
      }

      return h('div', { className: `${PREFIX}section` },
        h('h2', { className: `${PREFIX}heading` }, t('title')),
        h('p', { className: `${PREFIX}intro` }, t('intro')),
        siteUpdatedAt ? h('p', { className: `${PREFIX}siteTime` }, fmt(t('siteUpdated'), { at: siteUpdatedAt })) : null,
        h('p', { className: `${PREFIX}summary` },
          fmt(t('summary'), { total: skills.length, installed: installedCount, updates: updatableCount }),
        ),
        h('div', { className: `${PREFIX}searchbar` },
          h('input', {
            type: 'search',
            className: `${PREFIX}searchInput`,
            value: query,
            placeholder: t('search'),
            spellCheck: false,
            onChange: (e) => setQuery(e.target.value),
          }),
          q
            ? h('button', {
              type: 'button', className: `${PREFIX}button`,
              onClick: () => setQuery(''),
            }, t('clearSearch'))
            : null,
        ),
        h('div', { className: `${PREFIX}serverbar` },
          h('label', { className: `${PREFIX}serverLabel`, htmlFor: 'skillhub-server-url' }, t('serverUrl')),
          h('input', {
            id: 'skillhub-server-url',
            type: 'text',
            className: `${PREFIX}serverInput`,
            value: serverUrl,
            placeholder: t('serverUrlHint'),
            spellCheck: false,
            onChange: (e) => setServerUrl(e.target.value),
            onKeyDown: (e) => { if (e.key === 'Enter' && !busyAll) saveAddress() },
          }),
          h('button', {
            type: 'button', className: `${PREFIX}button ${PREFIX}primary`, disabled: busy === 'save',
            onClick: saveAddress,
          }, busy === 'save' ? t('loading') : t('save')),
        ),
        h('label', { className: `${PREFIX}autobar` },
          h('input', {
            type: 'checkbox',
            className: `${PREFIX}autoCheck`,
            checked: autoUpdate,
            onChange: (e) => toggleAutoUpdate(e.target.checked),
          }),
          h('span', { className: `${PREFIX}autoLabel` }, t('autoUpdate')),
          h('span', { className: `${PREFIX}autoHint` }, t('autoUpdateHint')),
        ),
        h('div', { className: `${PREFIX}toolbar` },
          h('button', {
            type: 'button', className: `${PREFIX}button`, disabled: busyAll,
            onClick: () => refresh(),
          }, busy === 'load' ? t('loading') : t('refresh')),
          h('button', {
            type: 'button', className: `${PREFIX}button`, disabled: busyAll || skills.length === 0,
            onClick: selectAll,
          }, t('selectAll')),
          h('button', {
            type: 'button', className: `${PREFIX}button`, disabled: busyAll || skills.length === 0,
            onClick: invert,
          }, t('invert')),
          h('span', { className: `${PREFIX}count` }, fmt(t('selected'), { n: selected.size })),
          h('button', {
            type: 'button', className: `${PREFIX}button ${PREFIX}primary`, disabled: busyAll || !anySelected,
            onClick: () => run('install', selectedNames, 'okInstall'),
          }, t('install')),
          h('button', {
            type: 'button', className: `${PREFIX}button`, disabled: busyAll || !anySelected,
            onClick: () => askUninstall(selectedNames),
          }, t('uninstall')),
          status ? h('span', { className: `${PREFIX}status`, role: 'status' }, status) : null,
        ),
        visible.length === 0
          ? h('p', { className: `${PREFIX}empty` }, q ? t('empty') : t('empty'))
          : h('ul', { className: `${PREFIX}list` }, visible.map((skill) => {
            const checked = selected.has(skill.name)
            const pg = progress[skill.name]
            let badge = ''
            let badgeClass = ''
            if (skill.installed && skill.upToDate) { badge = t('installed'); badgeClass = PREFIX + 'badgeOk' }
            else if (skill.installed && !skill.upToDate) { badge = t('update'); badgeClass = PREFIX + 'badgeWarn' }
            return h('li', { key: skill.name, className: `${PREFIX}item` },
              h('label', { className: `${PREFIX}label` },
                h('input', {
                  type: 'checkbox', checked, className: `${PREFIX}check`,
                  onChange: () => toggle(skill.name),
                }),
                h('span', { className: `${PREFIX}name` }, skill.name),
                badge ? h('span', { className: `${PREFIX}badge ${badgeClass}` }, badge) : null,
              ),
              skill.description ? h('div', { className: `${PREFIX}desc` }, skill.description) : null,
              h('div', { className: `${PREFIX}meta` },
                skill.updatedAt ? fmt(t('skillUpdated'), { at: skill.updatedAt }) : '',
                skill.files ? ` · ${skill.files} ${t('files')}` : '',
              ),
              h('div', { className: `${PREFIX}actions` },
                // Already-installed + up-to-date skills need no install button —
                // the badge above already communicates that state.
                !(skill.installed && skill.upToDate)
                  ? h('button', {
                    type: 'button', className: `${PREFIX}button`, disabled: busyAll,
                    onClick: () => run('install', [skill.name], 'okInstall'),
                  }, installLabel(skill))
                  : null,
                skill.installed
                  ? h('button', {
                    type: 'button', className: `${PREFIX}button`, disabled: busyAll,
                    onClick: () => askUninstall([skill.name]),
                  }, t('uninstall'))
                  : null,
                h('button', {
                  type: 'button', className: `${PREFIX}button`, disabled: busy === `download:${skill.name}`,
                  onClick: () => download(skill.name),
                }, busy === `download:${skill.name}`
                  ? (pg && pg.phase === 'save' ? t('saving') : fmt(t('downloading'), { pct: pg ? pg.pct : 0 }))
                  : t('download')),
              ),
              pg
                ? h('div', { className: `${PREFIX}progressWrap` },
                  h('div', {
                    className: `${PREFIX}progressBar`,
                    style: { width: `${pg.phase === 'start' ? 3 : pg.pct}%` },
                  }),
                  h('span', { className: `${PREFIX}progressText` },
                    pg.phase === 'save' ? t('saving') : fmt(t('downloading'), { pct: pg.pct }),
                  ),
                )
                : null,
            )
          })),
        // In-app confirmation dialog, rendered inline within the settings page.
        confirm
          ? h('div', { className: `${PREFIX}modalBackdrop` },
            h('div', {
              className: `${PREFIX}modal`,
              role: 'dialog',
              'aria-modal': 'true',
            },
              h('h3', { className: `${PREFIX}modalTitle` }, t('confirmTitle')),
              h('p', { className: `${PREFIX}modalBody` },
                t('confirmUninstallA'), confirm.names.join(', '), t('confirmUninstallB'),
              ),
              h('div', { className: `${PREFIX}modalActions` },
                h('button', {
                  type: 'button', className: `${PREFIX}button`,
                  onClick: () => setConfirm(null),
                }, t('cancel')),
                h('button', {
                  type: 'button', className: `${PREFIX}button ${PREFIX}danger`,
                  onClick: confirmUninstall,
                }, t('uninstall')),
              ),
            ),
          )
          : null,
      )
    }

    const CSS = `
.${PREFIX}section{max-width:860px;color:var(--dsw-alias-label-primary);display:flex;flex-direction:column;gap:12px}
.${PREFIX}heading{margin:0;font-size:18px;font-weight:600}
.${PREFIX}intro{color:var(--dsw-alias-label-tertiary);margin:0;font-size:13px}
.${PREFIX}siteTime{color:var(--dsw-alias-label-tertiary);margin:0;font-size:12px}
.${PREFIX}summary{color:var(--dsw-alias-label-secondary);margin:0;font-size:12px;font-weight:500}
.${PREFIX}searchbar{display:flex;align-items:center;gap:8px}
.${PREFIX}searchInput{flex:1;color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;line-height:20px;background:var(--dsw-alias-bg-base);border:.5px solid var(--dsw-alias-border-l2);border-radius:6px;padding:6px 10px}
.${PREFIX}searchInput::placeholder{color:var(--dsw-alias-label-tertiary)}
.${PREFIX}searchInput:focus-visible{outline:var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:1px}
.${PREFIX}serverbar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:10px 12px;border:.5px solid var(--dsw-alias-border-l2);border-radius:10px;background:var(--dsw-alias-fill-tertiary)}
.${PREFIX}autobar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:8px 12px;border:.5px solid var(--dsw-alias-border-l2);border-radius:10px;cursor:pointer}
.${PREFIX}autoCheck{accent-color:var(--dsw-alias-state-business-primary)}
.${PREFIX}autoLabel{color:var(--dsw-alias-label-primary);font-size:13px;white-space:nowrap}
.${PREFIX}autoHint{color:var(--dsw-alias-label-tertiary);font-size:12px}
.${PREFIX}serverLabel{color:var(--dsw-alias-label-secondary);font-size:12px;white-space:nowrap}
.${PREFIX}serverInput{flex:1;min-width:220px;color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;line-height:20px;background:var(--dsw-alias-bg-base);border:.5px solid var(--dsw-alias-border-l2);border-radius:6px;padding:4px 10px}
.${PREFIX}serverInput:focus-visible{outline:var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:1px}
.${PREFIX}toolbar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:2px}
.${PREFIX}button{color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;line-height:20px;cursor:pointer;background:var(--dsw-alias-fill-tertiary);border:.5px solid var(--dsw-alias-border-l2);border-radius:6px;padding:4px 10px}
.${PREFIX}button:hover:not(:disabled){background:var(--dsw-alias-fill-secondary)}
.${PREFIX}button:disabled{opacity:.5;cursor:default}
.${PREFIX}button:focus-visible{outline:var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:2px}
.${PREFIX}primary{color:var(--dsw-alias-state-business-primary)}
.${PREFIX}count{color:var(--dsw-alias-label-tertiary);font-size:12px;white-space:nowrap}
.${PREFIX}status{color:var(--dsw-alias-label-secondary);font-size:12px;margin-left:auto;max-width:360px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.${PREFIX}empty{color:var(--dsw-alias-label-tertiary);font-size:13px}
.${PREFIX}list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:10px}
.${PREFIX}item{border:.5px solid var(--dsw-alias-border-l2);border-radius:10px;padding:10px 12px;display:flex;flex-direction:column;gap:6px}
.${PREFIX}label{display:flex;align-items:center;gap:8px;cursor:pointer}
.${PREFIX}check{accent-color:var(--dsw-alias-state-business-primary)}
.${PREFIX}name{font-weight:600;font-size:14px}
.${PREFIX}badge{font-size:11px;border-radius:10px;padding:1px 8px;border:.5px solid var(--dsw-alias-border-l2)}
.${PREFIX}badgeOk{color:var(--dsw-alias-state-success-foreground,#1a7f37)}
.${PREFIX}badgeWarn{color:var(--dsw-alias-state-warning-foreground,#b26a00)}
.${PREFIX}desc{color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px}
.${PREFIX}meta{color:var(--dsw-alias-label-tertiary);font-size:11px}
.${PREFIX}actions{display:flex;gap:8px;flex-wrap:wrap}
.${PREFIX}progressWrap{position:relative;height:18px;border-radius:9px;background:var(--dsw-alias-fill-tertiary);overflow:hidden;border:.5px solid var(--dsw-alias-border-l2)}
.${PREFIX}progressBar{position:absolute;left:0;top:0;bottom:0;background:var(--dsw-alias-state-business-primary);opacity:.35;transition:width .15s linear}
.${PREFIX}progressText{position:relative;display:block;text-align:center;font-size:11px;line-height:17px;color:var(--dsw-alias-label-primary)}
.${PREFIX}modalBackdrop{position:fixed;inset:0;z-index:1000;display:flex;align-items:center;justify-content:center;pointer-events:none}
.${PREFIX}modal{width:min(420px,90vw);pointer-events:auto;background:var(--dsw-alias-bg-layer-1,var(--dsw-alias-bg-overlay));color:var(--dsw-alias-label-primary);border:.5px solid var(--dsw-alias-border-l2);border-radius:12px;padding:20px;box-shadow:0 12px 40px rgba(0,0,0,.35);display:flex;flex-direction:column;gap:12px}
.${PREFIX}modalTitle{margin:0;font-size:16px;font-weight:600}
.${PREFIX}modalBody{margin:0;font-size:13px;line-height:20px;color:var(--dsw-alias-label-secondary);word-break:break-all}
.${PREFIX}modalActions{display:flex;justify-content:flex-end;gap:8px;margin-top:4px}
.${PREFIX}danger{color:var(--dsw-alias-state-error-primary);border-color:var(--dsw-alias-state-error-primary)}
`
    function ensureCss() {
      if (typeof document === 'undefined') return
      const id = '@local/dsh-intranet-skill-hub/skill-hub.css'
      if (document.querySelector(`style[data-plugin-css="${id}"]`) === null) {
        const tag = document.createElement('style')
        tag.dataset.plugin = '@local/dsh-intranet-skill-hub'
        tag.dataset.pluginCss = id
        tag.textContent = CSS
        document.head.appendChild(tag)
      }
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ensureCss()
        ctx.effect(() => ctx.locale.register(NS, { zh: dict.zh, en: dict.en }), 'dsh-intranet-skill-hub: dictionaries')
        const t = ctx.locale.bind(NS)
        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section',
          id: 'skill-hub',
          order: 40,
          label: () => t('nav'),
          locale: NS,
          inject: () => ({ t: (key) => t(key) }),
        }, SkillHubSection))
        // Register a matching icon so the settings nav shows our glyph instead
        // of the default gear. Must use the same id as the section.
        ctx.slots.inject('settings.section.icon', () => ctx.slots.register({
          name: 'settings.section.icon',
          id: 'skill-hub',
          order: 40,
        }, SkillHubIcon))
      },
    }
  },
})
