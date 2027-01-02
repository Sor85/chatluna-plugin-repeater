import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'

const fixtures: string[] = []
afterEach(() => {
    for (const directory of fixtures.splice(0)) rmSync(directory, { recursive: true, force: true })
})

interface Invocation {
    command: string
    args: string[]
    cwd: string
    obsolete: string[]
}

function setup(version = '0.0.1') {
    const root = mkdtempSync(join(tmpdir(), 'repeater-release-test-'))
    fixtures.push(root)
    const source = join(root, 'source')
    const host = join(root, 'host')
    const bin = join(root, 'bin')
    const log = join(root, 'commands.jsonl')
    const temporary = join(root, 'temporary')
    for (const directory of [source, host, bin, temporary, ...['src', 'scripts', 'tests'].map((name) => join(source, name))]) {
        mkdirSync(directory, { recursive: true })
    }
    writeFileSync(join(host, 'package.json'), JSON.stringify({ name: '@chatluna/root', workspaces: ['external/*'] }))
    for (const file of ['publish.mjs', 'sync.mjs']) {
        copyFileSync(fileURLToPath(new URL(`../scripts/${file}`, import.meta.url)), join(source, 'scripts', file))
    }
    const files = {
        'package.json': JSON.stringify({ name: 'chatluna-plugin-repeater', version, type: 'module', files: ['lib', 'README.md', 'CHANGELOG.md', 'LICENSE'] }),
        'README.md': '# 发布测试夹具\n',
        'CHANGELOG.md': '# 更新日志\n',
        'LICENSE': 'MIT\n',
        'AGENTS.md': '# 测试夹具\n',
        '.gitignore': '.local/\n',
        'src/index.ts': 'export const name = "fixture"\n',
        'tsconfig.json': '{}\n',
        'tsconfig.check.json': '{}\n',
        'vitest.config.ts': 'export default {}\n'
    }
    for (const [name, content] of Object.entries(files)) writeFileSync(join(source, name), content)
    writeFileSync(join(bin, 'package.json'), '{"type":"module"}\n')
    for (const command of ['yarn', 'npm']) {
        const executable = join(bin, command)
        copyFileSync(fileURLToPath(new URL('./fixtures/publish-cli.mjs', import.meta.url)), executable)
        chmodSync(executable, 0o755)
    }
    const env = {
        ...process.env,
        PATH: `${bin}${delimiter}${process.env['PATH']}`,
        TMPDIR: temporary,
        CHATLUNA_V2_ROOT: host.replaceAll('/', '\\'),
        PUBLISH_TEST_LOG: log,
        PUBLISH_TEST_FAIL: '',
        GIT_CONFIG_GLOBAL: '/dev/null',
        GIT_CONFIG_NOSYSTEM: '1',
        NPM_CONFIG_USERCONFIG: join(root, 'empty.npmrc'),
        NPM_CONFIG_REGISTRY: 'http://127.0.0.1:1'
    }
    const git = (...args: string[]) => execFileSync('git', args, { cwd: source, env, encoding: 'utf8', stdio: 'pipe' }).trim()
    git('init', '-b', 'main')
    git('config', 'user.name', '发布测试')
    git('config', 'user.email', 'release-test@example.invalid')
    git('config', 'commit.gpgsign', 'false')
    git('add', '.')
    git('commit', '-m', 'test：初始化发布夹具\n\nCo-Authored-By: Claude Code <noreply@anthropic.com>')
    const publish = (args: string[] = [], fail = '') => {
        const result = spawnSync(process.execPath, [join(source, 'scripts/publish.mjs'), ...args], {
            cwd: root, env: { ...env, PUBLISH_TEST_FAIL: fail }, encoding: 'utf8', timeout: 15000
        })
        return { ...result, output: `${result.stdout ?? ''}\n${result.stderr ?? ''}` }
    }
    const calls = (): Invocation[] => existsSync(log)
        ? readFileSync(log, 'utf8').trim().split('\n').map((line) => JSON.parse(line))
        : []
    const connectRemote = () => {
        const remote = join(root, 'remote.git')
        git('init', '--bare', '--initial-branch=main', remote)
        git('remote', 'add', 'origin', remote)
        git('push', '-u', 'origin', 'main')
        return remote
    }
    return { root, source, host, env, git, publish, calls, connectRemote }
}

