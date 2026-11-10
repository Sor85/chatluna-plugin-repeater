#!/usr/bin/env node
// 本地发布：同步到 v2 workspace、清理产物、验证和构建、yarn pack、从解压目录发布，最后推送版本 tag。
// 直接使用 node；源码目录不安装依赖。--dry-run 完整演练，但不发布、不登录、不 fetch 或推送 tag。
// 用法：node scripts/publish.mjs [--dry-run] [--otp=<验证码>]
// CHATLUNA_V2_ROOT 可覆盖相对源码目录的 ../../chatluna-v2-mirror，接受 Windows 路径分隔符。

import { spawnSync } from 'node:child_process'
import { existsSync, lstatSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const source = realpathSync(resolve(dirname(fileURLToPath(import.meta.url)), '..'))

function run(command, args, cwd = source, capture = false) {
    const result = spawnSync(command, args, { cwd, encoding: 'utf8', stdio: capture ? 'pipe' : 'inherit' })
    if (result.error) throw new Error(`无法启动 ${command}：${result.error.message}`)
    // 不在错误信息中展开参数，避免把 --otp 的值写进日志。
    if (result.status !== 0) throw new Error(`${command} 执行失败（${result.signal ?? result.status}）`)
    return result.stdout?.trim() ?? ''
}

const read = (command, args) => run(command, args, source, true)

function main() {
    const flags = process.argv.slice(2)
    if (flags.length === 1 && flags[0] === '--help') {
        console.log('用法：node scripts/publish.mjs [--dry-run] [--otp=<六位验证码>]')
        return
    }
    if (flags.some((flag) => flag !== '--dry-run' && !/^--otp=\d{6}$/.test(flag))
        || flags.filter((flag) => flag.startsWith('--otp=')).length > 1) {
        throw new Error('仅支持 --dry-run、--otp=<六位验证码>，或单独使用 --help')
    }
    const dryRun = flags.includes('--dry-run')
    const otp = flags.find((flag) => flag.startsWith('--otp='))
    const { name, version } = JSON.parse(readFileSync(join(source, 'package.json'), 'utf8'))
    const tag = `v${version}`
    const prerelease = version.match(/-(alpha|beta|rc|next)(?:[.-]|$)/)?.[1]
    if (version.includes('-') && !prerelease) throw new Error('预发布版本标识仅支持 alpha、beta、rc、next')

    if (realpathSync(read('git', ['rev-parse', '--show-toplevel'])) !== source) {
        throw new Error('发布脚本必须位于独立的插件源码 Git 仓库中')
    }
    const commit = read('git', ['rev-parse', '--verify', 'HEAD'])
    if (read('git', ['status', '--porcelain'])) throw new Error('工作区有未提交的改动，先提交或还原')
    const branch = read('git', ['branch', '--show-current'])
    if (!branch) throw new Error('当前处于 detached HEAD，先切换到已推送的分支')
    if (!dryRun) {
        read('git', ['fetch', 'origin', '--tags', '--quiet'])
        if (read('git', ['rev-parse', `refs/remotes/origin/${branch}`]) !== commit) {
            throw new Error('当前分支与 origin 不一致，先完成同步并推送')
        }
    }
    if (read('git', ['tag', '--list', tag])) throw new Error(`tag ${tag} 已存在，先更新 package.json 的 version`)
    if (!dryRun) {
        try {
            read('npm', ['whoami'])
        } catch {
            throw new Error('npm 未登录或 registry 不可用，先检查网络并运行 npm login')
        }
    }

    const v2Root = realpathSync(resolve(source, (process.env.CHATLUNA_V2_ROOT ?? '../../chatluna-v2-mirror').replaceAll('\\', '/')))
    const target = join(v2Root, 'external', 'repeater')
    console.log(`[publish] ${name}@${version}${dryRun ? '（演练，不发布）' : ''}`)
    // 复用同步脚本的宿主校验、目标归属和符号链接保护，再清理这个插件的产物。
    run(process.execPath, [join(source, 'scripts', 'sync.mjs'), v2Root])
    for (const entry of ['lib', 'dist', 'tsconfig.tsbuildinfo']) {
        const output = join(target, entry)
        if (!existsSync(output)) continue
        if (lstatSync(output).isSymbolicLink()) throw new Error(`构建产物不得为符号链接：${entry}`)
        rmSync(output, { recursive: true, force: true })
    }
    // build 分开执行 tsc 与 rolldown，不竞争宿主共享的 tsconfig.temp.json。
    run('yarn', ['typecheck'], target)
    run('yarn', ['build'], target)
    run('yarn', ['test'], target)

    const workdir = mkdtempSync(join(tmpdir(), 'repeater-publish-'))
    const tarball = join(workdir, 'package.tgz')
    // Yarn 将 workspace:* 改写为具体版本；发布解压目录才能让 npm 保存 README 元数据。
    run('yarn', ['pack', '--out', tarball], target)
    run('tar', ['-xzf', tarball, '-C', workdir])
    const packageDir = join(workdir, 'package')
    if (read('git', ['rev-parse', 'HEAD']) !== commit || read('git', ['status', '--porcelain'])) {
        throw new Error('构建期间源码发生变化，停止发布并重新验证')
    }
    const args = ['publish', packageDir, '--access', 'public']
    if (prerelease) args.push('--tag', prerelease)
    if (dryRun) args.push('--dry-run')
    if (otp) args.push(otp)
    run('npm', args)

    if (dryRun) {
        console.log(`[publish] 演练完成，未发布或创建 tag。包文件：${tarball}，解压目录：${packageDir}`)
        return
    }
    try {
        run('git', ['tag', tag, commit])
        run('git', ['push', 'origin', `refs/tags/${tag}`])
    } catch (error) {
        console.error(`[publish] npm 已发布 ${name}@${version}，请只补齐提交 ${commit} 的 ${tag} 标签及推送，不要重复发布`)
        throw error
    }
    console.log(`[publish] 已发布 ${name}@${version}，tag ${tag} 已推送。包文件：${tarball}`)
}

try {
    main()
} catch (error) {
    console.error(`[publish] ${error.message}`)
    process.exitCode = 1
}
