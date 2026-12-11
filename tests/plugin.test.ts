import { afterEach, describe, expect, it } from 'vitest'
import { h } from '@satorijs/core'
import * as plugin from '../src'
import { disposeHosts, type MessageOptions, setup } from './helpers/host'

afterEach(disposeHosts)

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

    it('同一图片每次下载地址不同仍连续计数，复读时发送最新原元素', async () => {
        const host = await setup({ threshold: 3 })
        const image = (rkey: string, file = 'A1B2C3.jpg') => [
            h.text('看'),
            h('img', { src: `https://multimedia.nt.qq.com.cn/download?fileid=${rkey}&rkey=${rkey}`, file, subType: '1' })
        ].join('')
        await host.send(image('r1'))
        await host.send(image('r2'))
        expect(host.sent).toHaveLength(0)
        await host.send(image('r3'))
        expect(host.sent.map((message) => message.content)).toEqual([image('r3')])
        await host.send(image('r4'))
        expect(host.sent).toHaveLength(1)
    })

    it('图片文件不同或缺少稳定文件名时不视为相同消息', async () => {
        const host = await setup({ threshold: 2 })
        await host.send(h('img', { src: 'https://example.com/a?rkey=1', file: 'A.jpg' }).toString())
        await host.send(h('img', { src: 'https://example.com/a?rkey=2', file: 'B.jpg' }).toString())
        await host.send(h('img', { src: 'https://example.com/a?rkey=3' }).toString())
        await host.send(h('img', { src: 'https://example.com/a?rkey=4' }).toString())
        expect(host.sent).toHaveLength(0)
        await host.send(h('img', { src: 'https://example.com/a?rkey=4' }).toString())
        expect(host.sent).toHaveLength(1)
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
        await host.ctx.plugin(plugin, { enableConversationSettings: false, threshold: 2, probability: 100 })
        await host.send('重载')
        expect(host.sent).toHaveLength(0)
        await host.send('重载')
        expect(host.sent).toHaveLength(1)
    })
})
