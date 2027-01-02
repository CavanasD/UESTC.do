import { setTimeout as delay } from 'node:timers/promises'
import { readTables } from './eams.mjs'
import { gradeTerm } from './grades.mjs'

// Follow the student's own grade toolbar. The initial table is for the
// current term and may remain visible while the history view loads.
export async function readGradeHistory(school, active) {
  const scan = async (view = 'tables') => (active() ? school.send('scan', { view }) : false)
  const home = await school.send('home')
  if (!active()) return []
  if (home === 'expired') return 'expired'
  if (home !== 'ready') throw Error('教务暂时无法访问')
  let opened = false,
    menu = false
  for (let i = 0; i < 14 && active(); i++) {
    await delay(320)
    if (await scan('成绩')) {
      opened = true
      break
    }
    if (!menu) menu = (await scan('gradeMenu')) || (i >= 3 && (await scan('menu')))
  }
  if (!active()) return []
  if (!opened) throw Error('未找到个人成绩入口')
  return readHistoryTable(school, active)
}

// During the normal refresh the grade page is already open. Reuse it
// without navigating back through the other academic modules.
export async function readHistoryTable(school, active, switched = false) {
  let previous = ''
  for (let i = 0; i < 28 && active(); i++) {
    await delay(350)
    if (!switched) {
      switched = active() && (await school.send('scan', { view: 'allGrades' }))
      continue
    }
    const data = active() && (await school.send('scan', { view: 'tables' }))
    if (!data || data.gradePending) continue
    const report = readTables(data.tables)
    if (!report.modules.includes('成绩')) continue
    const rows = report.grades.filter((entry) => gradeTerm(entry[3]))
    if (!rows.length && report.grades.length) continue
    const snapshot = JSON.stringify(rows)
    if (snapshot === previous) return rows
    previous = snapshot
  }
  if (!active()) return []
  throw Error(switched ? '历年成绩尚未加载完成，请重试' : '教务未显示所有学期成绩入口')
}
