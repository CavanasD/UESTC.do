import { scheduleState, setFirstMonday, scheduleClasses, currentTerm } from './course-cache.mjs'
import { Engine, binaryName, planFor } from './engine.mjs'
import { ElectronSchool } from './school-electron.mjs'
import { School } from './school.mjs'
import { Academic } from './academic.mjs'
import {
  app,
  ipcMain,
  BrowserWindow,
  Menu,
  Tray,
  nativeImage,
  dialog,
  Notification,
  powerMonitor,
  systemPreferences,
  shell,
  safeStorage,
} from 'electron'
import { join } from 'node:path'

import { existsSync, readFileSync, statSync } from 'node:fs'
import { Component, componentFile } from './component.mjs'
import { Store } from './store.mjs'
import { WeQ } from './weq.mjs'
import { calendar, portals, schoolFeed, syncFeed, college } from './sources.mjs'
import { BrowserBridge } from './learning/bridge.mjs'
import { Portals, portalCommand } from './portal.mjs'
import { advanceLearning, learningState } from './learning/sync.mjs'
import { date, shift, when } from './dates.mjs'
const mac = process.platform === 'darwin'
if (process.platform === 'win32') app.setAppUserModelId('campus.uestcdo.desktop')
else process.umask(0o077)
app.setName('UESTC.do')
if (!app.isPackaged && process.env.UESTC_TEST_DATA)
  app.setPath('userData', process.env.UESTC_TEST_DATA)
if (!app.requestSingleInstanceLock()) app.quit()
else
  app
    .whenReady()
    .then(main)
    .catch((e) => {
      dialog.showErrorBox('无法启动', e.message)
      app.exit(1)
    })
