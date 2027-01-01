import { app, shell, dialog, systemPreferences } from 'electron'
import { join } from 'node:path'
import { copyFileSync, mkdirSync } from 'node:fs'
import { setFirstMonday, scheduleClasses, currentTerm } from './course-cache.mjs'
import { schoolFeed, college } from './sources.mjs'
const mac = process.platform === 'darwin'
export async function integration(workspace, name, x) {
  const { db, window, profiles, school, active, bridge, browser, study, academic, weq } = workspace
  switch (name) {
    case 'models':
      return workspace.organizer.models(x)
    case 'testAI':
      return workspace.organizer.test(x)
    case 'configureAI':
      return workspace.organizer.save(x)
    case 'resetAI':
      return workspace.organizer.reset()
    case 'organize':
      return workspace.organizer.suggest(x)
    case 'applyAI':
      return workspace.organizer.apply(x)
    case 'pairBrowser':
      return browser.pair()
    case 'cancelBrowser':
      return browser.cancel()
    case 'removeBrowser':
      return browser.clear()
    case 'browserFolder': {
      // Chrome binds an unpacked extension to its path. Keep that path stable
      // when the user switches builds or moves the desktop app.
      const source = join(app.isPackaged ? process.resourcesPath : __dirname, 'companion')
      const dest = join(app.getPath('userData'), 'Browser', 'companion')
      mkdirSync(dest, { recursive: true, mode: 0o700 })
      for (const name of [
        'manifest.json',
        'popup.html',
        'popup.js',
        'worker.js',
        'list.js',
        'icon.png',
      ])
        copyFileSync(join(source, name), join(dest, name))
      const problem = await shell.openPath(dest)
      if (problem) throw Error('无法打开扩展目录')
      return
    }
    case 'syncAcademic':
      await academic.sync(true)
      return
    case 'useTerm':
      return typeof x === 'string' ? scheduleClasses(db, x) : scheduleClasses(db, x.key, x.lead)
    case 'semester':
      db.transaction(() => setFirstMonday(db, x.key || currentTerm(db), x.first || x))
      if (!x.key || x.key === currentTerm(db)) void academic.sync(true)
      return
    case 'moocFollow':
      return study.courses.toggle(x)
    case 'moocSync':
      return study.courses.refresh(true)
    case 'portal':
      if (x === '成电教务') return school.send('login')
      return study.open(x)
    case 'clear':
      if (x === '成电教务') {
        academic.reset()
        workspace.schoolEvent = ''
        await school.send('clear')
      }
      await study.clear(x)
      if (!active()) return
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
      return workspace.syncFeed(x.name)
    }
    case 'localQQ': {
      if (!mac) throw Error('此原生功能目前仅支持 macOS')
      const picked = await dialog.showOpenDialog(window, {
        title: '选择本人可读取的 nt_msg.db，群名将从同目录 group_info.db 读取',
        properties: ['openFile'],
        filters: [{ name: 'QQ 群消息库', extensions: ['db'] }],
      })
      if (!active() || picked.canceled) return null
      const groups = await weq.connect(picked.filePaths[0])
      profiles.unbind()
      return groups
    }
    case 'notices':
      if (!mac) throw Error('此原生功能目前仅支持 macOS')
      if (!systemPreferences.isTrustedAccessibilityClient(true))
        throw Error('请在系统设置中允许 UESTC.do 的辅助功能权限后重试')
      await weq.notices(x)
      profiles.unbind()
      return
    case 'directory':
      return weq.directory()
    case 'pairWeQ':
      return weq.pair(x.port, x.credential)
    case 'select':
      weq.select(x.groups, x.days)
      return
    case 'disconnect':
      weq.disconnect()
      profiles.unbind()

      return
    case 'recheck':
      return weq.recheck()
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
      await workspace.update()
      return bridge.status()
    }
    default:
      throw Error('命令无效')
  }
}
