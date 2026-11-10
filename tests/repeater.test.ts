import { describe, expect, it, vi } from 'vitest'
import { schemaDocument } from '@chatluna/schema'
import { Config } from '../src/config'
import { RepeatTracker } from '../src/repeater'

const defaults = { threshold: 3, probability: 100 }

describe('连续消息计数', () => {
    it('默认第 3 条复读，后续相同消息不再复读', () => {
        const tracker = new RepeatTracker(defaults)
        expect(Array.from({ length: 8 }, () => tracker.observe('group', '你好')))
            .toEqual([false, false, true, false, false, false, false, false])
    })

    it.each([1, 2, 3, 1000])('达到阈值 %i 时触发，不提前也不延后一条', (threshold) => {
        const tracker = new RepeatTracker({ ...defaults, threshold })
        for (let count = 1; count < threshold; count++) {
            expect(tracker.observe('group', 'a')).toBe(false)
        }
        expect(tracker.observe('group', 'a')).toBe(true)
        expect(tracker.observe('group', 'a')).toBe(false)
    })

    it('不同内容、空白内容打断连续计数，正文不做 trim', () => {
        const tracker = new RepeatTracker({ ...defaults, threshold: 2 })
        for (const content of ['a', 'a ', 'a', ' ', 'a']) {
            expect(tracker.observe('group', content)).toBe(false)
        }
        expect(tracker.observe('group', 'a')).toBe(true)
        expect(tracker.observe('group', 'b')).toBe(false)
        expect(tracker.observe('group', 'a')).toBe(false)
        expect(tracker.observe('group', 'a')).toBe(true)
    })

    it('不同会话独立计数', () => {
        const tracker = new RepeatTracker({ ...defaults, threshold: 2 })
        expect(tracker.observe('group-a', 'a')).toBe(false)
        expect(tracker.observe('group-b', 'a')).toBe(false)
        expect(tracker.observe('group-a', 'a')).toBe(true)
        expect(tracker.observe('group-b', 'a')).toBe(true)
    })

    it.each([0, 100])('概率 %i 不调用随机函数', (probability) => {
        const random = vi.fn(() => 0)
        const tracker = new RepeatTracker({ threshold: 2, probability }, random)
        tracker.observe('group', 'a')
        expect(tracker.observe('group', 'a')).toBe(probability === 100)
        expect(random).not.toHaveBeenCalled()
    })

    it.each([[0.2499, true], [0.25, false], [0.9, false]])('概率边界随机值 %s => %s', (value, expected) => {
        const random = vi.fn(() => value)
        const tracker = new RepeatTracker({ threshold: 2, probability: 25 }, random)
        tracker.observe('group', 'a')
        expect(tracker.observe('group', 'a')).toBe(expected)
        for (let i = 0; i < 10; i++) expect(tracker.observe('group', 'a')).toBe(false)
        expect(random).toHaveBeenCalledTimes(1)
        tracker.observe('group', 'b')
        tracker.observe('group', 'b')
        expect(random).toHaveBeenCalledTimes(2)
    })

    it('重复投递不计数，也不打断另一轮；同 ID 在不同会话独立', () => {
        const tracker = new RepeatTracker({ ...defaults, threshold: 2 })
        expect(tracker.observe('a', 'hello', '1')).toBe(false)
        expect(tracker.observe('a', 'hello', '1')).toBe(false)
        expect(tracker.observe('a', 'world', '2')).toBe(false)
        expect(tracker.observe('a', 'hello', '1')).toBe(false)
        expect(tracker.observe('a', 'world', '3')).toBe(true)
        expect(tracker.observe('b', 'hello', '1')).toBe(false)
        expect(tracker.observe('b', 'hello', '2')).toBe(true)
    })

    it('清空时同时释放计数与投递缓存', () => {
        const tracker = new RepeatTracker({ ...defaults, threshold: 2 })
        tracker.observe('group', 'a', '1')
        tracker.clear()
        expect(tracker.observe('group', 'a', '1')).toBe(false)
        expect(tracker.observe('group', 'a', '2')).toBe(true)
    })

    it('只保留最近活跃的 1024 个会话', () => {
        const tracker = new RepeatTracker({ ...defaults, threshold: 2 })
        for (let i = 0; i < 1024; i++) tracker.observe(String(i), 'a')
        expect(tracker.observe('0', 'a')).toBe(true)
        tracker.observe('new', 'a')
        expect(tracker.observe('1', 'a')).toBe(false)
        expect(tracker.observe('0', 'a')).toBe(false)
    })

    it('投递缓存超出 4096 后淘汰最旧 ID', () => {
        const tracker = new RepeatTracker({ ...defaults, threshold: 2 })
        for (let i = 0; i < 4097; i++) tracker.observe('group', String(i), String(i))
        expect(tracker.observe('group', 'again', '0')).toBe(false)
        expect(tracker.observe('group', 'again', 'fresh')).toBe(true)
    })
})

describe('配置 Schema', () => {
    it('序列化后的根节点可以进入宿主原生配置表单', () => {
        const document = schemaDocument(Config)
        const root = document.refs[document.uid]
        expect(['object', 'intersect', 'union']).toContain(root.type)
        const fields = Object.values(document.refs).find((node) => node.type === 'object')?.dict
        expect(Object.keys(fields ?? {})).toEqual(['threshold', 'probability'])
        expect(fields).toBeDefined()
        if (!fields) return
        expect(document.refs[fields['threshold']]).toMatchObject({
            type: 'number', meta: {
                min: 1, max: 1000, default: 3, label: '连续消息阈值',
                description: '连续相同消息达到此次数时判定复读'
            }
        })
        expect(document.refs[fields['probability']]).toMatchObject({
            type: 'number', meta: { min: 0, max: 100, role: 'slider', default: 100, label: '复读概率（%）' }
        })
    })

    it('空配置使用默认阈值和概率', () => {
        const result = Config.safeParse({})
        expect(result.success && result.data).toEqual(defaults)
    })
    it.each([
        { threshold: 0 }, { threshold: -1 }, { threshold: 1.5 }, { threshold: 1001 },
        { probability: -1 }, { probability: 101 }, { probability: Number.NaN },
        { threshold: Number.NaN }, { threshold: Infinity }, { probability: Infinity }
    ])('拒绝非法配置 %j', (config) => {
        expect(Config.safeParse(config).success).toBe(false)
    })
    it('支持小数概率', () => {
        expect(Config.safeParse({ probability: 12.5 }).success).toBe(true)
    })
})
