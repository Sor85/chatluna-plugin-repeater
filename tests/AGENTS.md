# tests 开发约定

适用范围：`tests/`。同时遵守根 `AGENTS.md`；业务规则见 `src/AGENTS.md`，沙箱脚本见 `scripts/AGENTS.md`。

- 覆盖达到阈值即触发的边界（包括阈值 1 的首条消息）、概率边界和单次抽样、断连重计数、重复投递、群/私聊/机器人隔离、自身消息、原始元素、并发及卸载重载。
- 集成测试使用真实 Cordis、Koishi 兼容层及 SQLite 内存数据库，只替换消息传输边界，不复制业务实现。
- 验证 attach 权限拒绝与 AI 提前消费时的行为。不读取或修改宿主数据。
- 用宿主 `schemaDocument(Config)` 验证传输后的根类型能进入原生配置表单，且阈值和概率字段保留默认值、范围及中文标签，概率字段保留 `slider` 角色；仅验证服务端 `safeParse` 不足以保证表单可用。
- 发布脚本测试使用临时 Git 仓库和本地 bare 远程，Yarn/npm 由 `tests/fixtures/publish-cli.mjs` 替代；允许测试预检查、打包和 tag 流程，不连接 npm 或 GitHub，不操作真实凭据。
- 目录清单守卫验证每份子目录 AGENTS.md 都在根清单登记，登记路径都存在。
