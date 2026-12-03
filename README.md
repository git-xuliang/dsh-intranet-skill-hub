# 内网 Skill 管理（dsh-skill-hub）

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
git+https://gitee.com/git_xuliang/dsh-skill-hub.git
```

也可以让智能体执行（把 Git 地址当作安装源）：

> 用 plugin_manager 安装这个插件：git+https://gitee.com/git_xuliang/dsh-skill-hub.git

想固定到某个版本、避免后续变更影响，可在地址后加提交号：

```
git+https://gitee.com/git_xuliang/dsh-skill-hub.git#<完整40位提交SHA>
```

安装后若未自动启用，在插件列表里把「内网 Skill 管理」开关打开，并刷新 DSH Web 设置页。

> 说明：设置页 UI 依赖 DSH 的 Web 载体（webServer 同源路由）。在 Electron 桌面端以 `file://` 加载时，页面可能拿不到这些接口；此时 `skill_hub` 智能体工具仍然可用。

### 安装排障（常见错误）

- **`spawn pnpm ENOENT` / 退出码 127**：系统 PATH 里没有 `pnpm`。请优先用 DSH 的「插件管理 → 安装外部组合包」，由 DSH 用自带的 pnpm 安装；不要在普通终端里直接敲 `pnpm add`。若确实要在终端装，使用 DSH 内置 pnpm：

  ```powershell
  $node  = "$env:USERPROFILE\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe"
  $pnpm = "$env:USERPROFILE\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\pnpm\bin\pnpm.mjs"
  & $node $pnpm add git+https://gitee.com/git_xuliang/dsh-skill-hub.git
  ```

- **SSH 地址连不上**：`git+ssh://git@gitee.com/...` 需要本机配置 Gitee SSH key（且首次需确认主机指纹），否则会失败。**公开仓库用 HTTPS 地址即可**，无需任何凭据：

  ```
  git+https://gitee.com/git_xuliang/dsh-skill-hub.git
  ```

- **必须带 `git+` 前缀**：`pnpm add https://gitee.com/git_xuliang/dsh-skill-hub`（少了 `git+`）会被 pnpm 当成 tarball 下载，报 `ERR_PNPM_TARBALL_EXTRACT: Invalid checksum for TAR header`。Git 仓库地址一定要写成 `git+https://...`。再次强调：**最省事的方式是在 DSH 插件管理界面里安装**，地址填 `git+https://gitee.com/git_xuliang/dsh-skill-hub.git`，由 DSH 用内置 pnpm 处理，不用自己敲命令。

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

## 协议兼容

完全兼容 skill-dist-server 的 HTTP 接口：`/manifest.json`、`/files/<archive>`、`/publish/file/<name>`、`/publish/manifest`、`/publish/commit`，以及请求头 `X-Publish-Token`。清单中的 `version` 作为网站整体更新时间在页面顶部显示一次，每个技能使用各自的 `updatedAt`。

## 许可

MIT
