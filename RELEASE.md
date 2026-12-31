# Folio 的 Mac 安装包

Folio 需要在 macOS 上完成打包、签名检查和启动自检。浏览器版无需安装打包工具。安装包内含 Electron，使用者不需要安装 Node.js。

## 选择构建方式

| 目标 | 命令 | 输出 |
| --- | --- | --- |
| 开发时检查文件 | `npm run build:mac -- --check` | 仅校验，不下载、不生成应用 |
| 自己在 Mac 上试用 | `npm run build:mac` | 本机临时签名的 Folio.app |
| 内部测试安装包 | `npm run dist:mac -- beta` | 带 beta 标记的 DMG、ZIP、SHA-256 校验文件 |
| 准备正式分发 | `npm run dist:mac -- signed` | 经 Developer ID 签名、公证和验证的 DMG、ZIP、校验文件、更新清单 |

### GitHub Actions

工作流 **Folio macOS installers** 仅在公开仓库的 main 分支上手动触发。私有仓库和内部仓库会在分配运行器之前跳过任务。公开仓库使用 GitHub 的标准 macOS 运行器，分别为 Apple 芯片和 Intel 构建。请勿改用付费的大型运行器。工作流使用只读仓库权限，不会创建 GitHub Release 或更改仓库可见性。

希望完全避免托管构建用量时，请在自己的 Mac 上使用下方本机构建步骤。测试版不需要 Apple Developer ID。正式公证版需要有效的开发者身份。用户使用工作台不依赖本仓库的 CI、官网或开发者账户。

1. 在 GitHub 的 Actions 中选择上述工作流并点击 **Run workflow**，先选 `beta`。也可使用 `gh workflow run mac.yml --ref main -f channel=beta`。
2. 两个任务都会运行测试、启动检查、打包、签名验证以及解压后的 Electron 工作台自检。在运行记录的 Artifacts 区域下载 `Folio-beta-arm64` 或 `Folio-beta-x64`。构建产物保留 7 天，请勿在产物或日志中加入任何凭据、个人资料或测试输入。
3. 从产物中解压 DMG，打开并将 Folio 拖进应用程序文件夹。Beta 未经过 Apple 公证，可能被 Gatekeeper 拦截。对外分发请使用签名版。
4. 正式版配置好以下凭据后选择 `signed`。未配置或验证失败时，工作流不会退回临时签名。

### 本机生成安装包

使用原生架构的 Node.js 24 和当前的 macOS 命令行开发工具。构建环境需要联网。签名版还需要支持 notarytool 和 stapler 的 Xcode。先检查项目并安装锁定版本的构建依赖。

```sh
npm test
node start.mjs --check
npm run build:mac -- --check
npm ci --prefix build --include=dev --ignore-scripts --no-fund --no-audit
npm run dist:mac -- beta
```

命令只为当前 Node 进程的架构构建。输出位于 `dist/beta-arm64` 或 `dist/beta-x64`。再次构建前，请将该目录移到其他位置。已有产物不会被删除或覆盖。

## 签名与配置

在 GitHub 的 Settings → Secrets and variables → Actions 中配置。凭据应放在 Secrets。本机构建可使用对应环境变量。请勿将证书、私钥、Apple 凭据或私有访问令牌写入代码、工作流或应用。

| Secret | 用途 |
| --- | --- |
| CSC_LINK | 包含 Developer ID Application 证书和私钥的 P12 文件的 Base64 内容 |
| CSC_KEY_PASSWORD | P12 密码 |
| APPLE_ID | 提交公证的 Apple 账号 |
| APPLE_APP_SPECIFIC_PASSWORD | 该账户用于公证的 App 专用密码 |
| APPLE_TEAM_ID | 与签名证书一致的 10 位团队 ID |

以下内容属于公开构建配置，应使用 Variables。正式版只应使用由发布者控制的公开下载仓库。

| Variable | 配置 |
| --- | --- |
| FOLIO_RELEASE_REPOSITORY | 公开安装包仓库的 owner/repo，默认 qiantoman/Folio-releases。需在分发前确认仓库归属和可见性 |
| FOLIO_POSTHOG_PROJECT_TOKEN | 可选，限可公开的 phc_ 项目写入令牌。不要填写个人 API 密钥 |
| FOLIO_POSTHOG_REGION | 项目所在区域 us 或 eu，与令牌配套。未设置时沿用 lib/analytics-config.json |

在没有配置统计项目时，Folio 不会上报。配置项目后也需要用户主动同意。测试版和正式版都通过 Electron 的 safeStorage 配合系统钥匙串保护桌面登录信息。临时签名变更可能导致钥匙串再次请求授权。请在导入账号前备份本机数据，不要将备份和应用一起分发。

## 正式版发布和更新

1. 每次发布都递增 package.json 中的三段式稳定版本号。开发者团队和 appId 必须保持一致。
2. 在两种架构上运行 signed 构建。下载两份产物并解压。分别在解压后的文件夹执行 `shasum -a 256 -c *.sha256`。在真实 Mac 上验证全新安装以及从上一正式版更新。
3. 在已确认归属的公开安装包仓库中创建形如 `v0.6.0` 的草稿 Release。将两个架构的 DMG、ZIP、.sha256 和 `folio-mac-arm64.json`、`folio-mac-x64.json` 原样上传。请保留 ZIP 文件和文件名，避免重新压缩。请勿将工作流的外层压缩包作为更新包上传。
4. 完成检查并获得发布授权后，将草稿设为最新稳定版。仅分发安装包无需公开开发仓库。应用内不会存储 GitHub 私有令牌。

已签名的正式版启动时检查一次 GitHub 的 `releases/latest/download/folio-mac-<arch>.json`。该请求不带账号、设备 ID 或阅读内容，GitHub 可以看到连接 IP 和请求的架构。也可点 Folio 菜单中的 **检查更新… / Check for Updates…**。网页、临时签名应用和 Beta 不会自动查询。

仅当版本较新且清单有效时，应用才会询问是否下载。确认后，Folio 从配置的仓库和版本拼出固定的 ZIP 地址，将该地址、长度和 SHA-256 一次性交给 Electron 的 Squirrel.Mac。更新使用系统代码签名校验。下载并验证成功后，可以立即重启，也可以等下一次启动。选择“稍后”不会取消已经同意的安装。请先保存工作。更新失败时可手动下载并验证新版 DMG。

参考 [Electron 更新机制](https://www.electronjs.org/docs/latest/api/auto-updater)、[Electron safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage)、[Apple 的 Mac 软件分发说明](https://developer.apple.com/macos/distribution/)。
