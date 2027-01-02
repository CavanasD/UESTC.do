import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  appendFileSync,
  createReadStream,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import pkg from '../package.json' with { type: 'json' }
import lock from '../package-lock.json' with { type: 'json' }
import { newer, stable } from '../src/updates/artifacts.mjs'
import { target } from './targets.mjs'

const version = pkg.version
const out = resolve('dist')
const osNames = { darwin: 'macOS', win32: 'Windows', linux: 'Linux' }
const suffix = { darwin: 'dmg', win32: 'zip', linux: 'tar.gz' }
const file = (os, arch) => 'UESTC.do-' + version + '-' + osNames[os] + '-' + arch + '.' + suffix[os]
const expected = Object.keys(osNames).flatMap((os) =>
  ['arm64', 'x64'].map((arch) => file(os, arch)),
)
const tag = 'v' + version
const [baseVersion, ...prerelease] = version.split('-')
assert(stable(baseVersion), '版本格式无效')
if (prerelease.length) assert.match(prerelease.join('-'), /^(?:alpha|beta|rc|dev)\.(?:0|[1-9]\d*)$/)
assert.equal(lock.version, version)
assert.equal(lock.packages[''].version, version)

async function checksum(path) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk)
  return hash.digest('hex')
}

function archive() {
  const { platform, arch, folder, executable, mac, windows } = target()
  const path = resolve('release', version, folder)
  assert(existsSync(join(path, executable)), '请先执行 npm run package')
  const name = file(platform, arch)
  const output = join(out, name)
  mkdirSync(out, { recursive: true })
  rmSync(output, { force: true })
  if (mac) {
    const stage = mkdtempSync(join(tmpdir(), 'uestc-dmg-'))
    try {
      const app = join(stage, 'UESTC.do.app')
      execFileSync('ditto', [join(path, 'UESTC.do.app'), app])
      execFileSync('codesign', ['--verify', '--strict', '--deep', app])
      symlinkSync('/Applications', join(stage, 'Applications'))
      execFileSync(
        'hdiutil',
        [
          'create',
          '-volname',
          'UESTC.do',
          '-srcfolder',
          stage,
          '-format',
          'UDZO',
          '-fs',
          'HFS+',
          output,
        ],
        { stdio: 'inherit' },
      )
      execFileSync('hdiutil', ['verify', output])
    } finally {
      rmSync(stage, { recursive: true, force: true })
    }
  } else {
    const flags = windows ? ['-a', '-cf'] : ['--mode=u-s,g-s', '-czf']
    execFileSync('tar', [...flags, output, '-C', resolve('release', version), folder])
    const entries = execFileSync('tar', ['-tf', output], {
      encoding: 'utf8',
    }).split(/\r?\n/)
    assert(entries.includes(folder + '/' + executable), '启动文件缺失')
    assert(entries.includes(folder + '/resources/app.asar'), '桌面资源缺失')
  }
  console.log(name)
}

async function checksums() {
  assert.deepEqual(readdirSync(out).sort(), [...expected].sort(), '发布包清单不完整')
  const lines = []
  for (const name of expected.sort()) {
    const path = join(out, name)
    assert(statSync(path).size > 1024 * 1024, '发布包大小异常')
    lines.push((await checksum(path)) + '  ' + name)
  }
  writeFileSync(join(out, 'SHA256SUMS'), lines.join('\n') + '\n')
}

switch (process.argv[2]) {
  case 'check':
    if (process.env.GITHUB_EVENT_NAME === 'push') {
      assert.equal(process.env.GITHUB_REF, 'refs/heads/main', '仅 main 可发布')
      assert(!version.includes('-dev.'), '开发版请使用手动构建')
      const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()
      assert.equal(git('rev-parse', 'HEAD'), process.env.GITHUB_SHA)
      assert.equal(git('rev-parse', 'origin/main'), process.env.GITHUB_SHA)
      assert.equal(git('tag', '--list', tag), '', '版本标签已存在')
      for (const published of git('tag', '--list', 'v*').split('\n')) {
        const previous = published.slice(1)
        if (stable(previous)) assert(newer(baseVersion, previous), '版本号应高于 ' + published)
      }
    }
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, 'tag=' + tag + '\n')
    console.log(tag)
    break
  case 'archive':
    archive()
    break
  case 'checksums':
    await checksums()
    break
  default:
    throw Error('请选择 check、archive 或 checksums')
}
