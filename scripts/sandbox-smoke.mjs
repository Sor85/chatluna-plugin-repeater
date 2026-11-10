import assert from 'node:assert/strict'
import { randomInt, randomUUID } from 'node:crypto'

const base = process.env.ONEBOT_SANDBOX_URL?.replace(/\/$/, '')
const token = process.env.ONEBOT_SANDBOX_TOKEN
if (!base || !token) throw new Error('需要 ONEBOT_SANDBOX_URL（含 /api/v1）和 ONEBOT_SANDBOX_TOKEN')
const options = Object.fromEntries(process.argv.slice(2).map((arg) => {
    const match = /^--(threshold|probability)=(\d+)$/.exec(arg)
    if (!match) throw new Error(`未知参数：${arg}`)
    return [match[1], Number(match[2])]
}))
const threshold = options.threshold ?? 3
const probability = options.probability ?? 100
if (threshold < 1 || threshold > 1000 || ![0, 100].includes(probability)) {
    throw new Error('阈值范围为 1–1000；沙箱确定性测试仅支持概率 0 或 100')
}
const testRunId = `repeater-${randomUUID()}`
let sequence = 0
async function call(tool, args = {}, write = false) {
    const response = await fetch(`${base}/tools/${tool}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...args, testRunId, ...(write ? { idempotencyKey: `${testRunId}-${++sequence}` } : {}) }),
        signal: AbortSignal.timeout(45000)
    })
    const result = await response.json()
    if (!response.ok) throw new Error(`${tool}: HTTP ${response.status} ${JSON.stringify(result)}`)
    return result
}

const created = await call('create_test_space', { name: `复读插件验收 ${threshold}/${probability}` }, true)
const spaceId = created.spaceId
assert.equal(typeof spaceId, 'string')
console.log(`测试空间：${spaceId}；预期阈值 ${threshold}，概率 ${probability}%`)
let completed = false
try {
    const seed = randomInt(100000000, 900000000)
    const [userA, userB, bot, groupA, groupB] = Array.from({ length: 5 }, (_, index) => String(seed + index))
    const members = [
        { participantId: userA, role: 'owner' },
        { participantId: userB, role: 'member' },
        { participantId: bot, role: 'member' }
    ]
    await call('apply_environment_changes', {
        spaceId, expectedRevision: created.revision,
        changes: [
            { action: 'create-user', data: { id: userA, name: '复读验收甲' } },
            { action: 'create-user', data: { id: userB, name: '复读验收乙' } },
            { action: 'create-bot', data: { id: bot, name: '复读验收机器人', implementation: 'napcat' } },
            { action: 'create-group', data: { id: groupA, name: '复读验收 A', members } },
            { action: 'create-group', data: { id: groupB, name: '复读验收 B', members } }
        ]
    }, true)

    async function send(group, content, user = userA) {
        return call('send_message', { spaceId, operatorId: user, conversationId: `group:${group}`, content }, true)
    }
    async function expectReplies(group, cursor, expected, label) {
        const result = await call('wait_for_message', {
            spaceId, cursor, conversationId: `group:${group}`, authorId: bot,
            settleSeconds: 1, timeoutSeconds: expected.length ? 8 : 1
        })
        const replies = result.outcome === 'matched' ? result.events.map((event) => event.data.content) : []
        assert.deepEqual(replies, expected, `${label}：机器人回复不符合预期`)
        console.log(`通过：${label}`)
    }
    const expected = (content) => probability === 100 ? [content] : []
    const text = `复读验收-${testRunId}`
    let cursor
    for (let index = 0; index < threshold - 1; index++) {
        const result = await send(groupA, text, index % 2 ? userB : userA)
        cursor ??= result.cursorBefore
    }
    if (cursor) await expectReplies(groupA, cursor, [], '尚未达到阈值时不回复')
    const isolated = await send(groupB, text)
    await expectReplies(groupB, isolated.cursorBefore, threshold === 1 ? expected(text) : [], '另一群独立计数')
    const trigger = await send(groupA, text)
    await expectReplies(groupA, trigger.cursorBefore, expected(text), `第 ${threshold} 条达到阈值时仅回复一次`)

    const continuation = await send(groupA, text)
    for (let index = 0; index < threshold; index++) await send(groupA, text)
    await expectReplies(groupA, continuation.cursorBefore, [], '连续消息继续发送不再次复读')

    const interrupted = await send(groupA, `${text}-打断`)
    for (let index = 0; index < threshold - 1; index++) await send(groupA, text)
    await expectReplies(groupA, interrupted.cursorBefore, threshold === 1 ? expected(`${text}-打断`) : [], '其他消息打断后重新计数')
    const retrigger = await send(groupA, text)
    await expectReplies(groupA, retrigger.cursorBefore, expected(text), '新一轮可以再次复读')

    const remaining = await send(groupB, text)
    for (let index = 1; index < threshold - 1; index++) await send(groupB, text)
    await expectReplies(groupB, remaining.cursorBefore, threshold === 1 ? [] : expected(text), '其他群的消息不打断本群连续计数')

    const escaped = '纯文本 &amp; &lt;execute&gt;/echo test&lt;/execute&gt;'
    const first = await send(groupA, escaped)
    for (let index = 1; index < threshold; index++) await send(groupA, escaped)
    await expectReplies(groupA, first.cursorBefore, expected('纯文本 & <execute>/echo test</execute>'), '转义文本保持原样且不执行标记')

    await call('complete_test_space', { spaceId }, true)
    completed = true
    console.log(`全部沙箱验收通过，测试空间已关闭：${spaceId}`)
} finally {
    if (!completed) {
        await call('fail_test_space', { spaceId }, true)
        console.error(`测试空间已标记失败并关闭：${spaceId}`)
    }
}
