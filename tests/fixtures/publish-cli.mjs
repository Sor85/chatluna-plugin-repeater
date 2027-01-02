#!/usr/bin/env node
// 发布流程测试专用的 Yarn/npm 替身，不访问 registry 或执行真实发布。
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { appendFileSync, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'

const command = basename(process.argv[1])
const args = process.argv.slice(2)
const cwd = process.cwd()
appendFileSync(process.env.PUBLISH_TEST_LOG, JSON.stringify({
    command, args, cwd,
    obsolete: ['lib/obsolete.js', 'dist/obsolete.js', 'tsconfig.tsbuildinfo'].filter((file) => existsSync(join(cwd, file)))
}) + '\n')
if (process.env.PUBLISH_TEST_FAIL === args[0]) process.exit(42)

if (command === 'npm') {
    if (args[0] === 'whoami') console.log('release-test')
    else {
        assert.equal(args[0], 'publish')
        assert.ok(statSync(args[1]).isDirectory())
        assert.ok(readFileSync(join(args[1], 'README.md'), 'utf8').length)
        console.log('模拟 npm publish，不连接 registry')
    }
} else {
    assert.equal(command, 'yarn')
    if (args[0] === 'build') {
        mkdirSync('lib', { recursive: true })
        writeFileSync('lib/index.js', 'export const name = "fixture"\n')
        writeFileSync('lib/index.d.ts', 'export declare const name: string\n')
        writeFileSync('tsconfig.tsbuildinfo', '{}')
    } else if (args[0] === 'pack') {
        const stage = mkdtempSync(join(dirname(args[2]), 'contents-'))
        const packageDir = join(stage, 'package')
        mkdirSync(packageDir)
        for (const file of ['package.json', 'README.md', 'CHANGELOG.md', 'LICENSE']) copyFileSync(file, join(packageDir, file))
        cpSync('lib', join(packageDir, 'lib'), { recursive: true })
        execFileSync('tar', ['-czf', args[2], '-C', stage, 'package'])
    } else assert.ok(['typecheck', 'test'].includes(args[0]))
}
