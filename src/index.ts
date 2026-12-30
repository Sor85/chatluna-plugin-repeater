import type { Context } from 'cordis'
import { Config } from './config'
import { registerRepeater } from './repeater'
import { RepeaterSettings } from './settings'

export { Config }
export const name = 'chatluna-repeater'
export const inject = ['koishi']

export function apply(ctx: Context, config: Config) {
    const settings = new RepeaterSettings(ctx, config)
    // With 按会话设置 on, the threshold and probability move to 对话设置 → 插件; otherwise the plugin config holds them.
    if (config.enableConversationSettings) ctx.inject(['chatluna:routing'], (ctx) => settings.register(ctx))
    registerRepeater(ctx, settings)
}
