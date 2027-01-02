import {
  app,
  BrowserWindow,
  ipcMain,
  Menu,
  Tray,
  nativeImage,
  nativeTheme,
  Notification,
  dialog,
  powerMonitor,
  protocol,
  net,
} from 'electron'
import { join } from 'node:path'
import { mkdirSync } from 'node:fs'
import { Component, componentFile } from './component.mjs'
import { Profiles } from './profiles.mjs'
import { VaultError } from './vault/index.mjs'
import { Workspace } from './workspace.mjs'
import { portalCommand } from './portal.mjs'
import { campusMooc } from './learning/campus-links.mjs'
import { mooc } from './learning/course-sync.mjs'
import { Updates } from './updates/runtime.mjs'
import { Interface } from './updates/interface.mjs'
import { stable } from './updates/artifacts.mjs'

const mac = process.platform === 'darwin'
const demo = process.argv.includes('--demo')
if (app.isPackaged && !demo && stable(app.getVersion()))
  protocol.registerSchemesAsPrivileged([
    {
      scheme: 'uestc',
      privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
    },
  ])
if (process.platform === 'win32') app.setAppUserModelId('campus.uestcdo.desktop')
else process.umask(0o077)
app.setName('UESTC.do')
if (!app.isPackaged && process.env.UESTC_TEST_DATA)
  app.setPath('userData', process.env.UESTC_TEST_DATA)
if (demo) {
  const dir = app.getPath('userData') + '-demo'
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  app.setPath('userData', dir)
}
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
  const profiles = new Profiles(root, demo, nativeImage)
  const bridge = new Component(join(root, 'components'), [
    join(__dirname, componentFile),
    ...(app.isPackaged ? [] : [join(app.getAppPath(), '.private', componentFile)]),
  ])
  const icon = nativeImage.createFromPath(join(__dirname, 'icon.png'))
  if (app.dock) app.dock.setIcon(icon)
  const window = new BrowserWindow({
    width: 1160,
    height: 778,
    minWidth: 760,
    minHeight: 535,
    ...(mac
      ? { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 9, y: 18 } }
      : { autoHideMenuBar: true }),
    title: demo ? 'UESTC.do · 体验' : 'UESTC.do',
    icon,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#171819' : '#ffffff',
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
  const send = (text, source, target) => {
    if (!window.isDestroyed()) window.webContents.send('changed', text, source, target)
    if (text) show()
  }
  const alert = (title, body, navigate) => {
    if (!Notification.isSupported()) return false
    const n = new Notification({ title, body, icon })
    n.once('click', () => {
      if (window.isDestroyed()) return
      show()
      navigate?.()
    })
    n.show()
    return true
  }
  const updates = new Updates({
    root: join(root, 'updates'),
    host: app.getVersion(),
    packaged: app.isPackaged,
    demo,
    request: (url, options) => net.fetch(url, options),
    changed: send,
  })
  const renderer = new Interface(updates, window, join(__dirname, 'index.html'), protocol)
  await updates.restore()
  const options = { profiles, window, bridge, demo, send, alert, updates }
  let current = new Workspace(options),
    exiting = false
  nativeTheme.themeSource = current.preferences().theme
  function activate(id) {
    if (id === profiles.id) return
    const old = current
    profiles.use(id)
    try {
      current = new Workspace(options)
    } catch (e) {
      profiles.use(old.id)
      throw e
    }
    old.close()
    nativeTheme.themeSource = current.preferences().theme
    current.start()
    send(null, 'profile')
  }
  ipcMain.handle('portal', portalCommand)
  ipcMain.handle('vault', async (event, operation, input, epoch) => {
    const live = current
    if (
      demo ||
      event.sender !== window.webContents ||
      event.senderFrame !== window.webContents.mainFrame ||
      epoch !== live.epoch ||
      !window.isVisible()
    )
      return { error: '请在当前用户下操作' }
    try {
      const status = await live.vault.command(operation, input)
      return live === current ? { status } : { error: '用户已切换' }
    } catch (err) {
      return { error: err instanceof VaultError ? err.message : '密码库暂时不可用' }
    }
  })
  ipcMain.handle('campus', async (e, name, x, epoch) => {
    if (e.sender !== window.webContents || e.senderFrame !== window.webContents.mainFrame)
      throw Error('请求无效')
    if (name !== 'state' && epoch !== current.epoch) throw Error('用户已切换')
    if (name === 'interfaceReady') return renderer.ready(e.senderFrame.url, x)
    if (name === 'checkUpdates') return updates.check()
    if (name === 'applyUpdate') {
      if (!updates.enabled || !updates.ui.state.pending || updates.ui.state.trying || updates.job)
        throw Error('暂无可载入的更新')
      current.vault.lock()
      setImmediate(() => void renderer.load().catch(() => send(null, 'update')))
      return
    }
    if (!demo) {
      if (name === 'newProfile') return activate(profiles.create(x))
      if (name === 'switchProfile') return activate(x)
      if (name === 'editProfile') {
        profiles.update(x)
        void current.updateAvatar()
        return
      }
      if (name === 'avatar') return profiles.avatars.read(x.id, x.still === true)
      if (name === 'frame') return profiles.avatars.style(profiles.id, x)
      if (name === 'refreshAvatar') return current.updateAvatar(undefined, true)
    }
    const live = current
    const result = await live.invoke(name, x)
    if (live !== current) throw Error('用户已切换')
    if (name === 'preferences') nativeTheme.themeSource = result.theme
    return result
  })
  const tray = demo
    ? null
    : new Tray(
        nativeImage.createFromPath(join(__dirname, 'tray.png')).resize({ width: 18, height: 18 }),
      )
  tray?.setToolTip('UESTC.do')
  tray?.setContextMenu(
    Menu.buildFromTemplate([
      { label: '打开 UESTC.do', click: show },
      {
        label: '新建待办',
        click: () => {
          show()
          send(null, 'new')
        },
      },
      { type: 'separator' },
      { label: '退出', click: () => app.quit() },
    ]),
  )
  tray?.on('double-click', show)
  app.on('before-quit', () => {
    exiting = true
    updates.close()
    current.close()
  })
  app.on('will-quit', () => {
    profiles.close()
    tray?.destroy()
  })
  const openSource = (args) => {
    if (demo) return
    if (args.includes('--school-login'))
      void current
        .invoke('loginAcademic')
        .catch(() => dialog.showErrorBox('教务登录', '无法打开教务窗口，请重试'))
    else if (args.includes('--campus-mooc-login'))
      void current
        .invoke('portal', campusMooc)
        .catch(() => dialog.showErrorBox(campusMooc, '无法打开成电慕课，请重试'))
    else if (args.includes('--mooc-login'))
      void current
        .invoke('portal', mooc)
        .catch(() => dialog.showErrorBox(mooc, '无法打开慕课窗口，请重试'))
  }
  app.on('second-instance', (_event, args) => {
    show()
    openSource(args)
  })
  app.on('activate', show)
  window.on('close', (event) => {
    if (exiting) return
    if (demo) return void app.quit()
    event.preventDefault()
    window.hide()
  })
  window.webContents.on('will-navigate', (e) => e.preventDefault())
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  const lock = () => current.vault.lock()
  powerMonitor.on('lock-screen', lock)
  powerMonitor.on('suspend', lock)
  window.on('hide', lock)
  window.webContents.on('render-process-gone', lock)
  window.once('ready-to-show', show)
  await renderer.load()
  updates.start()
  powerMonitor.on('resume', () => void current.refresh())
  current.start()
  openSource(process.argv)
}
