import { readdir, readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const root = new URL('../', import.meta.url)

describe('项目说明与发布边界', () => {
    it('根目录登记的子目录说明与实际文件完全一致', async () => {
        const guide = await readFile(new URL('AGENTS.md', root), 'utf8')
        const registered = [...guide.matchAll(/`([^`]+\/AGENTS\.md)`/g)].map((match) => match[1]).sort()
        const actual = []
        for (const dir of ['src', 'tests', 'scripts']) {
            const files = await readdir(new URL(`${dir}/`, root), { recursive: true })
            actual.push(...files.filter((file) => file === 'AGENTS.md' || file.endsWith('/AGENTS.md')).map((file) => `${dir}/${file}`))
        }
        expect(registered).toEqual(actual.sort())
        for (const path of registered) expect(await readFile(new URL(path, root), 'utf8')).toContain('根 `AGENTS.md`')
    })
    it('仅发布构建产物、说明、更新日志与许可证，不打包测试和凭据', async () => {
        const pkg = JSON.parse(await readFile(new URL('package.json', root), 'utf8'))
        expect(pkg.files).toEqual(['lib', 'README.md', 'CHANGELOG.md', 'LICENSE'])
        expect(pkg.license).toBe('MIT')
        expect(fileURLToPath(root)).toContain('repeater')
    })
})