async function main() {
  const root = app.getPath('userData')
  const engine = new Engine(join(app.isPackaged ? process.resourcesPath : __dirname, binaryName))
  const db = new Store(join(root, 'campus.sqlite'), engine)
  const bridge = new Component(join(root, 'components'), [
    join(__dirname, componentFile),
    ...(app.isPackaged ? [] : [join(app.getAppPath(), '.private', componentFile)]),
  ])
  let exiting = false,
    demo = null,
    watching = false
  const feedErrors = {}
  const icon = nativeImage.createFromPath(join(__dirname, 'icon.png'))
  if (app.dock) app.dock.setIcon(icon)
  const window = new BrowserWindow({
    width: 1230,
    height: 822,
    minWidth: 960,
    minHeight: 660,
    ...(mac ? { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 20, y: 19 } } : {}),
    title: 'UESTC.do',
    icon,
    backgroundColor: '#fafbf9',
    show: false,
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  const show = () => {
    if (window.isMinimized()) window.restore()
    window.show()
    window.focus()
  }
  const changed = (text, source) => {
    if (!window.isDestroyed()) window.webContents.send('changed', text, source)
    if (text) show()
  }
  let incoming = 0,
    notifyTimer
  const inboxAlert = (n) => {
    if (!n || window.isFocused()) return
    incoming += n
    clearTimeout(notifyTimer)
    notifyTimer = setTimeout(() => {
      if (!window.isFocused()) notify('校园收件箱', incoming + ' 条新事项待核对')
      incoming = 0
    }, 3000)
  }
  const weq = new WeQ(db, bridge, changed, inboxAlert, safeStorage)
  const update = async () => {
    if (!mac) return
    await bridge.refresh(db.get('updateUrl', ''))
    const status = bridge.status()
    if (
      weq.state().connected &&
      weq.state().mode !== 'desktop' &&
      status.expires &&
      status.expires * 1000 - Date.now() < 3 * 86400000 &&
      db.get('expiryWarning') !== date()
    ) {
      notify(
        'WeQ 校园组件' + (status.ready ? '即将到期' : '已到期'),
        '请在数据源中检查更新，已有待办不受影响。',
      )
      db.set('expiryWarning', date())
    }
    changed()
  }
  if (mac) await bridge.refresh()
  const helper = join(app.isPackaged ? process.resourcesPath : __dirname, 'CampusSchool')
  const temporary = !app.isPackaged && !!process.env.UESTC_TEST_DATA
  const useWebKit =
    mac && existsSync(helper) && (app.isPackaged || process.env.UESTC_PORTABLE !== '1')
  const school = useWebKit ? new School(helper, temporary) : new ElectronSchool(temporary)
  let schoolEvent = ''
  school.onEvent = (event) => {
    schoolEvent = event
    changed()
  }
  const academic = new Academic(db, changed, notify, school)
  const study = new Portals(db, changed)
  const browser = new BrowserBridge(db, changed)
  if (browser.state().paired) void browser.start().catch(() => changed())
  ipcMain.handle('portal', portalCommand)
  const tray = new Tray(
    nativeImage.createFromPath(join(__dirname, 'tray.png')).resize({ width: 18, height: 18 }),
  )
  tray.setToolTip('UESTC.do · 成电待办')
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: '打开 UESTC.do', click: show },
      {
        label: '新建待办',
        click: () => {
          show()
          changed(null, 'new')
        },
      },
      { type: 'separator' },
      { label: '退出', click: () => app.quit() },
    ]),
  )
  app.on('before-quit', () => {
    exiting = true
    study.close()
    browser.close()
    engine.close()
    weq.stop()
    academic.stop()
    school.close()
  })
  app.on('will-quit', () => {
    db.db.close()
    tray.destroy()
  })
  const launchSchool = () =>
    school.send('login').catch(() => dialog.showErrorBox('教务登录', '无法打开教务窗口，请重试'))
  app.on('second-instance', (_e, args) => {
    show()
    if (args.includes('--school-login')) void launchSchool()
  })
  app.on('activate', show)
  window.on('close', (e) => {
    if (!exiting) {
      e.preventDefault()
      window.hide()
    }
  })
  window.webContents.on('will-navigate', (e) => e.preventDefault())
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.once('ready-to-show', show)
  function notify(title, body) {
    if (!Notification.isSupported()) return false
    const n = new Notification({ title, body, icon })
    n.on('click', show)
    n.show()
    return true
  }
  const tick = () => {
    void advanceLearning(db)
      .then((n) => {
        if (n) changed()
      })
      .catch(() => {})
    db.tick(Date.now(), (batch) => {
      const t = batch[0]
      return notify(
        batch.length > 1 ? batch.length + ' 项校园提醒' : t.title,
        batch.length > 1
          ? batch
              .slice(0, 3)
              .map((t) => t.title)
              .join('、')
          : [t.due.replace('T', ' '), t.place, t.course].filter(Boolean).join('  ·  '),
      )
    })
  }
  const getState = async () => {
    const store = demo || db,
      tasks = store.all()
    const plan = await planFor(store, tasks).catch(() => null)
    return {
      platform: process.platform,
      demo: !!demo,
      tasks,
      plan,
      weq: weq.state(),
      bridge: bridge.status(),

      updateUrl: db.get('updateUrl', ''),
      feeds: db.get('feeds', {}),
      feedErrors,
      checked: Object.fromEntries(['教务处', '学院'].map((n) => [n, db.get('feed:' + n)?.last])),
      learning: learningState(store),
      browser: browser.state(),
      sites: Object.fromEntries(Object.keys(portals).map((n) => [n, db.get('import:' + n)])),
      timetable: scheduleState(store),
      semester: academic.status().semester,
      academic: { ...academic.status(), event: schoolEvent },
    }
  }
  const sync = async (name) => {
    const feeds = db.get('feeds', {}),
      feed = feeds[name]
    if (!feed) return
    try {
      const n = await syncFeed(db, name, feed.url, feed.keywords)
      feedErrors[name] = ''
      inboxAlert(n)
      return n
    } catch (e) {
      feedErrors[name] = e.message
      throw e
    } finally {
      changed()
    }
  }
  const refreshFeeds = async () => {
    if (watching) return
    watching = true
    try {
      for (const name of Object.keys(db.get('feeds', {}))) await sync(name).catch(() => {})
    } finally {
      watching = false
    }
  }
  const checkQQ = () => {
    if (weq.state().connected && weq.available() && weq.state().groups.length)
      weq.poll().catch(() => {})
  }
  const automation = () => {
    void update()
    checkQQ()
    void academic.sync(true)
    void refreshFeeds()
    tick()
  }
  ipcMain.handle('campus', async (e, name, x) => {
    if (e.sender !== window.webContents || e.senderFrame !== window.webContents.mainFrame)
      throw Error('请求无效')
    const store = demo || db
    switch (name) {
      case 'state':
        return getState()
      case 'repeat':
        return store.repeat(x.data, x.count, x.every)
      case 'save':
        return store.save(x.data, { accept: x.accept, source: x.source })
      case 'action':
        return store.action(x.id, x.op)
      case 'merge':
        return store.merge(x.id, x.target, x.data)
      case 'demo': {
        if (demo) {
          demo.db.close()
          demo = null
          return
        }
        demo = new Store(':memory:', engine)
        const rows = [
          ['数据结构', '课程', 0, '08:30', '清水河 · 立人楼 B203', '成电教务'],
          ['提交实验三报告', '待办', 0, '22:00', '数据结构', '学习通'],
          ['完成第四章单元测验', '待办', 0, '23:59', '离散数学', '中国大学 MOOC'],
          ['提交综测材料', '待办', 0, '17:00', '年级通知', 'QQ · 年级群'],
          ['计算机网络 · 期末考试', '考试', 2, '14:30', '清水河 · 品学楼 A208', '成电教务'],
          ['第二轮选课开放', '选课', 1, '09:00', '', '教务处'],
          ['线性代数', '课程', 1, '10:20', '沙河 · 二教 305', '成电教务'],
          ['实验三报告改到周日晚十点截止', '待办', 2, '22:00', '数据结构', 'QQ · 数据结构群'],
          ['关于下学期教材征订的通知', '通知', 0, '', '', '学院'],
        ]
        rows.forEach(([title, kind, day, time, detail, source], i) => {
          const t = demo.save(
            {
              title,
              kind,
              due: time ? shift(date(), day) + 'T' + time : '',
              ...(['考试', '课程'].includes(kind) ? { place: detail } : { course: detail }),
            },
            { source, inbox: i > 6, change: i === 7 },
          )
          if (i === 3) demo.action(t.id, 'done')
          if (kind === '考试')
            demo.put({
              ...t,
              examType: '期末考试',
              examEnd: t.due.slice(0, 11) + '16:30',
              seat: '16',
            })
        })
        for (const [course, examType, offset, place] of [
          ['离散数学', '期末考试', 5, '立人楼 B101'],
          ['计算机网络', '期中考试', -21, '品学楼 A302'],
          ['操作系统', '期末考试', -4, '品学楼 A106'],
        ]) {
          const day = shift(date(), offset)
          const t = demo.save(
            { title: course + ' · ' + examType, kind: '考试', course, due: day + 'T09:30', place },
            { source: '成电教务' },
          )
          demo.put({
            ...t,
            state: offset < 0 ? 'archived' : 'open',
            examType,
            examEnd: day + 'T11:30',
            seat: '21',
          })
        }
        return
      }
      case 'open':
        if (
          !demo &&
          ['https://eams.uestc.edu.cn/eams', 'https://eams.uestc.edu.cn/eams/home.action'].includes(
            x,
          )
        )
          return school.send('login')
        if (
          !URL.canParse(x) ||
          new URL(x).protocol !== 'https:' ||
          new URL(x).username ||
          new URL(x).password
        )
          throw Error('仅支持 HTTPS 链接')
        return shell.openExternal(x)
      case 'ics': {
        const result = await dialog.showOpenDialog(window, {
          properties: ['openFile'],
          filters: [{ name: '日历', extensions: ['ics'] }],
        })
        if (result.canceled) return null
        const file = result.filePaths[0]
        if (statSync(file).size > 2000000) throw Error('请选择小于 2 MB 的日历文件')
        return store.ingest(calendar(readFileSync(file, 'utf8')), '课表导入', false)
      }
      case 'test':
        if (!notify('UESTC.do', '系统提醒测试成功')) throw Error('此设备不支持通知')
        return
    }
    if (demo) throw Error('请先退出示例空间')
    switch (name) {
      case 'pairBrowser':
        return browser.pair()
      case 'cancelBrowser':
        return browser.cancel()
      case 'removeBrowser':
        return browser.clear()
      case 'browserFolder':
        return shell.openPath(join(app.isPackaged ? process.resourcesPath : __dirname, 'companion'))
      case 'syncAcademic':
        await academic.sync(true)
        return
      case 'viewTerm':
        return academic.viewTerm(x.key, !!x.force)
      case 'useTerm':
        return scheduleClasses(db, x)
      case 'semester':
        setFirstMonday(db, x.key || currentTerm(db), x.first || x)
        void academic.sync(true)
        return
      case 'portal':
        if (x === '成电教务') return school.send('login')
        return study.open(x)
      case 'clear':
        if (x === '成电教务') {
          academic.reset()
          schoolEvent = ''
          await school.send('clear')
        }
        await study.clear(x)
        db.set('import:' + x, null)
        if (x === '成电教务') db.set('grades', null)
        return
      case 'feed': {
        const feeds = db.get('feeds', {})
        if (!['教务处', '学院'].includes(x.name)) throw Error('来源无效')
        if (x.remove) {
          delete feeds[x.name]
          db.set('feeds', feeds)
          return
        }
        if (x.name === '教务处') x.url = schoolFeed
        if (!college(x.url)) throw Error('仅支持电子科大官网的 HTTPS 通知栏目')
        feeds[x.name] = { url: x.url, keywords: x.keywords }
        db.set('feeds', feeds)
        return sync(x.name)
      }
      case 'localQQ': {
        if (!mac) throw Error('此原生功能目前仅支持 macOS')
        const picked = await dialog.showOpenDialog(window, {
          title: '选择本人可读取的 nt_msg.db，群名将从同目录 group_info.db 读取',
          properties: ['openFile'],
          filters: [{ name: 'QQ 群消息库', extensions: ['db'] }],
        })
        return picked.canceled ? null : weq.connect(picked.filePaths[0])
      }
      case 'notices':
        if (!mac) throw Error('此原生功能目前仅支持 macOS')
        if (!systemPreferences.isTrustedAccessibilityClient(true))
          throw Error('请在系统设置中允许 UESTC.do 的辅助功能权限后重试')
        await weq.notices(x)
        return
      case 'directory':
        return weq.directory()
      case 'pairWeQ':
        return weq.pair(x.port, x.credential)
      case 'select':
        weq.select(x.groups, x.days)
        checkQQ()
        return
      case 'disconnect':
        weq.disconnect()

        return
      case 'poll':
        return weq.poll()
      case 'ack':
        db.set('missing', [])
        return
      case 'updatesFolder':
        if (!mac) throw Error('此原生功能目前仅支持 macOS')
        return shell.openPath(bridge.dir)
      case 'update': {
        if (!mac) throw Error('此原生功能目前仅支持 macOS')
        if (
          x &&
          (!URL.canParse(x) ||
            new URL(x).protocol !== 'https:' ||
            new URL(x).username ||
            new URL(x).password ||
            new URL(x).search ||
            new URL(x).hash)
        )
          throw Error('请使用 HTTPS 更新目录，不支持参数或凭据')
        db.set('updateUrl', x)
        await update()
        return bridge.status()
      }
      default:
        throw Error('命令无效')
    }
  })
  await window.loadFile(join(__dirname, 'index.html'))
  weq.start()
  if (process.argv.includes('--school-login')) void launchSchool()
  setInterval(tick, 15000)
  setInterval(() => void academic.sync(), 60000)

  setInterval(() => void refreshFeeds(), 3600000)
  setInterval(() => void update(), 6 * 3600000)
  powerMonitor.on('resume', automation)
  automation()
}
