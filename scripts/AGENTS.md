# scripts 开发约定

适用范围：`scripts/`。同时遵守根 `AGENTS.md`；验证范围见 `tests/AGENTS.md`。

- 脚本仅使用 Node.js 内置模块，不在源码仓库安装依赖。
- 同步只写入参数指定宿主的 `external/repeater`。先检查宿主、目标归属和符号链接，只覆盖白名单源码；只删除上一次同步清单中已移除的文件，保留依赖和构建产物。
- 接受 Windows 路径分隔符，不写死开发环境绝对路径。不自动改动宿主配置、提交或发布。
- 沙箱脚本通过 HTTP API 创建独立测试空间，用随机十进制 ID 防止冲突。写操作带幂等键；成功 complete、失败 fail，释放测试机器人。
- 沙箱认证仅来自 `ONEBOT_SANDBOX_TOKEN`；不打印凭据、不操作主场景、不申请提高凭据权限。API 地址由 `ONEBOT_SANDBOX_URL` 提供。
- `publish.mjs` 是手动执行的发布入口，复用 `sync.mjs` 校验宿主与目标后才清理副本产物；不另写同步逻辑、不清理共享目录、不执行依赖安装。
- 发布命令用独立参数数组启动，不通过 shell 拼接；未知参数必须拒绝，避免误写 `--dry-run` 导致正式发布。子进程失败信息不展开参数，防止 OTP 泄露。
- 演练仍完整运行验证与打包，但必须带 `npm publish --dry-run`，不执行 npm 登录检查、Git fetch、tag 或 push。正式发布校验已推送提交，并在发布前再次确认源码未变化；只在 npm 成功后打 tag。
- 必须用 `yarn pack` 改写 workspace 版本，并解压后从目录发布以保留 README 元数据。Git tag 失败须明确说明 npm 已发布，不能自动重新发布。
