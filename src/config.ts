import { Schema } from '@chatluna/schema'

/** 只影响单个对话行为的字段：开启「按会话设置」后由对话设置按会话覆盖。 */
export interface RouteSettings {
    threshold: number
    probability: number
}

export interface Config extends RouteSettings {
    enableConversationSettings: boolean
}

const defaultRouteSettings: RouteSettings = { threshold: 3, probability: 100 }

function routeFields(defaults: RouteSettings) {
    return {
        threshold: Schema.natural().min(1).max(1000).default(defaults.threshold)
            .extra('label', '连续消息阈值')
            .description('连续相同消息达到此次数时判定复读'),
        probability: Schema.number().min(0).max(100).role('slider').default(defaults.probability)
            .extra('label', '复读概率（%）')
            .description('每轮连续消息仅判定一次；0 表示不复读，100 表示必定复读')
    }
}

function checkFinite(config: RouteSettings) {
    if (Number.isNaN(config.threshold) || Number.isNaN(config.probability)) {
        throw new Error('连续消息阈值和复读概率必须是有限数值')
    }
}

/** 对话设置「插件」标签页的会话级 Schema，插件配置中的取值作为未设置时的默认值。 */
export function routeSchema(defaults: RouteSettings): Schema<RouteSettings> {
    return Schema.intersect([Schema.object(routeFields(defaults)).checked(checkFinite)])
}

const { threshold, probability } = routeFields(defaultRouteSettings)

// The plugin settings page only treats object, intersect and union roots as forms.
export const Config: Schema<Config> = Schema.intersect([
    Schema.object({
        enableConversationSettings: Schema.boolean().default(false)
            .extra('label', '按会话设置')
            .description('开启后，连续消息阈值和复读概率移至「对话设置 → 插件 → 复读」，会话规则优先，此处的取值作为未设置时的默认值；关闭时所有会话使用此处的设置')
    }).description('基础设置'),
    // Off shows the fields here for every conversation; on hides them as the namespace defaults. Both branches share
    // the field names, so toggling keeps the values. Only the fields hide: the form drops hidden branches before matching.
    Schema.union([
        Schema.object({ enableConversationSettings: Schema.const(false), threshold, probability })
            .description('复读设置'),
        Schema.object({
            enableConversationSettings: Schema.const(true).required(),
            threshold: threshold.hidden(),
            probability: probability.hidden()
        })
    ]).checked(checkFinite)
])
