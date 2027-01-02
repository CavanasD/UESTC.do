import { setTimeout as delay } from 'node:timers/promises'
import { debuglog } from 'node:util'
import { readTables } from './eams.mjs'
import { gradeTerm } from './grades.mjs'
const debug = debuglog('uestc-grades')

function personalRows(data) {
  if (!Array.isArray(data?.tables) || data.gradePending) return null
  const { grades } = readTables(data.tables)
  if (!grades.length || grades.some((row) => row[0] && row[1] && !gradeTerm(row[3]))) return null
  const rows = grades.filter((row) => row[0] && row[1] && gradeTerm(row[3]))
  return rows.length ? rows : null
}

// The search view lives in the school shell. It can be reached either from
// the existing grade page during a sync or from a fresh visit to the home page.
export async function readGradeHistory(school, active, onGradePage = false) {
  if (!onGradePage) {
    const home = await school.send('home')
    if (!active()) return []
    if (home === 'expired' || home === 'verification') return home
    if (home !== 'ready') throw Error('教务暂时无法访问')
  }
  if (!active()) return []
  const direct = await school.send('transcript').catch(() => null)
  if (!active()) return []
  const rows = personalRows(direct)
  if (rows) return rows

  const scan = (view = 'tables') => active() && school.send('scan', { view })
  if (!onGradePage) {
    let opened = false
    for (let i = 0; i < 20 && active(); i++) {
      await delay(330)
      if (await scan('成绩')) {
        opened = true
        break
      }
      if (i === 0 || i === 3 || i === 11) await scan('menu')
      if (i === 7 || i === 15) await scan('gradeMenu')
    }
    if (!active()) return []
    if (!opened) throw Error('个人成绩页加载失败')
  }
  let switched = false,
    previous = ''
  for (let i = 0; i < 28 && active(); i++) {
    await delay(350)
    if (!switched) {
      switched = await scan('allGrades')
      continue
    }
    const rows = personalRows(await scan())
    if (!rows) continue
    const snapshot = JSON.stringify(rows)
    if (snapshot === previous) return rows
    previous = snapshot
  }
  if (!active()) return []
  throw Error(switched ? '历年成绩加载超时' : '历年成绩暂时无法读取')
}

// Only request semesters the personal report actually lists, or the term the
// student opened. Never re-label a server fallback as the requested semester.
export async function readSemesterGrades(school, key, active = () => true) {
  let page,
    opened = false
  for (let i = 0; i < 28 && active(); i++) {
    const result = await school.send('semesterGrades', { key }).catch(() => null)
    if (!result && !page?.pending) break
    if (result) page = result
    if (!page.pending || !active()) break
    if (page.pending === 'menu' && !opened) {
      // 平时成绩查询 is in 课程管理 alongside the timetable.
      opened = await school.send('scan', { view: 'menu' }).catch(() => false)
      if (!opened && i >= 3) break
    }
    await delay(250)
  }
  if (!active()) return []
  if (!Array.isArray(page?.tables)) {
    debug('semester view unavailable (%s)', page?.pending || 'unavailable')
    return []
  }
  const rows = readTables(page.tables).grades.filter((row) => gradeTerm(row[3]) === key)
  if (debug.enabled)
    debug(
      'tables=%d rows=%d points=%d usual=%d final=%d links=%d',
      page.tables.length,
      rows.length,
      rows.filter((row) => row[5]).length,
      ...['usual', 'final', 'lesson'].map((name) => rows.filter((row) => row[7]?.[name]).length),
    )
  return rows
}
