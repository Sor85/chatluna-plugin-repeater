# scripts 开发约定

适用范围：`scripts/`。同时遵守根 `AGENTS.md`；验证范围见 `tests/AGENTS.md`。

- 脚本仅使用 Node.js 内置模块，不在源码仓库安装依赖。
- 同步只写入参数指定宿主的 `external/repeater`。先检查宿主、目标归属和符号链接，只覆盖白名单源码；只删除上一次同步清单中已移除的文件，保留依赖和构建产物。
- 接受 Windows 路径分隔符，不写死开发环境绝对路径。不自动改动宿主配置、提交或发布。
- 沙箱脚本通过 HTTP API 创建独立测试空间，用随机十进制 ID 防止冲突。写操作带幂等键；成功 complete、失败 fail，释放测试机器人。
- 沙箱认证仅来自 `ONEBOT_SANDBOX_TOKEN`；不打印凭据、不操作主场景、不申请提高凭据权限。API 地址由 `ONEBOT_SANDBOX_URL` 提供。
