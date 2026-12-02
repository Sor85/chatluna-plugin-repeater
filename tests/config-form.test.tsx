// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { SchemaForm } from '@chatluna/ui-schema-form/client'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import { Config } from '../src/config'

vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
vi.stubGlobal('ResizeObserver', class {
    observe() {}
    unobserve() {}
    disconnect() {}
})
afterAll(() => vi.unstubAllGlobals())

let root: Root | undefined
let container: HTMLDivElement

afterEach(async () => {
    await act(async () => root?.unmount())
    root = undefined
    container?.remove()
})

/** The plugin settings page as the host renders it: the whole `Config` in one SchemaForm. */
async function mount(value: Record<string, unknown>) {
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    await act(async () => root?.render(<SchemaForm schema={Config} value={value} initial={value} onChange={() => {}} />))
    return container.textContent ?? ''
}

// The 按会话设置 description names both fields, so check the group title and the field descriptions.
const conversation = ['复读设置', '连续相同消息达到此次数时判定复读', '每轮连续消息仅判定一次']

describe('插件设置表单', () => {
    it('按会话设置关闭时显示复读设置，分组只有一个标题', async () => {
        const text = await mount({})
        for (const title of ['基础设置', '按会话设置', ...conversation]) expect(text).toContain(title)
        expect(text.split('复读设置')).toHaveLength(2)
    })

    it('按会话设置开启时不再显示复读设置与字段', async () => {
        const text = await mount({ enableConversationSettings: true })
        for (const title of ['基础设置', '按会话设置']) expect(text).toContain(title)
        for (const title of conversation) expect(text).not.toContain(title)
    })
})
