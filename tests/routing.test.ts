import { afterEach, describe, expect, it } from 'vitest'
import type { Context } from 'cordis'
import Routing from '@chatluna/routing'
import { disposeHosts, setup } from './helpers/host'

afterEach(disposeHosts)

function rule(id: string, guild: string | undefined, values: Record<string, unknown>) {
    return {
        id, enabled: true, revision: 1, createdAt: 0, updatedAt: 0,
        filter: guild === undefined ? { kind: 'true' } : { kind: 'scope', field: 'guild', values: [guild] },
        values: { repeater: values }
    }
}

const withRules = (rules: unknown[]) => async (ctx: Context) => {
    await ctx.plugin(Routing, { rules })
}

describe('对话设置按会话覆盖', () => {
    it('注册到插件标签页，插件配置作为未设置时的默认值，卸载后移除', async () => {
        const host = await setup({ enableConversationSettings: true, threshold: 5, probability: 40 }, withRules([]))
        const decl = host.ctx.chatluna.routing.namespace('repeater')
        expect(decl).toMatchObject({ tab: 'rules.plugins', applies: 'live' })
        expect(decl?.schema.meta.label).toBe('复读')
        expect(decl?.schema.parse({})).toEqual({ threshold: 5, probability: 40 })
        for (const group of decl?.schema.list ?? []) {
            const fields = Object.values(group.dict ?? group.inner?.dict ?? {})
            expect(fields).toHaveLength(2)
            for (const field of fields) {
                expect(field.meta.label).toBeTruthy()
                expect(field.meta.description).toBeTruthy()
            }
        }
        await host.fiber.dispose()
        expect(host.ctx.chatluna.routing.namespace('repeater')).toBeUndefined()
    })

    it('按会话设置关闭时不注册命名空间，所有会话使用插件设置', async () => {
        const host = await setup({ threshold: 2 }, withRules([rule('single', '2000', { threshold: 1 })]))
        expect(host.ctx.chatluna.routing.namespace('repeater')).toBeUndefined()
        await host.send('关闭')
        expect(host.sent).toHaveLength(0)
        await host.send('关闭')
        expect(host.sent).toHaveLength(1)
    })

    it('群规则覆盖全局规则，未匹配的群沿用全局值', async () => {
        const host = await setup({ enableConversationSettings: true, threshold: 4 }, withRules([
            rule('global', undefined, { threshold: 2 }),
            rule('single', '2000', { threshold: 1 }),
            rule('mute', '3000', { probability: 0 })
        ]))
        await host.send('规则', { channelId: '2000' })
        expect(host.sent.map((message) => message.channelId)).toEqual(['2000'])
        for (let i = 0; i < 2; i++) await host.send('规则', { channelId: '4000' })
        expect(host.sent.map((message) => message.channelId)).toEqual(['2000', '4000'])
        for (let i = 0; i < 4; i++) await host.send('规则', { channelId: '3000' })
        expect(host.sent).toHaveLength(2)
    })

    it('规则未设置的字段与未匹配的会话使用插件配置', async () => {
        const host = await setup({ enableConversationSettings: true, threshold: 2, probability: 0 }, withRules([
            rule('always', '2000', { probability: 100 })
        ]))
        for (let i = 0; i < 2; i++) await host.send('默认', { channelId: '2000' })
        expect(host.sent.map((message) => message.channelId)).toEqual(['2000'])
        for (let i = 0; i < 4; i++) await host.send('默认', { channelId: '3000' })
        expect(host.sent).toHaveLength(1)
    })

    it('规则修改即时生效，不在注册时缓存', async () => {
        const host = await setup({ enableConversationSettings: true, threshold: 3 }, withRules([rule('group', '2000', {})]))
        await host.send('第一轮')
        expect(host.sent).toHaveLength(0)
        await host.ctx.chatluna.routing.patch('group', 'repeater', { threshold: 1 })
        await host.send('第二轮')
        expect(host.sent.map((message) => message.content)).toEqual(['第二轮'])
    })

    it('缺少路由服务时只用插件配置', async () => {
        const host = await setup({ enableConversationSettings: true, threshold: 2 })
        await host.send('无路由')
        expect(host.sent).toHaveLength(0)
        await host.send('无路由')
        expect(host.sent).toHaveLength(1)
    })
})
