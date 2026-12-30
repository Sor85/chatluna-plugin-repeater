import { Context } from 'cordis'
import Fs from '@cordisjs/fs'
import NodeFs from '@cordisjs/fs-node'
import { installNamespace } from 'chatluna/namespace'
import { h, Session as SatoriSession } from '@satorijs/core'
import Database from '@cordisjs/database'
import SqliteDriver from '@cordisjs/database-sqlite'
import Permissions from '@chatluna/permission'
import Koishi from 'koishi'
import * as plugin from '../../src'
import { Config } from '../../src/config'

const hosts: Context[] = []

/** Disposes every host created since the last call; register with `afterEach`. */
export async function disposeHosts() {
    for (const ctx of hosts.splice(0)) await ctx.fiber.dispose()
}

export interface MessageOptions {
    userId?: string
    channelId?: string
    selfId?: string
    platform?: string
    direct?: boolean
    isBot?: boolean
    messageId?: string
}

/** Only the transport boundary is replaced; `beforePlugin` loads host services such as routing before the plugin. */
export async function setup(config: Partial<Config> = {}, beforePlugin?: (ctx: Context) => void | Promise<void>) {
    const ctx = installNamespace(new Context())
    hosts.push(ctx)
    await ctx.plugin(Fs)
    await ctx.plugin(NodeFs)
    await ctx.plugin(Database)
    await ctx.plugin(SqliteDriver, { path: ':memory:' })
    await ctx.plugin(Permissions, {})
    await ctx.plugin(Koishi, { prefix: ['/'] })
    await beforePlugin?.(ctx)
    const parsed = Config.safeParse(config)
    if (!parsed.success) throw parsed.error
    const fiber = ctx.plugin(plugin, parsed.data)
    await fiber
    const sent: { platform: string, selfId: string, channelId: string, content: string }[] = []
    let sequence = 0
    let failSend = false
    let attempts = 0
    async function send(content: string, options: MessageOptions = {}) {
        const bot = {
            ctx, platform: options.platform ?? 'onebot', selfId: options.selfId ?? '9000',
            async sendMessage(channelId: string, fragment: h.Fragment) {
                attempts++
                if (failSend) return []
                sent.push({ platform: this.platform, selfId: this.selfId, channelId, content: h.normalize(fragment).join('') })
                return [String(attempts)]
            }
        }
        // Only the transport boundary is replaced; Session and middleware remain real.
        const session: SatoriSession = Reflect.construct(SatoriSession, [bot, {
            type: 'message', platform: bot.platform, selfId: bot.selfId,
            user: { id: options.userId ?? '1000', name: '测试用户', isBot: options.isBot },
            channel: { id: options.channelId ?? '2000', type: options.direct ? 1 : 0 },
            guild: options.direct ? undefined : { id: options.channelId ?? '2000' },
            message: { id: options.messageId ?? String(++sequence) }
        }])
        session.content = content
        await ctx.parallel(session, 'message', session)
    }
    return { ctx, fiber, sent, send, fail: () => { failSend = true }, attempts: () => attempts }
}
