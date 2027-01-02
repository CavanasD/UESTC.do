import { GradeBook, gradeTerm } from './grades.mjs'
import { readGradeHistory, readSemesterGrades } from './grade-query.mjs'
import { timetableTerm } from './term-reader.mjs'
import { validTerm } from './terms.mjs'
import {
  cacheClasses,
  classRows,
  currentTerm,
  firstMonday,
  rememberTerms,
  readClasses,
} from './course-cache.mjs'
import { activityRows } from './timetable.mjs'
import { readTables, applyAcademic, applyElections, semesterStart } from './eams.mjs'
import { examTypes } from './exams.mjs'
import { gradeChanges } from './sources.mjs'
import { setTimeout as delay } from 'node:timers/promises'
const modules = {
  课表: ['我的课表', '学生课表', '我的课程表', '个人课表', '学生个人课表', '课表查询'],
  选课: [
    '选课',
    '选课时间安排',
    '选课安排',
    '选课时间表',
    '我的选课日志',
    '我的选课',
    '选课结果',
    '选课信息查询',
    '已选课程',
  ],
  考试: ['我的考试', '考试安排', '个人考试安排', '考试查询', '学生考试安排', '考试信息查询'],
  成绩: ['我的成绩', '成绩查询', '学期成绩', '学生成绩查询', '课程成绩查询', '历年成绩'],
}
const manage = ['课程管理', '我的课程', '学生服务', '考试管理', '成绩管理']
export const queries = {
  ...modules,
  menu: manage,
  gradeMenu: ['成绩管理'],
  allGrades: { history: true },
  tables: null,
  selectTerm: { term: '__UESTC_TERM__' },
  ...Object.fromEntries(examTypes.map((exam) => [exam, { exam }])),
}
// Runs in an isolated world on the school's own teaching pages only.
function collect(labels, document, activityRows, getTerm) {
  const location = document.location
  if (
    location.origin !== 'https://eams.uestc.edu.cn' ||
    !/^\/eams(?:\/|$)/.test(location.pathname) ||
    document.querySelector('input[type=password]')
  )
    return null
  if (labels?.term) return getTerm(document, labels.term)
  const clean = (s) => (s || '').replace(/\s+/g, '').trim()
  if (labels?.history) {
    const root =
      document.querySelector('#allSemesterScoreForm') ||
      (document.querySelector('#semesterGrade,form#allSemesterForm') && document.body)
    if (!root) return false
    const button = Array.from(root.querySelectorAll('a,button,td,span,div,[role=button]'))
      .reverse()
      .find(
        (el) =>
          el.getClientRects().length &&
          [clean(el.innerText), clean(el.title)].some((t) => /^(所有|全部)学期成绩$/.test(t)) &&
          !el.closest('form,[download]'),
      )
    if (!button) return false
    const link = button.closest('a')?.getAttribute('href')
    if (link && !/^(?:#|javascript:)/i.test(link)) {
      const url = new URL(link, document.baseURI)
      if (url.origin !== location.origin || !url.pathname.startsWith('/eams/teach/grade/'))
        return false
    }
    const old = document.querySelector('#semesterGrade table')
    // The first search populates the same target as the history action.
    // Wait for it so a late response can't masquerade as the transcript.
    if (
      !old &&
      document.querySelector('#semesterForm') &&
      !clean(document.querySelector('#semesterGrade')?.innerText)
    )
      return false
    document.__uestcGradeTable = old?.rows[1] || old
    button.click()
    return true
  }
  const select = document.querySelector('select[name="examType.id"]')
  const options = select ? Array.from(select.options).filter((o) => !o.disabled) : []
  if (labels?.exam) {
    const option = options.find((o) => clean(o.textContent) === labels.exam)
    if (!option || !select.getClientRects().length) return false
    if (!option.selected) {
      // The query changes immediately but EAMS swaps the old table asynchronously.
      document.__uestcPreviousExamRow = document.querySelector('#examTableFrame table tr')
      select.selectedIndex = option.index
      select.dispatchEvent(new document.defaultView.Event('change', { bubbles: true }))
    }
    return true
  }
  if (labels) {
    if (labels.includes('我的成绩')) {
      const entry = Array.from(document.querySelectorAll('a.childMenu[href]')).find(
        (a) =>
          a.origin === location.origin &&
          a.pathname === '/eams/teach/grade/course/person.action' &&
          a.getClientRects().length &&
          !a.closest('form,[download]'),
      )
      if (entry) {
        entry.click()
        return true
      }
    }
    const candidates = Array.from(
      document.querySelectorAll(
        'a, [role=menuitem], [role=tab], [onclick], .menu-item, button[type=button]',
      ),
    )
    function card(e, label) {
      if (!['点击进入', '进入', '查看'].includes(clean(e.innerText))) return false
      let box = e.parentElement
      for (let i = 0; i < 4 && box; i++, box = box.parentElement) {
        const links = box.querySelectorAll('a,button,[role=menuitem]')
        if (links.length > 1) break
        if (
          Array.from(
            box.querySelectorAll('h1,h2,h3,h4,h5,h6,th,strong,b,.title,.panel-heading,div,span'),
          ).some((n) => clean(n.innerText) === label)
        )
          return true
      }
      return false
    }
    for (const label of labels) {
      const target = candidates.find(
        (e) =>
          ([
            clean(e.innerText),
            clean(e.getAttribute('title')),
            clean(e.getAttribute('mytitle')),
          ].includes(label) ||
            card(e, label)) &&
          (label !== '选课' ||
            (e.matches('a.childMenu') &&
              new URL(e.href, document.baseURI).pathname === '/eams/stdElectCourse.action')) &&
          e.getClientRects().length > 0 &&
          !e.hasAttribute('download') &&
          !e.closest('form') &&
          !/删除|退课|提交|保存|报名|选中|注销|dropCourse|addCourse|logout|delete|save|submit|withdraw/i.test(
            (e.getAttribute('href') || '') + (e.getAttribute('onclick') || ''),
          ),
      )
      if (!target) continue
      const href = target.getAttribute('href')
      if (href && !/^(?:javascript:|#)/i.test(href)) {
        const url = new URL(href, document.baseURI)
        if (url.origin !== location.origin || !url.pathname.startsWith('/eams/')) continue
      }
      target.click()
      return true
    }
    return false
  }
  const tables = []
  const closed = /未到选课|选课尚未开始|当前没有开放的选课|不在选课时间|选课已结束/.test(
    clean(document.body?.innerText),
  )
  const grid = activityRows(
    Array.from(document.scripts)
      .filter((s) => !s.src && s.textContent.includes('new TaskActivity'))
      .slice(0, 6)
      .map((s) => s.textContent.slice(0, 500000)),
  )
  if (grid.length > 1) tables.push(grid)
  for (const el of Array.from(document.querySelectorAll('table')).slice(0, 80)) {
    if (!el.getClientRects().length) continue
    const source = Array.from(el.rows).slice(0, 520)
    const rows = source.map((r) =>
      Array.from(r.cells)
        .slice(0, 40)
        .map((c) => c.innerText.trim().slice(0, 260)),
    )
    const gradeHeader = rows.findIndex(
      (row) =>
        row.some((s) =>
          /^(?:总评成绩|最终成绩|成绩|总成绩|百分制成绩|最终|总评)$/.test(clean(s)),
        ) && row.some((s) => /^(?:课程名(?:称)?|课程中文名)$/.test(clean(s))),
    )
    // A term may be printed only on the first row of a grade group.
    if (gradeHeader >= 0) {
      const carry = new Map()
      for (let i = gradeHeader + 1; i < source.length; i++) {
        const expanded = []
        for (const [col, span] of carry) {
          expanded[col] = span.value
          if (--span.remaining <= 0) carry.delete(col)
        }
        let col = 0
        for (const cell of Array.from(source[i].cells).slice(0, 40)) {
          while (expanded[col] != null) col++
          const value = cell.innerText.trim().slice(0, 260)
          if (cell.rowSpan > 1) carry.set(col, { value, remaining: cell.rowSpan - 1 })
          expanded[col++] = value
        }
        rows[i] = expanded
      }
    }
    if (
      rows.some((row) =>
        row.some((cell) =>
          /^(课程名(称)?|考试科目|课程中文名|选课轮次|选课阶段)$/.test(clean(cell)),
        ),
      )
    )
      tables.push(rows)
    // Flatten a weekly grid when cells explicitly include a week range.
    const head = rows.findIndex(
      (row) => row.filter((c) => /^(?:星期|周)[一二三四五六日天]$/.test(clean(c))).length >= 5,
    )
    if (head < 0 || grid.length > 1) continue
    const flat = [['课程名称', '上课时间', '上课地点']]
    const heading = Array.from(el.rows[head].cells).flatMap((c) =>
      Array(Math.min(c.colSpan, 40)).fill(clean(c.innerText)),
    )
    const occupied = []
    for (const row of Array.from(el.rows).slice(head + 1, head + 25)) {
      const fields = Array.from(row.cells)
      const no = fields
        .slice(0, 3)
        .map((c) => clean(c.innerText))
        .find((s) => /^(?:第)?(?:[1-9]|1[01]|[一二三四五六七八九十]|十一)节?$/.test(s))
      if (!no) continue
      const num = no.replace(/第|节/g, '')
      const period =
        Number(num) ||
        ['', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一'].indexOf(num)
      let pos = 0
      for (const cell of fields) {
        while (occupied[pos] > 0) pos++
        const label = heading[pos] || ''
        for (let x = 0; x < cell.colSpan; x++) occupied[pos + x] = cell.rowSpan
        pos += cell.colSpan
        if (!/^(?:星期|周)[一二三四五六日天]$/.test(label)) continue
        const lines = cell.innerText
          .split(/\n+/)
          .map((s) => s.trim())
          .filter(Boolean)
        const span = clean(lines.join(' ')).match(
          /\d{1,2}(?:[-~至—]\d{1,2})?(?:[,，、]\d{1,2}(?:[-~至—]\d{1,2})?)*[单双]?周(?:[（(][单双][)）])?/g,
        )
        if (!lines[0] || span?.length !== 1) continue
        const course = lines[0].split(/[(（]/)[0].trim()
        if (course.length < 2 || course.length > 50) continue
        const room = lines.slice(1).find((s) => /楼|教室|实验室/.test(s)) || ''
        flat.push([course, span[0] + ' ' + label + ' 第' + period + '节', room])
      }
      for (let i = 0; i < occupied.length; i++) if (occupied[i] > 0) occupied[i]--
    }
    if (flat.length > 1) tables.push(flat)
  }
  const examMenu =
    select && select.getClientRects().length
      ? {
          selected: clean(select.selectedOptions[0]?.textContent),
          options: options.map((o) => clean(o.textContent)),
          pending: !!document.__uestcPreviousExamRow?.isConnected,
        }
      : null
  return {
    tables,
    closed,
    examMenu,
    termMenu: getTerm(document),
    gradePending: !!document.__uestcGradeTable?.getClientRects().length,
  }
}
function scanFrames(labels, read, activities, getTerm) {
  let closed = false
  let gradePending = false
  let examMenu = null,
    termMenu = null
  const tables = [],
    queue = [document]
  for (let i = 0; i < queue.length && i < 24; i++) {
    const doc = queue[i]
    try {
      const v = read(labels, doc, activities, getTerm)
      if (v === true) return true
      if (v?.closed) closed = true
      if (v?.gradePending) gradePending = true
      if (v?.examMenu) examMenu = v.examMenu
      if (v?.termMenu?.key || v?.termMenu?.keys?.length) termMenu = v.termMenu
      if (v?.tables) tables.push(...v.tables)
      for (const frame of doc.querySelectorAll('iframe,frame')) {
        const child = frame.contentDocument
        if (child && child.location.origin === location.origin && queue.length < 24)
          queue.push(child)
      }
    } catch {}
  }
  return labels ? false : { tables, closed, examMenu, termMenu, gradePending }
}
export function scanScript(labels = null) {
  return (
    '(' +
    scanFrames.toString() +
    ')(' +
    JSON.stringify(labels) +
    ',' +
    collect.toString() +
    ',' +
    activityRows.toString() +
    ',' +
    timetableTerm.toString() +
    ')'
  )
}
export class Academic {
  constructor(db, changed, alert, school, storage) {
    Object.assign(this, { db, changed, alert, school })
    this.grades = new GradeBook(db, storage)
    this.semesterChecks = new Map()
    school.onAuthorized = async () => {
      this.signingIn = false
      const v = this.version
      await this.authorized()
      if (v === this.version && school.child)
        void school.send('finished', { ok: !this.status().problem }).catch(() => {})
    }
    this.version = 0
  }
  // A background trip to IDAS during a QR sign-in can replace the pending
  // sign-in flow. Give the visible window exclusive use until it returns.
  async login(returnToApp = false) {
    if (this.school.identity?.focus()) return
    if (!this.signingIn) {
      this.signingIn = true
      if (this.running || this.browsing) this.stopQueries()
    }
    try {
      const state = this.status()
      return await this.school.send('login', {
        returnToApp,
        authenticate: !state.enabled || !!state.expired,
      })
    } catch (e) {
      this.signingIn = false
      throw e
    }
  }
  status() {
    return {
      ...this.db.get('eams', {}),
      busy: !!this.running,
      gradeTerms: this.grades.terms(),
      semester:
        this.db.get('termStarts', {})[currentTerm(this.db)] ||
        this.db.get('semester') ||
        semesterStart(),
    }
  }
  needsLogin() {
    const state = this.db.get('eams', {})
    return !state.enabled || state.expired || state.verification
  }
  requireAccess(status, notify = true) {
    if (status !== 'expired' && status !== 'verification') return
    const before = this.db.get('eams', {})
    const verification = status === 'verification'
    const problem = verification ? '请在教务窗口完成浏览器验证' : '学校要求重新认证'
    this.db.set('eams', { ...before, expired: !verification, verification, problem })
    if (notify && !before[status]) {
      this.alert(verification ? '教务等待浏览器验证' : '教务登录已过期', problem, {
        kind: 'login',
        site: '成电教务',
        verification,
      })
    }
    return problem
  }
  stopQueries() {
    this.version++
    if (this.school.child || this.school.identity) void this.school.send('stop').catch(() => {})
    this.running = null
    this.browsing = null
    this.historyJob = null
    this.historyAt = 0
    this.semesterChecks.clear()
  }
  // Secondary read-only views share the school worker. Let full sync, login and
  // prior requests finish before opening another page in that worker.
  async withSchool(read) {
    const version = this.version
    const active = () => version === this.version && !this.signingIn && !this.school.identity?.busy
    while (active() && (this.running || this.browsing))
      await (this.running || this.browsing).catch(() => {})
    if (!active() || this.needsLogin()) return null
    const job = (async () => {
      const state = await this.school.send('home')
      if (!active()) return null
      const issue = this.requireAccess(state)
      if (issue) throw Error(issue)
      if (state !== 'ready') throw Error('教务暂时无法访问')
      const result = await read(this.school, active)
      return active() ? result : null
    })().finally(async () => {
      if (this.browsing !== job) return
      if (this.school.child) await this.school.send('stop').catch(() => {})
      if (this.browsing === job) this.browsing = null
    })
    this.browsing = job
    return job
  }
  detail(term, id) {
    return this.grades.detail(term, id, (key) =>
      this.withSchool((school) => school.send('gradeDetail', { key })),
    )
  }
  recentSemester(key) {
    return Date.now() - (this.semesterChecks.get(key) || 0) < 15 * 60000
  }
  async loadHistory(force = false, term) {
    if (this.historyJob) return this.historyJob
    const version = this.version
    const active = () => version === this.version && !this.signingIn && !this.school.identity?.busy
    if (this.running) await this.running
    while (this.browsing) await this.browsing.catch(() => {})
    if (!active() || this.needsLogin()) return
    if (
      !force &&
      (!term || this.recentSemester(term)) &&
      Date.now() - (this.historyAt || 0) < 15 * 60000
    )
      return
    if (this.historyJob) return this.historyJob
    const job = readGradeHistory(this.school, active)
      .catch(async (error) => {
        if (!active()) return []
        const key = term || currentTerm(this.db)
        await this.recordHistory([], active, key, true)
        if (!term || !this.recentSemester(key)) throw error
        return []
      })
      .then(async (entries) => {
        if (!active()) return
        const issue = this.requireAccess(entries)
        if (issue) throw Error(issue)
        if (entries.length) await this.recordHistory(entries, active, term, force)
      })
      .finally(async () => {
        if (this.historyJob !== job) return
        if (this.school.child) await this.school.send('stop').catch(() => {})
        if (this.historyJob !== job) return
        this.browsing = this.historyJob = null
        this.changed()
      })
    this.browsing = this.historyJob = job
    return job
  }
  async recordHistory(entries, active, term, force = false) {
    if (!Array.isArray(entries) || !active()) return
    const current = currentTerm(this.db)
    // Switching the coursework form also changes the school's selected semester.
    // Finish with the term the student is viewing (the current one on background sync).
    const keys = new Set(entries.map((row) => gradeTerm(row[3])).filter(Boolean))
    keys.delete(term || current)
    keys.add(term || current)
    const all = [...entries]
    for (const key of keys) {
      if (!active()) return
      if (
        !validTerm(key) ||
        (!force && this.recentSemester(key)) ||
        (term && term !== key && this.semesterChecks.has(key))
      )
        continue
      const rows = await readSemesterGrades(this.school, key, active)
      if (!active()) return
      if (rows.length) {
        all.push(...rows)
        this.semesterChecks.set(key, Date.now())
      }
    }
    if (!all.length || !active()) return
    await this.grades.record(all, current, { partial: true })
    if (!active() || !entries.length) return
    this.historyAt = Date.now()
    if (this.grades.current.size && [...this.grades.current.values()].every((s) => s.saved))
      this.db.set('gradeHistoryAt', this.historyAt)
  }
  stop() {
    this.signingIn = false
    this.stopQueries()
    this.grades.close()
  }
  reset() {
    this.stop()
    this.db.set('eams', {})
    this.db.set('grades', null)
    this.grades.clear()
    this.db.set('academicIndex', {})
    this.db.set('electionsInitialized', false)
  }
  authorized() {
    const state = this.status()
    if (!state.enabled || state.expired || state.verification) {
      this.db.set('eams', {
        ...state,
        enabled: true,
        expired: false,
        verification: false,
        problem: '',
      })
      this.changed()
    }
    return this.sync(true)
  }
  sync(force = false) {
    const state = this.status()
    if (
      this.signingIn ||
      this.school.identity?.busy ||
      !state.enabled ||
      ((state.expired || state.verification) && !force) ||
      (!force && Date.now() - (state.attempt || 0) < 15 * 60000)
    )
      return
    if (this.running) return this.running
    if (this.browsing) return this.browsing.catch(() => {})
    const v = this.version
    this.running = this.run(v)
      .catch(() => {
        if (v === this.version)
          this.db.set('eams', {
            ...this.db.get('eams'),
            found: [],
            selectionClosed: false,
            problem: '本次同步未完成，稍后自动重试',
          })
      })
      .finally(() => {
        if (v === this.version) {
          this.running = null
          this.changed()
        }
      })
    this.changed()
    return this.running
  }
  async viewTerm(key, force = false, fetchClasses = true) {
    if (!validTerm(key)) throw Error('无效学期')
    const { db, school } = this
    db.set('viewTerm', key)
    this.changed()
    if (!fetchClasses || (db.get('courseCache', {})[key] && !force)) return
    const v = this.version
    if (this.signingIn || school.identity?.busy || this.needsLogin())
      throw Error('请先登录教务系统')
    if (this.running) await this.running
    while (this.browsing) await this.browsing.catch(() => {})
    const current = () => v === this.version && db.get('viewTerm') === key
    if (!current()) return
    const scan = async (view = 'tables') =>
      current() ? school.send('scan', { view, term: key }) : false
    const wait = async (fn, n = 10) => {
      for (let i = 0; i < n && current(); i++) {
        await delay(380)
        if (await fn()) return true
      }
      return false
    }
    const load = async () => {
      const state = await school.send('home')
      if (!current()) return
      const issue = this.requireAccess(state)
      if (issue) throw Error(issue)
      if (state !== 'ready') throw Error('教务暂时无法访问')
      await delay(650)
      if (!(await scan('课表'))) {
        await scan('menu')
        if (!(await wait(() => scan('课表'), 6))) throw Error('未找到个人课表入口')
      }
      if (!(await wait(() => scan('selectTerm')))) throw Error('教务暂未提供该学期')
      const ok = await wait(async () => {
        const data = await scan()
        if (!current() || data?.termMenu?.key !== key || data.termMenu.pending) return false
        rememberTerms(db, data.termMenu)
        return readClasses(db, key, data.tables)
      }, 15)
      if (current() && !ok) throw Error('本学期暂无可读取的课程')
    }
    const job = (this.browsing = load())
    try {
      await job
    } finally {
      if (this.browsing === job) {
        this.browsing = null
        if (school.child) await school.send('stop').catch(() => {})
        this.changed()
      }
    }
  }
  async run(v) {
    const db = this.db,
      before = db.get('eams', {}),
      start = Date.now(),
      found = new Set(),
      rows = new Map(),
      capturedTerms = new Set(),
      grades = new Map(),
      logs = new Map()
    db.set('eams', { ...before, attempt: start, problem: '' })
    const valid = () => v === this.version
    let selectionClosed = false
    const inspect = async (view = 'tables') => {
      if (!valid()) throw Error('cancel')
      return this.school.send('scan', { view })
    }
    const missedExams = new Set()
    let scannedTypes = false
    const capture = async (expected = '') => {
      const data = await inspect()
      const menu = data?.examMenu
      if (!valid() || !data || menu?.pending || (expected && menu?.selected !== expected))
        return false
      if (data.closed) {
        selectionClosed = true
        found.add('选课')
      }
      if (data.termMenu?.pending) return false
      rememberTerms(db, data.termMenu)
      const actual = validTerm(data.termMenu?.key) ? data.termMenu.key : currentTerm(db)
      const first = firstMonday(db, actual)
      const page = readTables(data.tables, first, menu?.selected)
      if (page.modules.includes('课表')) {
        const current = actual === currentTerm(db)
        if (cacheClasses(db, actual, page.rows, first, false, current)) capturedTerms.add(actual)
        page.rows = page.rows.filter((r) => r.kind !== '课程' || (current && r.due?.length !== 16))
      }
      const exams = page.modules.includes('考试')
      if (
        expected &&
        (!exams || page.rows.some((r) => r.kind === '考试' && r.examType !== expected))
      )
        return false
      for (const id of page.modules) found.add(id)
      for (const r of page.rows) rows.set(r.key, r)
      for (const log of page.elections) logs.set(log.key, log)
      for (const item of page.grades)
        if (item[1] && !['-', '未录入', '暂无'].includes(item[1])) grades.set(item[2], item)
      if (exams && menu && !scannedTypes) {
        scannedTypes = true
        for (const type of examTypes) {
          if (type === menu.selected || !menu.options.includes(type)) continue
          missedExams.add(type)
          if (!(await inspect(type))) continue
          for (let i = 0; i < 8; i++) {
            await delay(400)
            if (await capture(type)) {
              missedExams.delete(type)
              break
            }
          }
        }
      }
      return true
    }
    const home = async () => {
      const status = await this.school.send('home')
      if (!valid()) throw Error('cancel')
      if (this.requireAccess(status)) return false
      if (status !== 'ready') throw Error('page')
      await delay(800)
      return valid()
    }
    try {
      if (!(await home())) return
      await capture()
      for (const key of Object.keys(modules)) {
        if (found.has(key)) continue
        if (!valid()) return
        let opened = await inspect(key)
        if (!opened) {
          if (key !== '课表' && !(await home())) return
          opened = await inspect(key)
          for (let attempt = 0; attempt < 3 && !opened; attempt++) {
            if (!(await inspect('menu'))) {
              await delay(550)
              continue
            }
            for (let i = 0; i < 4 && !opened; i++) {
              await delay(550)
              if (!valid()) return
              opened = await inspect(key)
            }
            break
          }
        }
        if (!opened) continue
        for (let attempt = 0; attempt < 5; attempt++) {
          await delay(550)
          if (!valid()) return
          await capture()
          if (found.has(key)) break
        }
      }
      if (!valid()) return
      for (const key of capturedTerms) for (const r of classRows(db, key)) rows.set(r.key, r)
      const changed = applyAcademic(db, [...rows.values()]) + applyElections(db, [...logs.values()])
      if (found.has('成绩') && !grades.size && !db.get('grades')) db.set('grades', {})
      const entries = [...grades.values()]
      const response = grades.size ? gradeChanges(db, entries) : ''
      if (entries.length) await this.grades.record(entries, currentTerm(db), { partial: true })
      if (!valid()) return
      const score = Number(response.match(/发现 (\d+)/)?.[1] || 0)
      const missing = Object.keys(modules).filter((k) => !found.has(k))
      missing.push(...missedExams)
      const state = {
        enabled: true,
        attempt: start,
        last: found.size ? Date.now() : before.last,
        found: [...found],
        selectionClosed,
        problem: missing.length ? '未识别到' + missing.join('、') + '，保留已有数据' : '',
      }
      db.set('eams', state)
      if (changed || score)
        this.alert(
          '成电教务已更新',
          [changed ? changed + ' 项日程或通知' : '', score ? score + ' 门课成绩有变化' : '']
            .filter(Boolean)
            .join('，'),
          { kind: score ? 'inbox' : 'today' },
        )
      // Keep historical marks out of the current-term change feed. This
      // also primes offline evaluation after the first successful sign-in.
      if (found.has('成绩') && valid()) {
        const term = currentTerm(db)
        try {
          if (!this.historyAt) {
            const history = await readGradeHistory(this.school, valid, true)
            await this.recordHistory(history, valid)
          } else {
            await this.recordHistory([], valid, term, true)
          }
        } catch {
          // Preserve the captured semester even if the history tab is unavailable.
          if (valid()) await this.recordHistory([], valid, term)
        }
      }
    } finally {
      if (valid() && this.school.child) await this.school.send('stop').catch(() => {})
    }
  }
}
