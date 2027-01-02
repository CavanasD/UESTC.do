import { execFileSync } from 'node:child_process'
import pkg from '../package.json' with { type: 'json' }
import pin from '../lithium.lock.json' with { type: 'json' }
import { desktopRepo } from '../src/updates/desktop.mjs'
import { newer, stable } from '../src/updates/artifacts.mjs'

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()
const base = 'https://github.com/' + desktopRepo
const version = pkg.version.split('-')[0]
const previous = git('tag', '--merged', 'HEAD', '--sort=-version:refname', '--list', 'v*')
  .split('\n')
  .find((tag) => stable(tag.slice(1)) && newer(version, tag.slice(1)))
const head = git('rev-parse', 'HEAD')
const range = previous ? previous + '..HEAD' : 'HEAD'
const log = git('log', '--no-merges', '--format=%H %s', range)
const summary = process.argv.includes('--summary')
const groups = {
  breaking: '重要变更',
  feat: '新增',
  fix: '修复',
  perf: '优化',
  other: '工程与文档',
}
const items = new Map(Object.keys(groups).map((key) => [key, []]))
const seen = new Set()
for (const line of log.split('\n')) {
  const match = line.match(/^([a-f0-9]{40}) ([a-z]+)(?:\(([^)]+)\))?(!)?:\s*(.+)$/)
  if (!match) continue
  const [, hash, kind, scope, breaking, subject] = match
  if (!breaking && ['chore', 'test', 'ci'].includes(kind)) continue
  const group = breaking
    ? 'breaking'
    : ['feat', 'fix'].includes(kind)
      ? kind
      : ['perf', 'style'].includes(kind)
        ? 'perf'
        : 'other'
  // A release may span dozens of changes in a single area. Keep the draft
  // concise while preserving the complete list in the attached changelog.
  const key = group + ':' + (summary && scope ? scope : subject)
  if (seen.has(key)) continue
  seen.add(key)
  const text = subject.replace(/[\\*_<>\[\]\x60~|#@]/g, '\\$&')
  const link = ' [\x60' + hash.slice(0, 7) + '\x60](' + base + '/commit/' + hash + ')'
  items.get(group).push('- ' + text + (summary ? '' : link))
}

const out = summary ? [] : ['# UESTC.do ' + pkg.version]
for (const [key, title] of Object.entries(groups)) {
  if (summary && key === 'other') continue
  const entries = items.get(key)
  if (!entries.length) continue
  out.push(
    '## ' + title,
    (summary && key !== 'breaking' ? entries.slice(0, 5) : entries).join('\n'),
  )
}
const changes = previous ? '/compare/' + previous + '...' + head : '/commits/' + head
out.push(
  '[完整提交记录](' +
    base +
    changes +
    ') · [Lithium ' +
    pin.version +
    '](https://github.com/DevUESTCdo/lithium_release/releases/tag/v' +
    pin.version +
    ')',
)
console.log(out.join('\n\n'))
