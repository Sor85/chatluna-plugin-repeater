# AGENTS.md

## 项目

ChatLuna v2 连续消息复读插件，独立源码目录，MIT 协议。通过宿主原生配置表单设置阈值和概率；开启「按会话设置」后改由对话设置按会话覆盖。不提供独立 WebUI，不调用模型。

## 开发与验证

- 只修改本源码目录，通过 `node scripts/sync.mjs <ChatLuna-V2目录>` 单向同步至宿主 `external/repeater`，不直接修改副本或宿主核心。
- 本目录不安装依赖、不生成锁文件。脚本仅依赖 Node.js 内置模块；`@chatluna/*`、类型检查、测试、构建在宿主 Yarn workspace 中解析和运行。
- 每次代码、配置、发布文档变更后，同步并运行：`yarn --cwd <宿主>/external/repeater typecheck`、`yarn --cwd <宿主>/external/repeater test`、`yarn --cwd <宿主> exec tsc --build external/repeater/tsconfig.json`、`yarn --cwd <宿主> yakumo rolldown repeater`。后两条共同完成插件构建，避免共享 `tsconfig.temp.json`。
- 实机验证使用 onebot-sandbox 独立测试空间，不操作真实群聊或主场景。token 只由运行时环境变量传入，不写入源码、报告或发布包。
- 运行修改后的插件前完整停止宿主 launcher 和 worker，确认端口释放后重新启动，核对加载路径和新进程。
- 不自动创建分支、提交或发布。共享宿主安装依赖、配置变更和重启需串行进行。

## 发布

- 发布到 npm 由 GitHub Actions 完成：推送 `v<版本>` 标签触发 `.github/workflows/publish.yml`，流程在 `sor85-chatluna-plugins/plugin-ci`。发版在 `CHANGELOG.md` 写「## 未发布」段落并提交推送后，运行 `node ../plugin-ci/scripts/release.mjs .`。`scripts/publish.mjs` 只用于 `--dry-run` 演练或 Actions 不可用时的应急发布：它发布后也会推送标签，会再触发一次 Actions 并因版本已存在而失败。
- 在源码目录运行 `node scripts/publish.mjs`；`--dry-run` 只演练、不发布或推送 tag，`--help` 查看参数。版本取 `package.json`，脚本不自动加版本号。
- 宿主默认相对源码目录的 `../../chatluna-v2-mirror`，可用 `CHATLUNA_V2_ROOT` 覆盖。不要在源码目录安装依赖。
- 正式发布前提交并推送版本变更，使用 `npm login` 登录；启用两步验证时支持 `--otp=<六位验证码>`。凭据不入库，OTP 不写入日志。
- 脚本要求独立仓库、工作区干净、非 detached HEAD、版本 tag 不存在；正式发布还要求当前 HEAD 与 `origin/<分支>` 一致。流程：同步 → 清空副本 `lib`、`dist`、`tsconfig.tsbuildinfo` → 类型检查、构建、测试 → `yarn pack` → 解压后从目录 `npm publish --access public` → 为所发布提交打版本 tag 并推送。
- `alpha`、`beta`、`rc`、`next` 预发布版本使用对应 npm dist-tag。演练跳过远程同步和 npm 登录检查，不要求配置 origin；临时包与解压目录保留供检查。
- npm 发布成功但 tag 推送失败时，只补齐对应提交的 tag 和推送，不重复执行 npm 发布。npm 可能短暂出现 `0.0.0-stage` 占位版本，核对正式版本及 dist-tag 后再判断发布结果。

## 目录说明

- `src/AGENTS.md`：配置、按会话设置、消息监听、计数与生命周期。
- `tests/AGENTS.md`：行为测试、宿主消息链与路由测试、配置表单渲染测试及规范清单守卫。
- `scripts/AGENTS.md`：单向同步与独立沙箱验证。
