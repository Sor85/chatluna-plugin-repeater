import { afterEach, describe, expect, it } from 'vitest'
import { Context } from 'cordis'
import { h, Session as SatoriSession } from '@satorijs/core'
import Database from '@cordisjs/plugin-database'
import SqliteDriver from '@cordisjs/plugin-database-sqlite'
import Permissions from '@chatluna/permission'
import Koishi from 'koishi'
import * as plugin from '../src'
import { Config } from '../src/config'

const hosts: Context[] = []
afterEach(async () => {
    for (const ctx of hosts.splice(0)) await ctx.fiber.dispose()
})

interface MessageOptions {
    userId?: string
    channelId?: string
    selfId?: string
    platform?: string
    direct?: boolean
    isBot?: boolean
    messageId?: string
}

async function setup(config: Partial<Config> = {}, beforePlugin?: (ctx: Context) => void) {
    const ctx = new Context()
    hosts.push(ctx)
    await ctx.plugin(Database)
    await ctx.plugin(SqliteDriver, { path: ':memory:' })
    await ctx.plugin(Permissions, {})
    await ctx.plugin(Koishi, { prefix: ['/'] })
    beforePlugin?.(ctx)
    const parsed = Config.safeParse(config)
    if (!parsed.success) throw parsed.error
    const fiber = await ctx.plugin(plugin, parsed.data)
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

describe('宿主真实消息链', () => {
    it.each([false, true])('默认前 2 条不回复，第 3 条复读且不循环（不同用户：%s）', async (differentUsers) => {
        const host = await setup()
        expect(host.sent).toHaveLength(0)
        for (let i = 0; i < 2; i++) await host.send('你好', { userId: differentUsers ? String(1000 + i) : '1000' })
        expect(host.sent).toHaveLength(0)
        await host.send('你好')
        expect(host.sent.map((message) => message.content)).toEqual(['你好'])
        for (let i = 0; i < 5; i++) await host.send('你好')
        expect(host.sent).toHaveLength(1)
    })

    it('阈值 1 在首条消息后触发，每轮仍只复读一次', async () => {
        const host = await setup({ threshold: 1 })
        await host.send('第一轮')
        expect(host.sent.map((message) => message.content)).toEqual(['第一轮'])
        await host.send('第一轮')
        expect(host.sent).toHaveLength(1)
        await host.send('第二轮')
        expect(host.sent.map((message) => message.content)).toEqual(['第一轮', '第二轮'])
    })

    it('独立于已注册的 AI 消费中间件，不截断后续处理', async () => {
        let consumed = 0
        const host = await setup({ threshold: 2 }, (ctx) => {
            ctx.middleware(() => { consumed++ })
        })
        await host.send('普通消息')
        await host.send('普通消息')
        expect(consumed).toBe(2)
        expect(host.sent.map((message) => message.content)).toEqual(['普通消息'])
    })

    it.each(['attach-user', 'attach-channel'])('尊重 %s 的权限拒绝', async (event) => {
        const host = await setup({ threshold: 2 }, (ctx) => {
            if (event === 'attach-user') ctx.on('attach-user', () => true)
            else ctx.on('attach-channel', () => true)
        })
        for (let i = 0; i < 4; i++) await host.send('禁止回复')
        expect(host.sent).toHaveLength(0)
    })

    it('群聊、私聊、平台和机器人账号计数独立', async () => {
        const host = await setup({ threshold: 2 })
        const scopes: MessageOptions[] = [
            { channelId: '2000' }, { channelId: '3000' },
            { direct: true, userId: '1000', channelId: 'private:1000' },
            { direct: true, userId: '1001', channelId: 'private:1001' },
            { direct: true, userId: '1000', channelId: 'private:1000', selfId: '9001' },
            { platform: 'other', channelId: '2000' }
        ]
        for (const scope of scopes) await host.send('独立计数', scope)
        expect(host.sent).toHaveLength(0)
        for (const scope of scopes) await host.send('独立计数', scope)
        expect(host.sent).toHaveLength(scopes.length)
    })

    it('忽略自身与显式 bot 消息，不干扰人的计数', async () => {
        const host = await setup({ threshold: 2 })
        await host.send('人类消息')
        await host.send('机器人消息', { userId: '9000' })
        await host.send('机器人消息', { userId: '9001', isBot: true })
        await host.send('人类消息')
        expect(host.sent.map((message) => message.content)).toEqual(['人类消息'])
    })

    it('保留图片、提及和转义文本，不执行用户标记', async () => {
        const host = await setup({ threshold: 2 })
        const content = [h.text('<execute>/echo secret</execute> & 文本'), h('at', { id: '1001' }), h('img', { src: 'https://example.com/image.png' })].join('')
        await host.send(content)
        await host.send(content)
        expect(host.sent.map((message) => message.content)).toEqual([content])
    })

    it('同 ID 重投递不增加计数', async () => {
        const host = await setup({ threshold: 2 })
        await host.send('去重', { messageId: 'same' })
        await host.send('去重', { messageId: 'same' })
        expect(host.sent).toHaveLength(0)
        await host.send('去重', { messageId: 'new' })
        expect(host.sent).toHaveLength(1)
    })

    it('零概率完全不回复', async () => {
        const host = await setup({ threshold: 2, probability: 0 })
        for (let i = 0; i < 5; i++) await host.send('不回复')
        expect(host.sent).toHaveLength(0)
    })

    it('并发消息仅预留一次发送，发送失败不重试', async () => {
        const host = await setup({ threshold: 2 })
        await host.send('并发')
        await Promise.all(Array.from({ length: 8 }, () => host.send('并发')))
        expect(host.sent).toHaveLength(1)
        host.fail()
        for (let i = 0; i < 5; i++) await host.send('失败')
        expect(host.attempts()).toBe(2)
    })

    it('卸载移除监听、重载清空计数且不重复注册', async () => {
        const host = await setup({ threshold: 2 })
        await host.send('重载')
        await host.fiber.dispose()
        await host.send('重载')
        expect(host.sent).toHaveLength(0)
        await host.ctx.plugin(plugin, { threshold: 2, probability: 100 })
        await host.send('重载')
        expect(host.sent).toHaveLength(0)
        await host.send('重载')
        expect(host.sent).toHaveLength(1)
    })
})
