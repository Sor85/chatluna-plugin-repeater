# src 开发约定

适用范围：`src/`。同时遵守根 `AGENTS.md`；验证要求见 `tests/AGENTS.md`。

- `index.ts` 只声明入口和依赖；配置使用 `@chatluna/schema`，会话取值放在 `settings.ts`，消息行为放在 `repeater.ts`。
- 配置分两处，同一字段只出现在一处：阈值和概率只影响单个会话，属于会话级（`RouteSettings`）；`enableConversationSettings`（「按会话设置」，默认关闭）留在插件设置基础组。新增字段先按此归类。
- 开关关闭时会话级字段显示在插件设置，所有会话使用插件配置，不注册路由命名空间、不读取规则；开启时在 `ctx.inject(['routing'])` 中以 `ctx.chatluna.routing.define('repeater', { applies: 'live', ui: { tab: 'rules.plugins' } })` 注册到对话设置，插件配置中的同名取值作为 `routeSchema` 默认值。不自动写入规则；关闭后宿主保留规则中的取值，重新开启即恢复。
- 插件 `Config` 的会话级组是按开关取分支的 union：`false` 分支显示「复读设置」组，`true` 分支同一批字段各自 `.hidden()`。分支本身不能 `.hidden()`：宿主表单选分支前丢弃隐藏分支，只剩一个分支时匹配失败会退回显示全部分支。开关标记放在组内同一个 `Schema.object` 里，标题只声明一次；两分支共用字段名，切换开关不丢失取值。NaN 校验 `.checked()` 放在整个 union 上，不放在分支上：表单同样丢弃 `transform` 分支。
- `RepeaterSettings.of(session)` 是会话取值的唯一入口，每条消息读取 `routing.resolve(routing.matchInput(session))`，不在注册时缓存，规则修改即时生效；读 `Resolution.values` 而非 `get`，避免命名空间未注册时抛错。开关关闭或路由服务缺失时只用插件配置；规则取值非法时记录警告并回退插件配置。`RuleValueMap` 用模块增强声明，不用类型断言。
- `Config` 保持 `object`、`intersect` 或 `union` 根节点，额外 `.checked()` 放在内部节点（见 `config.ts`）。当前宿主插件设置页按根节点类型选择表单，根 `transform` 会退回 YAML；不能为了额外校验让原生配置表单失效。
- 复读概率通过宿主原生 `slider` 角色编辑，保持 0–100 的百分比数值，不设整数步长校验，以保留旁侧输入框输入小数概率的能力；不自建控件或覆盖宿主样式。
- 监听 Koishi 兼容服务的 `attach` 事件，在宿主用户/群权限检查之后、AI 消费之前计数。不用原始 `message` 或 prepend middleware 绕过权限，也不消费其他插件的消息链。
- 阈值采用达到即触发的语义：默认 3 在用户第 3 条连续相同消息后触发，设为 1 时首条即触发。每轮只抽样一次，未命中概率、发送失败均不在同轮重试。不同内容开启新一轮。
- 按平台、机器人、群/私聊会话隔离，匹配完整消息元素的序列化内容，不裁剪正文或移除提及。图片（`img`/`image`）带有与 `src` 不同的非空 `file` 时，比较前去掉 `src`、`url`：OneBot 等适配器每次投递的下载地址带不同的 `fileid`/`rkey`，`file` 才是内容派生的稳定名称（见 `fingerprintContent`）；缺少 `file` 时按原样比较，不裁剪 URL 参数以免不同图片误判相同。发送原元素，不把用户文本作为模板或组件求值。
- 忽略自身、带机器人标记的消息及宿主已注册机器人，防止相互复读。状态只在内存，生命周期结束时清空；缓存有容量上限，不长期保存历史消息。
- 不依赖模型、宿主数据库或私有配置文件。插件配置更新由插件重载生效，对话设置规则即时生效。`RepeatTracker` 不持有配置，阈值和概率随每条消息传入。
