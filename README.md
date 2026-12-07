# 内网技能（dsh-intranet-skill-hub）

一个 [DeepSeek Harness (DSH)](https://github.com/deepseek-ai/DeepSeek-Harness) 插件，在内网环境下配合 [skill-dist-server](https://github.com/git-xuliang/skill-dist-server)（[Gitee 镜像](https://gitee.com/git_xuliang/skill-dist-server)）查看、安装、更新、卸载、下载技能（skill），并可凭令牌发布本地技能。

安装后在 **DSH 设置页**新增「内网技能」页面，同时提供 `skill_hub` 智能体工具，两者共用同一套逻辑。

## 功能

- 浏览分发服务器的技能清单（版本、更新时间、文件数），支持名称/简介搜索
- 安装 / 更新：下载后校验 SHA256，增量替换，防 zip-slip
- 卸载：带二次确认；下载：浏览器流式下载并实时显示进度
- 发布本地技能（需写令牌）
- 自动更新开关（默认关闭）：开启后 DSH 启动时自动更新已安装技能
- 网站地址可在设置页顶部随时修改，保存在 `~/.dsh/skill-hub-config.json`

## 一键安装（推荐：npm）

已发布到 npm：**https://www.npmjs.com/package/dsh-intranet-skill-hub**

从 dsh-market 收录安装即可自动走 npm 镜像，无需 GitHub 代理；也可让智能体执行：

```
用 plugin_manager 安装 dsh-intranet-skill-hub
```

不带版本号即安装当前最新版（DSH 会把解析到的确切版本记入 profile）；以后发新版照常能收到更新提示。只有需要把某台机器固定在特定版本不跟随升级时，才写成 `dsh-intranet-skill-hub@<版本号>`。

npm 包名与 GitHub 仓库 `package.json` 中的 `name` 一致，`repository` 字段指向本仓库，因此 dsh-market 的 npm 映射探测可自动识别。

## 发新版（维护者）

推送 `v*` 标签即自动发布到 npm（GitHub Actions，见 `.github/workflows/publish.yml`，采用 npm Trusted Publishing / OIDC，**无需任何 token 或 secret**）：

```
# 1. 改 package.json 的 version（例如 1.0.8），同步更新 plugin-index.json
# 2. 提交后打标签并推送
git tag v1.0.8
git push github main --tags
```

标签里的版本号必须与 `package.json` 的 `version` 完全一致，否则校验步骤会拒绝发布。CI 用 `npm publish --access public` 通过 OIDC 免 token 发布，并附带 provenance 溯源签名；约 1–2 分钟后 `https://registry.npmjs.org/dsh-intranet-skill-hub` 可见新版本。

前提（已配置好，维护者勿动）：npmjs.com 该包的 Trusted Publisher 绑定到 `git-xuliang/dsh-intranet-skill-hub` 的 `publish.yml`，且工作流具备 `id-token: write` 权限。npm 账号需开启 2FA。

## 从 Git 仓库安装

本项目在两个镜像同步维护，内容完全一致，任选其一：

| 镜像 | 地址 | 适合 |
| --- | --- | --- |
| GitHub | `https://github.com/git-xuliang/dsh-intranet-skill-hub` | 从 dsh-market 收录安装 / 海外 |
| Gitee | `https://gitee.com/git_xuliang/dsh-intranet-skill-hub` | 国内访问更快 |

在 DSH「插件管理 → 安装外部组合包」填入 Git 地址（把 `<host>` 换成 `github.com/git-xuliang` 或 `gitee.com/git_xuliang`）：

```
git+https://<host>/dsh-intranet-skill-hub.git
```

固定到某个提交（推荐，便于审计与可复现更新）：

```
git+https://<host>/dsh-intranet-skill-hub.git#<完整40位提交SHA>
```

也可让智能体执行，例如：`用 plugin_manager 安装 git+https://github.com/git-xuliang/dsh-intranet-skill-hub.git`。

> 必须带 `git+` 前缀；公开仓库用 HTTPS 即可，无需 SSH key 或任何凭据。仓库根目录的 `push-both.sh` 可一次推送到两端并校验一致性。
> 设置页 UI 依赖 DSH Web 载体的同源路由，Electron 桌面端以 `file://` 加载时接口可能不可用，但 `skill_hub` 工具始终可用。

## 为什么收录在 dsh-market

安装插件这一步本身依赖 pnpm。DSH 桌面板由启动器注入自带 pnpm，而 Web 板从 PATH 找 `pnpm`——PATH 里没有就会报 `spawn pnpm ENOENT`。从 dsh-market 安装时，市场会复用宿主注入的 pnpm，或自动 `corepack enable` / `npm i -g pnpm` 补齐环境，无需手动配置。这也是推荐从市场安装的原因。

## 更新提示

仓库提供符合 DSH 插件市场索引格式 1 的 [`plugin-index.json`](plugin-index.json)，每个版本锁定 Git 提交。启用 DSH 的实验性「自定义插件索引」并在「发现」页添加一次索引源后，即可看到版本更新并一键升级（失败自动回滚）。

> DSH 不会后台自动更新插件，也不会主动推送通知——更新由用户在插件页 / 发现页手动触发。分支地址安装不显示更新提示，需用上面的固定提交地址。

## 配置

进入 **设置 → 内网技能**：

- **网站地址**：skill-dist-server 根地址，例如 `http://192.168.1.10:8000/skills`（默认值仅作示例，请改成自己的内网地址）。
- **自动更新已安装的 skill**：默认关闭。
- 本地技能目录默认 `~/.agents/skills`，跨平台自动计算。

**发布令牌**：发布需要写令牌，插件不把令牌写进源码或配置。二选一：在 DSH 凭据中登记引用并设 `tokenRef`，或设环境变量 `SKILLHUB_PUBLISH_TOKEN`。查看 / 安装 / 下载 / 卸载无需令牌。

## 目录结构

| 文件 | 作用 |
| --- | --- |
| `index.js` | Host 端：`skill_hub` 工具 + 同源 HTTP 路由 + 启动自动更新 |
| `client.js` | Client 端：`settings.section` 设置页 React 组件 + 导航图标 |
| `zip.js` | 纯标准库 ZIP 读 / 写（CRC32 + deflate） |
| `cordis.patch.yml` | bundle 注入声明与默认配置 |
| `package.json` | bundle 清单与 `dsh.bundle` / `dsh.client` 声明 |
| `locale/`, `icon.svg`, `docs/` | 多语言文案、图标、详情页 |
| `plugin-index.json` | DSH 插件市场索引（格式 1） |

## 协议兼容

兼容 [skill-dist-server](https://github.com/git-xuliang/skill-dist-server) 的 HTTP 接口：`/manifest.json`、`/files/<archive>`、`/publish/file/<name>`、`/publish/manifest`、`/publish/commit`，以及请求头 `X-Publish-Token`。

## 许可

MIT
