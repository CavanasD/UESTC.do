import { app, dialog, shell, safeStorage } from 'electron'
import { join } from 'node:path'
import { existsSync, statSync, readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { Store } from './store.mjs'
import { deviceUnlock, unlockBinary } from './vault/device.mjs'
import { Vault } from './vault/index.mjs'
import { School } from './school.mjs'
import { ElectronSchool } from './school-electron.mjs'
import { Academic } from './academic.mjs'
import { CourseService } from './course/service.mjs'
import { WeQ } from './weq.mjs'
import { Portals } from './portal.mjs'
import { campusMooc } from './learning/campus-links.mjs'
import { courseList } from './learning/links.mjs'
import { BrowserBridge } from './learning/bridge.mjs'
import { advanceLearning, learningState, upgradeAssignments } from './learning/sync.mjs'
import { CourseEndAlerts } from './learning/course-end.mjs'
import { Engine, binaryName, planFor } from './engine.mjs'
import { calendar, portals } from './sources.mjs'
import { Subscriptions } from './notices/subscriptions.mjs'
import { readCollege } from './notices/view.mjs'
import { linkExamNotices } from './notices/match.mjs'
import { scheduleState, calendarLessons } from './course-cache.mjs'
import { integration } from './integrations.mjs'
import { seedDemo, demoGrades, demoCatalog } from './demo.mjs'
import { Organizer } from './ai/organizer.mjs'
import { reserve, routineFrom, standardRoutine } from './planning.mjs'
import { date } from './dates.mjs'
import { validPalette } from './palettes.mjs'
import { deadlineLabel } from './attention.mjs'

const mac = process.platform === 'darwin'
const continuousCorners = mac && parseInt(process.getSystemVersion(), 10) >= 26
const binary = (name) => join(app.isPackaged ? process.resourcesPath : __dirname, name)
const temporary = !app.isPackaged && !!process.env.UESTC_TEST_DATA
const helper = binary('CampusSchool')
const webkit = mac && existsSync(helper) && (app.isPackaged || process.env.UESTC_PORTABLE !== '1')

export class Workspace {
  constructor({ profiles, window, bridge, demo, send, alert, updates }) {
    Object.assign(this, { profiles, window, bridge, demo, updates })
    const id = profiles.id
    this.id = id
    this.epoch = randomUUID()
    this.active = () => !this.closed
    this.changed = (...args) => {
      if (this.active()) send(...args)
    }
    this.notify = (title, body, target) => {
      if (!this.active() || demo) return false
      if (target?.kind === 'login' && !window.isDestroyed() && window.isFocused()) {
        this.changed(null, 'login-required', { ...target, epoch: this.epoch })
        return true
      }
      if (!this.preferences().notifications) return false
      const navigate = target
        ? () => this.changed(null, 'notification', { ...target, epoch: this.epoch })
        : undefined
      return alert(title, body, navigate)
    }
    this.timers = []
    this.schoolEvent = ''
    const engineFile = updates.worker(binary(binaryName))
    this.engine = new Engine(engineFile)
    const db = (this.db = new Store(
      demo ? ':memory:' : join(profiles.dir(), 'campus.sqlite'),
      this.engine,
    ))
    if (demo) seedDemo(db)
    const device = !demo && unlockBinary ? deviceUnlock(binary(unlockBinary), window) : null
    this.vault = new Vault(
      db,
      id,
      () => {
        if (this.active() && !window.isDestroyed())
          window.webContents.send('vault-locked', this.epoch)
      },
      device,
    )
    upgradeAssignments(db)
    this.organizer = new Organizer(db, safeStorage, this.active, this.changed)
    this.school = webkit
      ? new School(helper, temporary || demo, id)
      : new ElectronSchool(temporary || demo, id)
    const { identity } = this.school
    this.study = new Portals(db, this.changed, id, this.notify, identity)
    this.courseEndAlerts = new CourseEndAlerts(db, this.notify)
    this.browser = new BrowserBridge(db, this.changed)
    if (!demo) {
      this.school.vault = this.vault
      this.study.vault = this.vault
    }
    this.notices = new Subscriptions(
      db,
      webkit ? (list) => this.school.send('notices', { list }) : readCollege,
      this.changed,
      (n) => this.inboxAlert(n),
    )
    this.browser.onNotices = (list, links, active) => this.notices.receive(list, links, active)
    this.school.onEvent = (event) => {
      if (['closed', 'unavailable', 'verification', 'viewing'].includes(event))
        this.academic.signingIn = false
      if (event === 'verification' && !this.signingOut) this.academic.requireAccess(event, false)
      this.schoolEvent = event
      this.changed()
    }
    this.academic = new Academic(
      db,
      this.changed,
      this.notify,
      this.school,
      demo ? null : safeStorage,
    )
    this.courses = new CourseService({
      db,
      academic: this.academic,
      notify: this.notify,
      changed: this.changed,
      file: engineFile,
      demo: demo ? () => demoCatalog(db.get('demoTerm')) : null,
    })
    const campus = this.study.follows.get(campusMooc)
    campus.suspended = () => identity.busy
    // An interactive sign-in owns IDAS until the target service accepts it.
    // Then retry the other connected service through its own official entry.
    let interruptedSchool, interruptedCampus
    identity.interrupt = () => {
      interruptedSchool = !!this.academic.running
      interruptedCampus = !!campus.job
      if (this.academic.running || this.academic.browsing) this.academic.stopQueries()
      campus.stop()
    }
    identity.resume = (site, authorized) => {
      if (!this.active() || this.signingOut) return
      const academic = this.academic.status()
      const info = campus.info()
      if (
        site === campusMooc &&
        academic.enabled &&
        (interruptedSchool || (authorized && (academic.expired || academic.problem)))
      )
        void this.academic.sync(true)
      if (
        site !== campusMooc &&
        info.connected &&
        info.enabled &&
        (interruptedCampus || (authorized && (info.login || info.failed)))
      )
        void campus.refresh(true)
    }
    if (demo) demoGrades(db, this.academic.grades)
    this.weq = new WeQ(db, bridge, this.changed, (n) => this.inboxAlert(n), safeStorage)
    this.weq.onIdentity = (account, identity) => {
      if (!this.active()) return
      profiles.bind(id, account, identity)
      // Pair validates the identity before it commits the new WeQ connection.
      queueMicrotask(() => void this.updateAvatar(identity))
    }
  }
  async updateAvatar(identity, force = false) {
    if (!this.active() || this.demo) return false
    try {
      // Keep online dress requests off the group polling path. Fetch once
      // per account and periodically thereafter, or on explicit refresh.
      const { mode, groups } = this.weq.state()
      const owner =
        identity?.qq || (!groups.length && this.profiles.all().find((p) => p.id === this.id)?.qq)
      const due = owner && (owner !== this.frameOwner || Date.now() >= this.nextFrame)
      if (mode === 'desktop' && (force || due)) {
        this.frameOwner = owner || this.frameOwner
        this.nextFrame = Date.now() + 600_000
        const art = await this.weq
          .portrait(temporary ? null : app.getPath('appData'))
          .catch(() => null)
        if (!this.active()) return false
        if (art?.qq && (!identity || art.qq === identity.qq)) {
          identity = art
          this.frameOwner = art.qq
          if (art.widget === null) this.nextFrame = Date.now() + 6 * 3600_000
        }
      }
      const changed = await this.profiles.avatars.refresh(this.id, identity, force)
      if (identity?.widget && changed) this.nextFrame = Date.now() + 6 * 3600_000
      if (changed) this.changed()
      return changed
    } catch {
      return false
    }
  }
  preferences() {
    const saved = this.db.get('preferences', {})
    return {
      theme: 'system',
      notifications: true,
      weekends: true,
      focus: false,
      calendar: '周',
      zoom: 0,
      history: true,
      routine: standardRoutine,
      ...saved,
      palette: validPalette(saved.palette) ? saved.palette : 'campus',
    }
  }
  async state() {
    const { db, academic } = this
    const tasks = db.all()
    linkExamNotices(db, tasks)
    const lessons = calendarLessons(db, tasks)
    const plan = await planFor(db, [...tasks, ...lessons]).catch(() => null)
    if (!this.active()) throw Error('用户已切换')
    for (const t of tasks) {
      const sequence = plan?.[t.id]?.sequence
      if (sequence != null) t.sequence = sequence
    }
    return {
      epoch: this.epoch,
      profile: this.id,
      profiles: this.profiles.all(),
      preferences: this.preferences(),
      platform: process.platform,
      continuousCorners,
      demo: this.demo,
      version: app.getVersion(),
      updates: this.updates.status(),
      tasks,
      deadlines: db.deadlines(Date.now(), 'read').map(({ alert }) => alert),
      lessons,
      plan,
      assistant: this.organizer.state(),
      weq: this.weq.state(),
      bridge: this.bridge.status(),
      updateUrl: db.get('updateUrl', ''),
      ...this.notices.state(),
      learning: learningState(db, this.study.follows, tasks),
      browser: this.browser.state(),
      sites: Object.fromEntries(Object.keys(portals).map((n) => [n, db.get('import:' + n)])),
      timetable: scheduleState(db, tasks),
      courses: this.courses.status(),
      semester: academic.status().semester,
      academic: { ...academic.status(), event: this.schoolEvent },
    }
  }
  inboxAlert(n) {
    if (n && !this.demo) this.organizer.schedule()
    if (!n || !this.active() || this.window.isFocused()) return
    this.incoming = (this.incoming || 0) + n
    clearTimeout(this.notifyTimer)
    this.notifyTimer = setTimeout(() => {
      if (!this.window.isFocused())
        this.notify('校园收件箱', this.incoming + ' 条新事项待核对', { kind: 'inbox' })
      this.incoming = 0
    }, 3000)
  }
  async update() {
    if (!mac || this.demo) return
    const { db, weq, bridge } = this
    await bridge.refresh(db.get('updateUrl', ''))
    if (!this.active()) return
    const status = bridge.status()
    if (
      weq.state().connected &&
      weq.state().mode !== 'desktop' &&
      status.expires &&
      status.expires * 1000 - Date.now() < 3 * 86400000 &&
      db.get('expiryWarning') !== date()
    ) {
      this.notify('WeQ 校园组件' + (status.ready ? '即将到期' : '已到期'), '请在数据源中检查更新', {
        kind: 'settings',
        tab: 'QQ 群聊',
      })
      db.set('expiryWarning', date())
    }
    this.changed()
  }
  async tick() {
    if (!this.active() || this.ticking || this.demo) return
    this.ticking = true
    try {
      const now = Date.now()
      const expired = this.db.expireMessages(now)
      if ((await advanceLearning(this.db, now, this.active)) || expired) this.changed()
    } catch {
    } finally {
      this.ticking = false
    }
    if (!this.active()) return
    this.db.tick(Date.now(), (batch, urgent) => {
      const t = batch[0]
      if (urgent.length) this.changed()
      if (!this.preferences().notifications) return true
      const first = urgent[0]
      const title = first
        ? (first.stage > 30 ? '限时作业' : '作业') + ' · ' + deadlineLabel(first)
        : batch.length > 1
          ? batch.length + ' 项校园提醒'
          : t.title
      const sent = this.notify(
        title,
        batch.length > 1
          ? batch
              .slice(0, 3)
              .map((t) => t.title)
              .join('、')
          : [
              first && t.title,
              t.due.replace('T', ' '),
              t.place,
              t.seat && '座位 ' + t.seat,
              t.course && !t.title.includes(t.course) ? t.course : '',
            ]
              .filter(Boolean)
              .join('  ·  '),
        { kind: 'reminders', ids: batch.map((r) => r.id) },
      )
      return sent || !!urgent.length
    })
    this.courseEndAlerts.check(Date.now(), this.preferences())
  }
  async refresh() {
    if (this.demo || !this.active()) return
    const { weq } = this
    const state = weq.state()
    const qq = state.connected && !state.unlocking && weq.available() && state.groups.length
    await Promise.allSettled([
      this.update(),
      this.updateAvatar(),
      this.academic.sync(true),
      this.study.refresh(true),
      this.notices.refresh(),
      this.tick(),
      qq ? weq.poll() : null,
    ])
    this.changed()
  }
  start() {
    if (this.demo) return
    if (this.browser.state().paired) void this.browser.start().catch(() => this.changed())
    this.weq.start()
    this.timers.push(
      setInterval(() => void this.tick(), 15000),
      setInterval(() => void this.academic.sync(), 60000),
      setInterval(() => this.courses.autoRefresh(), 60000),
      setInterval(() => void this.study.refresh(), 10 * 60000),
      setInterval(() => void this.notices.refresh(), 3600000),
      setInterval(() => void this.update(), 6 * 3600000),
    )
    void this.refresh()
  }
  close() {
    if (this.closed) return
    this.closed = true
    this.vault.close()
    this.timers.forEach(clearInterval)
    clearTimeout(this.notifyTimer)
    this.browser.close()
    this.notices.close()
    this.study.close()
    this.organizer.close()
    this.weq.stop()
    this.courses.close()
    this.academic.stop()
    this.school.onEvent = this.school.onAuthorized = null
    this.school.close()
    this.school.identity.dispose()
    this.engine.close()
    this.db.db.close()
  }
  async signOutSchool() {
    if (this.signingOut) return
    this.signingOut = true
    try {
      this.academic.reset()
      this.courses.clear()
      this.schoolEvent = ''
      await Promise.all([this.study.clear(campusMooc), this.school.send('clear')])
    } finally {
      this.signingOut = false
      this.changed()
    }
  }
  async invoke(name, x) {
    const { db, demo } = this
    switch (name) {
      case 'state':
        return this.state()
      case 'reserve':
        return reserve(db, x, this.active)
      case 'repeat':
        return db.edit(() => db.repeat(x.data, x.count, x.every))
      case 'save':
        return db.edit(() =>
          db.save(x.data, { accept: x.accept, source: x.source, confirmDate: x.confirmDate }),
        )
      case 'action':
        return db.edit(() => db.action(x.id, x.op))
      case 'acknowledge':
        return db.acknowledge(x)
      case 'bulk':
        if (
          !['accept', 'dismiss', 'done', 'open', 'later'].includes(x.op) ||
          !Array.isArray(x.ids) ||
          x.ids.length > 600
        )
          throw Error('选择无效')
        return db.edit(() => {
          for (const id of new Set(x.ids)) db.action(id, x.op)
        })
      case 'merge':
        return db.edit(() => db.merge(x.id, x.target, x.data))
      case 'undo':
        return db.undo()
      case 'analyze': {
        const text = String(x.text || '').slice(0, 3800)
        const { decisions } = await this.engine.run({
          messages: [
            {
              id: 'draft',
              manual: true,
              text,
              sent: Math.floor(Date.now() / 1000),
              course: x.course || '',
              scope: 'local',
            },
          ],
        })
        return decisions
      }
      case 'preferences': {
        const prefs = this.preferences()
        if (['light', 'dark', 'system'].includes(x.theme)) prefs.theme = x.theme
        if (validPalette(x.palette)) prefs.palette = x.palette
        if (['日', '周', '月', '时间线'].includes(x.calendar)) prefs.calendar = x.calendar
        if ([0, 44, 56, 80].includes(x.zoom)) prefs.zoom = x.zoom
        for (const key of ['notifications', 'weekends', 'focus', 'history'])
          if (typeof x[key] === 'boolean') prefs[key] = x[key]
        if (x.routine) prefs.routine = routineFrom(prefs.routine, x.routine)
        db.set('preferences', prefs)
        return prefs
      }
      case 'courseRefresh':
        return this.courses.refresh()
      case 'courseCatalog':
        return this.courses.state(x.term)
      case 'courseWish':
        return this.courses.wish(x)
      case 'grades': {
        const { term, scope = 'term', force } = typeof x === 'string' ? { term: x } : x
        const { academic } = this
        const report = () =>
          academic.grades.dashboard(
            term,
            scope,
            !!(demo || academic.historyAt || db.get('gradeHistoryAt')),
          )
        const cache = await report()
        if (!this.active()) return null
        if (
          demo ||
          (cache?.overview.complete && !force && scope === 'term' && academic.recentSemester(term))
        )
          return cache
        const cached = (message) => {
          if (!cache) return null
          const partial = scope !== 'term' && !cache.overview.complete
          return {
            ...cache,
            partial,
            warning: partial ? '历年成绩尚未同步完整' : message,
          }
        }
        if (academic.needsLogin())
          return cached(academic.status().verification ? '等待浏览器验证' : '离线成绩')
        try {
          await academic.loadHistory(!!force, scope === 'term' ? term : undefined)
          if (!this.active()) return null
          if (!academic.historyAt && !(scope === 'term' && academic.recentSemester(term)))
            return cached('等待同步')
          return await report()
        } catch (e) {
          if (!this.active()) return null
          if (cache) return cached('刷新失败，显示上次同步的成绩')
          throw e
        }
      }
      case 'gradeDetail':
        if (demo) return null
        return this.academic.detail(x.term, x.id)
      case 'gradeWeights':
        return this.academic.grades.configure(x)
      case 'viewTerm':
        if (demo && !db.get('courseCache', {})[x.key]) throw Error('体验版提供两个学期')
        return this.academic.viewTerm(x.key, !!x.force && !demo, x.fetchClasses !== false)
      case 'open': {
        if (demo) return
        if (x?.task) {
          const { learning, link } = db.one(x.task)
          if (
            learning?.via === 'app' &&
            link &&
            link === learning.list &&
            (link === portals[learning.site]?.[0] || link === courseList(learning.site, link))
          ) {
            return this.study.open(learning.site, link)
          }
          x = link
        }
        if (
          ['https://eams.uestc.edu.cn/eams', 'https://eams.uestc.edu.cn/eams/home.action'].includes(
            x,
          )
        )
          return this.academic.login()
        if (
          !URL.canParse(x) ||
          new URL(x).protocol !== 'https:' ||
          new URL(x).username ||
          new URL(x).password
        )
          throw Error('仅支持 HTTPS 链接')
        return shell.openExternal(x)
      }
      case 'ics': {
        const result = await dialog.showOpenDialog(this.window, {
          properties: ['openFile'],
          filters: [{ name: '日历', extensions: ['ics'] }],
        })
        if (result.canceled || !this.active()) return null
        const file = result.filePaths[0]
        if (statSync(file).size > 2e6) throw Error('请选择小于 2 MB 的日历文件')
        return db.ingest(calendar(readFileSync(file, 'utf8')), '课表导入', false)
      }
      case 'refresh': {
        await this.refresh()
        if (demo || !this.active()) return
        const logins = [...this.study.follows.values()]
          .filter((source) => source.info().login && !source.browsing)
          .map((source) => source.site)
        const { expired, verification } = this.academic.status()
        if ((expired || verification) && !this.academic.signingIn) {
          const campus = logins.indexOf(campusMooc)
          if (campus >= 0) logins.splice(campus, 1)
          logins.unshift('成电教务')
        }
        return { logins, verification }
      }
      case 'test':
        if (!this.notify('UESTC.do', '校园提醒已开启')) throw Error('请启用系统提醒')
        return
    }
    if (demo) throw Error('体验模式已隔离数据源')
    return integration(this, name, x)
  }
}
