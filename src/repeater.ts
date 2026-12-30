import { loggerOf } from '@chatluna/utils'
import { createHash } from 'node:crypto'
import type { Context } from 'cordis'
import { identityOf, routeKeyOf } from '@chatluna/satori'
import type {} from 'koishi'
import type { RouteSettings } from './config'
import type { RepeaterSettings } from './settings'

interface Streak {
    fingerprint: string
    count: number
    decided: boolean
}

export class RepeatTracker {
    private readonly streaks = new Map<string, Streak>()
    private readonly seen = new Set<string>()

    constructor(private readonly random = Math.random) {}

    observe(key: string, content: string, settings: RouteSettings, messageId?: string): boolean {
        if (messageId) {
            const delivery = JSON.stringify([key, messageId])
            if (this.seen.has(delivery)) return false
            this.seen.add(delivery)
            if (this.seen.size > 4096) {
                const oldest = this.seen.values().next().value
                if (oldest !== undefined) this.seen.delete(oldest)
            }
        }

        if (!content.trim()) {
            this.streaks.delete(key)
            return false
        }

        // Keep fixed-size fingerprints rather than retaining image data or message bodies.
        const fingerprint = createHash('sha256').update(content).digest('hex')
        const previous = this.streaks.get(key)
        const streak = previous?.fingerprint === fingerprint
            ? previous
            : { fingerprint, count: 0, decided: false }
        this.streaks.delete(key)
        this.streaks.set(key, streak)
        if (this.streaks.size > 1024) {
            const oldest = this.streaks.keys().next().value
            if (oldest !== undefined) this.streaks.delete(oldest)
        }
        if (streak.decided) return false
        if (++streak.count < settings.threshold) return false

        // Reserve the single decision before any asynchronous send can yield.
        streak.decided = true
        return settings.probability === 100
            || (settings.probability > 0 && this.random() < settings.probability / 100)
    }

    clear() {
        this.streaks.clear()
        this.seen.clear()
    }
}

interface MessageNode<T> {
    type: string
    attrs: Record<string, unknown>
    children: T[]
}

/**
 * Adapters such as OneBot give each received image a fresh download URL (`src`/`url` with
 * per-message `fileid`/`rkey`), while `file` carries a content-derived name. Compare images by
 * that stable name so the same picture can form a streak; other elements stay untouched.
 */
function stableNode<T extends MessageNode<T>>(node: T): T {
    const children = node.children.map(stableNode)
    const file = node.attrs['file']
    const image = (node.type === 'img' || node.type === 'image')
        && typeof file === 'string' && file.trim() !== '' && file !== node.attrs['src']
    if (!image && children.every((child, index) => child === node.children[index])) return node
    const attrs = { ...node.attrs }
    if (image) {
        delete attrs['src']
        delete attrs['url']
    }
    // Keep the element's prototype so its serialization matches the original format.
    return Object.assign(Object.create(Object.getPrototypeOf(node)) as T, node, { attrs, children })
}

export function fingerprintContent<T extends MessageNode<T>>(elements: T[] | undefined, content = ''): string {
    return elements ? elements.map(stableNode).join('') : content
}

export function registerRepeater(ctx: Context, settings: RepeaterSettings) {
    const tracker = new RepeatTracker()
    ctx.effect(() => () => tracker.clear())
    ctx.on('attach', async (session) => {
        if (!session.userId || !session.channelId) return
        if (session.userId === session.selfId || session.event.user?.isBot) return
        if (ctx.bots.some((bot) => bot.platform === session.platform && bot.selfId === session.userId)) return
        if (!tracker.observe(
            routeKeyOf(identityOf(session)),
            fingerprintContent(session.elements, session.content ?? ''),
            settings.of(session),
            session.messageId
        )) return
        if (!session.elements?.length) return

        const sent = await session.send(session.elements)
        if (!sent?.length) loggerOf(ctx).warn('Failed to repeat message')
    })
}
