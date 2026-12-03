# 内网技能管理（dsh-intranet-skill-hub）

一个 [DeepSeek Harness (DSH)](https://github.com/deepseek-ai/DeepSeek-Harness) 插件，用于在内网环境下配合 [skill-dist-server](https://gitee.com/git_xuliang/agent-skills/tree/main/skill-dist-server) 查看、安装、更新、卸载、下载技能（skill），并可凭令牌发布本地技能。

安装后会在 **DSH 设置页**新增一个「内网 Skill」页面，同时提供一个 `skill_hub` 智能体工具，两者共用同一套逻辑。

## 功能

- 浏览分发服务器上的技能清单（版本、更新时间、文件数）
- 安装 / 更新技能：下载后校验 SHA256，增量替换本地目录，防 zip-slip
- 卸载技能：带二次确认
- 下载技能：浏览器流式下载并实时显示进度
- 发布本地技能到分发服务器（需要写令牌）
- 自动更新开关（默认关闭）：开启后 DSH 启动时自动把已安装技能刷新到最新版本
- 网站地址可在设置页顶部随时修改，保存在 `~/.dsh/skill-hub-config.json`，重启后仍生效

## 一键安装（通过 Git 地址）

在 DSH 中打开**插件管理**，选择「安装外部组合包 / Install bundle」，填入下面的 Git 地址即可：

```
git+https://gitee.com/git_xuliang/dsh-intranet-skill-hub.git
```

也可以让智能体执行（把 Git 地址当作安装源）：

> 用 plugin_manager 安装这个插件：git+https://gitee.com/git_xuliang/dsh-intranet-skill-hub.git

想固定到某个版本、避免后续变更影响，可在地址后加提交号：

```
git+https://gitee.com/git_xuliang/dsh-intranet-skill-hub.git#<完整40位提交SHA>
```

安装后若未自动启用，在插件列表里把「内网 Skill 管理」开关打开，并刷新 DSH Web 设置页。

> 说明：设置页 UI 依赖 DSH 的 Web 载体（webServer 同源路由）。在 Electron 桌面端以 `file://` 加载时，页面可能拿不到这些接口；此时 `skill_hub` 智能体工具仍然可用。

## 更新（通过插件市场索引，带更新提示）

仓库提供了一份符合 DSH 插件市场索引格式 1 的 [`plugin-index.json`](plugin-index.json)，每个版本都锁定了 Git 提交。添加一次索引后，DSH 的**发现 / Discover** 页会比对版本、显示「有更新」，并可一键升级（内部用新 commit 重装，失败自动回滚）。

**一次性配置：**

1. 打开 DSH Web 侧栏 → **插件** → 在**实验性插件**下启用 **自定义插件索引**（启用后会出现「已安装 / 发现」两个标签页）。
2. 在**发现**页添加索引源，地址填：

   ```
   https://gitee.com/git_xuliang/dsh-intranet-skill-hub/raw/main/plugin-index.json
   ```

**以后我发布新版本时**，会在 `plugin-index.json` 里新增一个版本条目（新的 `version`、`publishTimestamp`，以及锁定到新提交的 `commit`）。你无需改地址，打开**发现**页即可看到更新提示并一键升级。

> 如果没有启用插件市场，也可以直接卸载后重新用上面的 Git 地址安装；或把安装地址换成带 `#<完整40位提交SHA>` 的锁定形式。DSH 本身不会在后台自动更新插件，也不会主动推送通知——更新由你在插件页 / 发现页手动触发。

### 安装排障（常见错误）

- **`spawn pnpm ENOENT` / 退出码 127**：系统 PATH 里没有 `pnpm`。请优先用 DSH 的「插件管理 → 安装外部组合包」，由 DSH 用自带的 pnpm 安装；不要在普通终端里直接敲 `pnpm add`。若确实要在终端装，使用 DSH 内置 pnpm：

  ```powershell
  $node  = "$env:USERPROFILE\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe"
  $pnpm = "$env:USERPROFILE\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\pnpm\bin\pnpm.mjs"
  & $node $pnpm add git+https://gitee.com/git_xuliang/dsh-intranet-skill-hub.git
  ```

- **SSH 地址连不上**：`git+ssh://git@gitee.com/...` 需要本机配置 Gitee SSH key（且首次需确认主机指纹），否则会失败。**公开仓库用 HTTPS 地址即可**，无需任何凭据：

  ```
  git+https://gitee.com/git_xuliang/dsh-intranet-skill-hub.git
  ```

- **必须带 `git+` 前缀**：`pnpm add https://gitee.com/git_xuliang/dsh-intranet-skill-hub`（少了 `git+`）会被 pnpm 当成 tarball 下载，报 `ERR_PNPM_TARBALL_EXTRACT: Invalid checksum for TAR header`。Git 仓库地址一定要写成 `git+https://...`。

### Ubuntu / Linux（dsh-web）上的 `spawn pnpm ENOENT`

DSH Web 的插件管理面板调用的是 `pnpmCommand`（默认就是 `pnpm`），**按 PATH 解析**。如果 Ubuntu 上 PATH 里没有 pnpm，面板安装就会报 `spawn pnpm ENOENT` / 退出码 127，即使地址写对了也一样。它不会自动去找 DSH 自带的 pnpm。

**方案 A：给系统装 pnpm（最简单）**

```bash
npm install -g pnpm
# 或 Node 自带 corepack 时：
corepack enable
```

装完重启 dsh-web，再在面板里粘贴 `git+https://gitee.com/git_xuliang/dsh-intranet-skill-hub.git` 即可。

**方案 B：不改系统，复用 DSH 自带 pnpm（做一个 shim）**

```bash
# 1) 用 DSH 自带 node + pnpm.mjs 包一个可执行文件
mkdir -p ~/.dsh/bin
cat > ~/.dsh/bin/pnpm <<'EOF'
#!/bin/sh
exec "$HOME/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/node/bin/node" \
     "$HOME/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/pnpm/bin/pnpm.mjs" "$@"
EOF
chmod +x ~/.dsh/bin/pnpm

# 2) 若上面的运行时路径不存在，先看一下实际布局：
#    ls ~/.dsh/dsh-runtimes/*/dependencies/{node,pnpm}/bin
```

然后在 `~/.dsh/profiles/web/cordis.patch.yml` 的**顶层数组**里追加一项（注意缩进，和已有条目同级）：

```yaml
- id: plugin-manager
  name: "@deepseek-ai/dsh-plugin-manager"
  config:
    pnpmCommand: "/home/xul/.dsh/bin/pnpm"
```

重启 dsh-web，再装一次。这样完全走 DSH 自带的 pnpm，不依赖系统 PATH。

> 上面两种方案任选其一即可。装好后按「配置」章节填自己的内网网站地址。

### `ERR_PNPM_UNEXPECTED_STORE`（store 位置不一致）

这个错误不是地址问题，是 **pnpm 版本/仓库位置不一致**：profile 里的 `node_modules` 是用某个 pnpm 从 `~/.local/share/pnpm/store/v10` 链接出来的，而当前执行的 pnpm（常见于刚用 `corepack enable` 或 `npm i -g pnpm` 换了大版本）指向了另一个 store。常见报错：

```
Error: ERR_PNPM_UNEXPECTED_STORE
  × Unexpected store location
  help: The dependencies at "/home/xul/.dsh/profiles/web/node_modules" are currently linked from the store at "/home/xul/.local/share/pnpm/store/v10".
        If you want to use the new store location, reinstall your dependencies with "pnpm install".
```

**推荐解法：让 DSH 用回它自己的那套 pnpm（跟创建 `node_modules` 的完全一致）。** 也就是上面的**方案 B**——做 `~/.dsh/bin/pnpm` shim 并在 `~/.dsh/profiles/web/cordis.patch.yml` 里把 `pnpmCommand` 指向它，重启 dsh-web 后在面板里安装。这样不会出现 store 不一致。

**如果就想用系统 pnpm**：DSH 面板是用「清理过的环境变量」启动 pnpm 的，`--global` 配置有时读不到，所以最稳的是把 store 路径写进 **profile 自己的 `.npmrc`**（pnpm 一定会在工作目录读到它）：

```bash
mkdir -p ~/.dsh/profiles/web
echo 'store-dir=/home/xul/.local/share/pnpm/store/v10' >> ~/.dsh/profiles/web/.npmrc
```

这行的意思是「继续使用当初链接 `node_modules` 的那个 store」，不删任何东西。然后在插件面板重试 `git+https://gitee.com/git_xuliang/dsh-intranet-skill-hub.git`。

如果仍然报错（说明当前 pnpm 的体积/版本确实不认这个 store），就对整个 profile 重装一次依赖，让 `node_modules` 重新链接到当前 store：

```bash
cd ~/.dsh/profiles/web
rm -rf node_modules
pnpm install
```

⚠️ 这会重装该 profile 的所有插件依赖，可能要重新启用个别插件；执行前先确认 `package.json` / `pnpm-lock.yaml` 完好。

> 排查小命令：`cd ~/.dsh/profiles/web && pnpm config get store-dir` 看当前 pnpm 认为的 store 路径；报错里 `currently linked from the store at ...` 就是 `node_modules` 实际链接的 store。两者不一致就是这个错。

> 一句话区分：`ENOENT` = 找不到 pnpm（PATH 问题）；`ERR_PNPM_UNEXPECTED_STORE` = 找到了 pnpm 但 store 对不上（版本/路径问题）。两者都建议直接走「方案 B」一次性根治。

## 配置

进入 **设置 → 内网 Skill（Intranet Skill Manager）**：

- **网站地址**：skill-dist-server 的根地址，例如 `http://192.168.1.10:8000/skills`。默认值仅作示例，请改成你自己的内网地址。
- **自动更新已安装的 skill**：默认关闭；开启后 DSH 启动即检查并更新。
- 本地技能目录默认 `~/.agents/skills`（跨平台自动计算，无需手工填写）。

### 发布令牌

发布（publish）需要写令牌，插件**不把令牌写进源码或配置文件**。两种方式二选一：

1. 在 DSH 凭据（credentials）中登记一个引用，然后把配置项 `tokenRef` 设为该引用名；
2. 设置环境变量 `SKILLHUB_PUBLISH_TOKEN`。

仅查看 / 安装 / 下载 / 卸载技能不需要任何令牌。

## 目录结构

| 文件 | 作用 |
| --- | --- |
| `index.js` | Host 端：注册 `skill_hub` 工具 + 同源 HTTP 路由 + 启动自动更新，操作实现集中在 `createOperations()` |
| `client.js` | Client 端：`settings.section` 设置页 React 组件 + 导航图标 |
| `zip.js` | 纯标准库 ZIP 读 / 写（CRC32 + deflate） |
| `cordis.patch.yml` | bundle 注入声明与默认配置 |
| `package.json` | bundle 清单与 `dsh.bundle` / `dsh.client` 声明 |
| `locale/`, `icon.svg`, `docs/` | 多语言文案、图标、详情页 |
| `plugin-index.json` | DSH 插件市场索引（格式 1），供「发现」页显示更新提示与一键升级 |

## 协议兼容

完全兼容 skill-dist-server 的 HTTP 接口：`/manifest.json`、`/files/<archive>`、`/publish/file/<name>`、`/publish/manifest`、`/publish/commit`，以及请求头 `X-Publish-Token`。清单中的 `version` 作为网站整体更新时间在页面顶部显示一次，每个技能使用各自的 `updatedAt`。

## 许可

MIT
