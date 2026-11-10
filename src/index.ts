import type { Context } from 'cordis'
import { Config } from './config'
import { registerRepeater } from './repeater'

export { Config }
export const name = 'chatluna-repeater'
export const inject = ['koishi']

export function apply(ctx: Context, config: Config) {
    registerRepeater(ctx, config)
}