describe('本地 npm 发布脚本', () => {
    it('帮助不执行发布，未知参数直接拒绝', () => {
        const fixture = setup()
        expect(fixture.publish(['--help']).status).toBe(0)
        expect(fixture.publish(['--dryrun']).status).toBe(1)
        expect(fixture.calls()).toEqual([])
    })

    it('拒绝未提交改动、已有 tag 和 detached HEAD', () => {
        const fixture = setup()
        const dirty = join(fixture.source, 'dirty.txt')
        writeFileSync(dirty, '未提交\n')
        expect(fixture.publish(['--dry-run']).output).toContain('未提交')
        rmSync(dirty)
        fixture.git('tag', 'v0.0.1')
        expect(fixture.publish(['--dry-run']).output).toContain('tag v0.0.1 已存在')
        fixture.git('tag', '-d', 'v0.0.1')
        fixture.git('checkout', '--detach')
        expect(fixture.publish(['--dry-run']).output).toContain('detached HEAD')
        expect(fixture.calls()).toEqual([])
    })

    it('演练跳过远程和登录，清理旧产物后完整构建并从目录试发布', () => {
        const fixture = setup()
        execFileSync(process.execPath, [join(fixture.source, 'scripts/sync.mjs'), fixture.host], { cwd: fixture.source, stdio: 'pipe' })
        const target = join(fixture.host, 'external/repeater')
        for (const directory of ['lib', 'dist']) {
            mkdirSync(join(target, directory))
            writeFileSync(join(target, directory, 'obsolete.js'), '旧产物')
        }
        writeFileSync(join(target, 'tsconfig.tsbuildinfo'), '{}')
        const result = fixture.publish(['--dry-run'])
        expect(result.output).toContain('演练完成')
        expect(result.status).toBe(0)
        const calls = fixture.calls()
        expect(calls.map((call) => [call.command, call.args[0]])).toEqual([
            ['yarn', 'typecheck'], ['yarn', 'build'], ['yarn', 'test'], ['yarn', 'pack'], ['npm', 'publish']
        ])
        expect(calls[0].obsolete).toEqual([])
        expect(calls[4].args).toEqual(['publish', expect.stringMatching(/\/package$/), '--access', 'public', '--dry-run'])
        expect(existsSync(join(target, 'lib/index.d.ts'))).toBe(true)
        expect(fixture.git('tag', '--list')).toBe('')
    })

    it('预发布版本使用对应 dist-tag，OTP 参数原样交给 npm', () => {
        const fixture = setup('0.0.1-beta.1')
        const result = fixture.publish(['--dry-run', '--otp=123456'])
        expect(result.status).toBe(0)
        const publish = fixture.calls().find((call) => call.command === 'npm')
        expect(publish?.args.slice(2)).toEqual(['--access', 'public', '--tag', 'beta', '--dry-run', '--otp=123456'])
        expect(result.output).not.toContain('123456')
    })

    it('正式流程要求当前提交已推送且 npm 已登录', () => {
        const fixture = setup()
        fixture.connectRemote()
        fixture.git('commit', '--allow-empty', '-m', 'test：模拟未推送提交\n\nCo-Authored-By: Claude Code <noreply@anthropic.com>')
        expect(fixture.publish().output).toContain('与 origin 不一致')
        fixture.git('push')
        expect(fixture.publish([], 'whoami').output).toContain('npm 未登录')
        expect(fixture.calls().every((call) => call.command === 'npm' && call.args[0] === 'whoami')).toBe(true)
    })

    it('构建或 npm 失败时不打 tag，错误信息不包含 OTP', () => {
        const fixture = setup()
        fixture.connectRemote()
        expect(fixture.publish([], 'build').status).toBe(1)
        expect(fixture.calls().some((call) => call.args[0] === 'publish')).toBe(false)
        const failure = fixture.publish(['--otp=123456'], 'publish')
        expect(failure.status).toBe(1)
        expect(failure.output).not.toContain('123456')
        expect(fixture.git('tag', '--list')).toBe('')
    })

    it('模拟 npm 成功后才为当前提交创建并推送 tag', () => {
        const fixture = setup()
        fixture.connectRemote()
        const result = fixture.publish()
        expect(result.status).toBe(0)
        expect(fixture.git('rev-parse', 'v0.0.1')).toBe(fixture.git('rev-parse', 'HEAD'))
        expect(fixture.git('ls-remote', '--tags', 'origin')).toContain('refs/tags/v0.0.1')
    })

    it('tag 推送失败时明确提示 npm 已发布，不进行第二次发布', () => {
        const fixture = setup()
        const remote = fixture.connectRemote()
        const hook = join(remote, 'hooks/pre-receive')
        writeFileSync(hook, '#!/bin/sh\nexit 1\n')
        chmodSync(hook, 0o755)
        const result = fixture.publish()
        expect(result.status).toBe(1)
        expect(result.output).toContain('npm 已发布')
        expect(result.output).toContain('不要重复发布')
        expect(fixture.calls().filter((call) => call.args[0] === 'publish')).toHaveLength(1)
        expect(fixture.git('tag', '--list')).toBe('v0.0.1')
        expect(fixture.git('ls-remote', '--tags', 'origin')).toBe('')
    })
})
