import { Schema } from '@chatluna/schema'

export interface Config {
    threshold: number
    probability: number
}

// The plugin settings page only treats object, intersect and union roots as forms.
export const Config: Schema<Config> = Schema.intersect([
    Schema.object({
        threshold: Schema.natural().min(1).max(1000).default(3)
            .extra('label', '连续消息阈值')
            .description('连续相同消息达到此次数时判定复读'),
        probability: Schema.number().min(0).max(100).role('slider').default(100)
            .extra('label', '复读概率（%）')
            .description('每轮连续消息仅判定一次；0 表示不复读，100 表示必定复读')
    }).checked((config) => {
        if (Number.isNaN(config.threshold) || Number.isNaN(config.probability)) {
            throw new Error('连续消息阈值和复读概率必须是有限数值')
        }
    })
])
