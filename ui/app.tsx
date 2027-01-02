import { createRoot } from 'react-dom/client'
import {
  useState,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  type CSSProperties,
} from 'react'
import {
  CalendarDays,
  SunMedium,
  ListChecks,
  Inbox as Tray,
  GraduationCap,
  Settings2,
  Layers3,
  Sparkles,
  Search,
  Plus,
  Check,
  UserRoundPlus,
  ChevronRight,
  ArrowRight,
  ClipboardPen,
} from 'lucide-react'
import type { AppState, View, Task, Setting, Run, CalendarTarget, Notice } from './types'
import {
  Campus,
  useCampus,
  isActive,
  isCandidate,
  matches,
  ordered,
  eventTitle,
  relative,
  rank,
  shortcut,
  clock,
  errorText,
} from './model'
import { canOrganize } from '../src/ai/batches.mjs'
import { date, when } from '../src/dates.mjs'
import { Modal, Popup, MenuItem, Spinner, Empty } from './components/controls'
import { MessageStack, useMessages } from './components/Messages'
import { Avatar } from './components/Avatar'
import { Editor } from './components/Editor'
import { Reminders } from './components/Reminders'
import { DeadlineIsland } from './components/DeadlineIsland'
import { Today } from './agenda/Today'
import { Tasks } from './agenda/Tasks'
import { Inbox } from './agenda/Inbox'
import { Courses } from './agenda/Courses'
import { Calendar } from './calendar/Calendar'
import { colorCourses } from './calendar/colors'
import { Settings } from './settings/Settings'
import { Organize } from './agenda/Organize'
import './styles/base.css'
import './styles/themes.css'
import './styles/agenda.css'
import './styles/calendar.css'
import './styles/courses.css'
import './styles/mooc.css'
import './styles/grades.css'

import './styles/forms.css'
import './styles/attention.css'

const pages: [View, typeof ListChecks, () => React.JSX.Element][] = [
  ['今天', SunMedium, Today],
  ['待办', ListChecks, Tasks],
  ['收件箱', Tray, Inbox],
  ['日历', CalendarDays, Calendar],
  ['课表', GraduationCap, Courses],
]
type Overlay =
  | { kind: 'settings'; tab: Setting; create?: boolean }
  | { kind: 'search' }
  | { kind: 'edit'; task: Partial<Task> }
  | { kind: 'AI'; ids: string[] }
  | { kind: 'reminders'; ids: string[] }
const activeWindow = () => document.hasFocus()
function Rail({ addUser }: { addUser: () => void }) {
  const { view, goto, s, settings, run, organize } = useCampus()
  const [menu, open] = useState<HTMLElement>(null)
  const user = s.profiles.find((p) => p.id === s.profile)
  const inbox = s.tasks.filter((t) => t.state === 'inbox').length
  return (
    <nav className="rail" aria-label="导航">
      <button
        className="account"
        title={user.name}
        aria-label="切换用户"
        onClick={(e) => {
          if (!s.demo) open(menu ? null : e.currentTarget)
        }}
      >
        <Avatar user={user} />
      </button>
      {menu && (
        <Popup anchor={menu} align="rail" onClose={() => open(null)} width={228}>
          <div className="menu-title">账户</div>
          {s.profiles.map((p) => (
            <button
              key={p.id}
              className="account-choice"
              onClick={() => {
                open(null)
                if (p.id !== s.profile) run('switchProfile', p.id)
                else settings('账户')
              }}
            >
              <Avatar user={p} />
              <div>
                <strong>{p.name}</strong>
                <small>{p.qq ? 'QQ ' + p.qq : '本机用户'}</small>
              </div>
              {p.id === s.profile && <Check />}
            </button>
          ))}
          <hr />
          <MenuItem
            icon={<UserRoundPlus />}
            onClick={() => {
              open(null)
              addUser()
            }}
          >
            添加用户
          </MenuItem>
        </Popup>
      )}
      <div className="rail-main">
        <i
          className="rail-marker"
          style={{ '--i': pages.findIndex((p) => p[0] === view) } as CSSProperties}
        />
        {pages.map(([name, Icon], i) => (
          <button
            type="button"
            aria-label={name}
            className="nav-button"
            key={name}
            data-tip={name + '  ' + shortcut(s.platform === 'darwin') + (i + 1)}
            aria-current={view === name ? 'page' : undefined}
            onClick={() => goto(name, name === '今天' ? date() : undefined)}
          >
            <Icon />
            {name === '收件箱' && inbox > 0 && <b>{inbox > 99 ? '99+' : inbox}</b>}
          </button>
        ))}
      </div>
      <div className="grow" />
      <div className="rail-bottom">
        <button
          className="nav-button"
          data-tip="智能整理"
          aria-label="智能整理"
          onClick={() => organize()}
        >
          <Sparkles />
        </button>
        {!s.demo && (
          <button
            className="nav-button"
            data-tip="数据源"
            aria-label="数据源"
            onClick={() => settings('成电教务')}
          >
            <Layers3 />
            {(s.academic.expired || s.academic.verification) && <i />}
          </button>
        )}
        <button className="nav-button" data-tip="设置" aria-label="设置" onClick={() => settings()}>
          <Settings2 />
        </button>
      </div>
    </nav>
  )
}
function SearchDialog({ onClose }: { onClose: () => void }) {
  const { s, goto, edit, settings, events } = useCampus()
  const [query, update] = useState(''),
    [selected, focus] = useState(0)
  const list = useRef<HTMLDivElement>(null)
  const commands = [
    { title: '添加待办', icon: Plus, action: () => edit() },
    ...pages.map(([title, icon]) => ({ title, icon, action: () => goto(title) })),
    { title: '设置', icon: Settings2, action: () => settings() },
  ].filter((x) => x.title.includes(query.trim()))
  const unique = Array.from(new Map([...s.tasks, ...events].map((t) => [t.id, t])).values())
  const rows = unique
    .filter((t) => t.state !== 'dismissed' && matches(t, query))
    .sort((a, b) => Number(isActive(s, b)) - Number(isActive(s, a)) || rank(s, a, b))
    .slice(0, query ? 35 : 4)
  const items = [
    ...commands,
    ...rows.map((t) => ({
      title: eventTitle(t),
      icon: ClipboardPen,
      info: [t.course, relative(t.due), clock(t.due)].filter(Boolean).join(' · '),
      action: () => edit(t),
    })),
  ]
  useLayoutEffect(() => {
    list.current?.children[selected]?.scrollIntoView({ block: 'nearest' })
  }, [selected])
  return (
    <Modal label="搜索" onClose={onClose} className="search-dialog">
      <div className="search-input">
        <Search />
        <input
          data-focus
          aria-label="搜索"
          value={query}
          placeholder="搜索课程、待办或操作"
          onChange={(e) => {
            update(e.target.value)
            focus(0)
          }}
          onKeyDown={(e) => {
            if (['ArrowDown', 'ArrowUp'].includes(e.key) && items.length) {
              e.preventDefault()
              focus((selected + items.length + (e.key === 'ArrowUp' ? -1 : 1)) % items.length)
            }
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              if (items[selected]) items[selected].action()
              else if (query.trim()) edit({ title: query.trim() })
            }
          }}
        />
        <button onClick={onClose}>
          <kbd>Esc</kbd>
        </button>
      </div>
      <div className="main-scroll" ref={list}>
        {items.map(({ title, icon: Icon, action, ...item }, i) => (
          <button
            key={i}
            className={i === selected ? 'active' : ''}
            onClick={action}
            onPointerMove={() => focus(i)}
          >
            <Icon />
            <strong>{title}</strong>
            <span>{'info' in item && String(item.info)}</span>
            <ChevronRight />
          </button>
        ))}
        {!items.length && (
          <button onClick={() => edit({ title: query })}>
            <Plus />
            <strong>新建「{query}」</strong>
            <ArrowRight />
          </button>
        )}
      </div>
    </Modal>
  )
}
function App() {
  const [s, set] = useState<AppState>(null)
  const [view, page] = useState<View>('今天'),
    [day, pick] = useState(date()),
    [calendarTarget, locate] = useState<CalendarTarget>(null),
    [now, tick] = useState(when())
  const [notice, receive] = useState<Notice>(null)
  const [overlay, show] = useState<Overlay>(null),
    [problem, fail] = useState('')
  const messages = useMessages()
  const { notify, clear, dismiss, canUndo } = messages
  const number = useRef(0),
    epoch = useRef('')
  useEffect(() => {
    if (s?.updates?.ui && location.protocol === 'uestc:')
      void window.campus.invoke('interfaceReady', s.updates.ui).catch(() => {})
  }, [s?.updates?.ui])
  const refresh = useCallback(async () => {
    const seq = ++number.current
    try {
      const data = (await window.campus.invoke('state')) as AppState
      if (seq !== number.current) return
      if (epoch.current && epoch.current !== data.epoch) {
        page('今天')
        locate(null)
        receive(null)
        pick(date())
        show(null)
        clear()
      }
      epoch.current = data.epoch
      set(colorCourses(data))
      fail('')
      tick(when())
    } catch (e) {
      if (seq === number.current && !epoch.current) fail(errorText(e))
    }
  }, [clear])
  const actionId = useRef(0)
  const perform: Run = useCallback(
    async (name, x, message, undo = false) => {
      try {
        const mutation = undo || ['undo', 'bulk', 'save', 'action', 'merge'].includes(name)
        const id = mutation ? ++actionId.current : actionId.current
        if (mutation) dismiss('undo')
        const request = window.campus.invoke(name, x)
        const checking =
          name === 'action' &&
          x?.op === 'done' &&
          !matchMedia('(prefers-reduced-motion: reduce)').matches
        const [result] = await Promise.all([
          request,
          checking && new Promise((r) => setTimeout(r, 195)),
        ])
        if (
          ![
            'grades',
            'courseCatalog',
            'applyUpdate',
            'gradeDetail',
            'gradeWeights',
            'models',
            'testAI',
            'directory',
            'pairBrowser',
            'analyze',
            'cancelBrowser',
            'browserFolder',
            'open',
          ].includes(name)
        )
          await refresh()
        if (message && id === actionId.current) notify(message, undo ? 'undo' : 'success')
        return result
      } catch (e) {
        if (!['用户已切换', '连接已取消'].includes(errorText(e))) notify(errorText(e), 'error')
        throw e
      }
    },
    [refresh, notify, dismiss],
  )
  // UI buttons can fire and forget. The same promise still rejects for awaiting forms.
  const run: Run = useCallback(
    (...args) => {
      const job = perform(...args)
      void job.catch(() => {})
      return job
    },
    [perform],
  )
  const undo = useCallback(() => {
    if (canUndo) void run('undo', null, '已撤销')
  }, [canUndo, run])
  const promptLogin = useCallback(
    (site: string, direct = false, verification = false) => {
      const profile = epoch.current
      const open = () => {
        if (profile === epoch.current)
          void run(site === '成电教务' ? 'loginAcademic' : 'portal', site)
      }
      if (direct) open()
      else if (verification) notify('教务需要浏览器验证', 'error', { label: '继续验证', run: open })
      else notify(site + '需要重新登录', 'error', { label: '登录', run: open })
    },
    [run, notify],
  )
  const edit = useCallback((task: Partial<Task> = {}) => show({ kind: 'edit', task }), [])
  const settings = useCallback(
    (tab: Setting = '通用') => show({ kind: 'settings', tab: s?.demo ? '通用' : tab }),
    [s?.demo],
  )
  const close = () => show(null)
  const goto = useCallback((v: View, next?: string | CalendarTarget) => {
    show(null)
    page(v)
    locate(v === '日历' && typeof next === 'object' ? next : null)
    if (next) pick(typeof next === 'string' ? next : next.at.slice(0, 10))
    else if (v === '今天') pick(date())
  }, [])
  const search = useCallback(() => show({ kind: 'search' }), [])
  const organize = (ids?: string[]) => {
    const tasks = s.tasks
      .filter(canOrganize)
      .sort((a, b) => Number(b.state === 'inbox') - Number(a.state === 'inbox') || rank(s, a, b))
    show({ kind: 'AI', ids: ids || tasks.map((t) => t.id) })
  }
  useEffect(() => {
    void refresh()
    const off = window.campus.on((text, source, target) => {
      if (target?.kind === 'login') {
        if (target.epoch === epoch.current)
          promptLogin(target.site, source === 'notification', target.verification)
      } else if (source === 'notification' && target) void refresh().then(() => receive(target))
      else if (text) edit({ title: text.split(/\n|。/)[0].slice(0, 72), notes: text, source })
      else if (source === 'new') edit()
      else void refresh()
    })
    const time = setInterval(() => {
      if (activeWindow()) void refresh()
    }, 60000)
    window.addEventListener('focus', refresh)
    return () => {
      clearInterval(time)
      off()
      window.removeEventListener('focus', refresh)
    }
  }, [refresh, edit, promptLogin])
  // Never dismiss an unsaved editor when the user opens a system notification.
  useEffect(() => {
    if (!s || overlay || !notice) return
    receive(null)
    if (notice.epoch !== s.epoch) return
    if (notice.kind === 'reminders') show({ kind: 'reminders', ids: notice.ids })
    else if (notice.kind === 'settings') settings(notice.tab)
    else goto(notice.kind === 'inbox' ? '收件箱' : '今天')
  }, [s, notice, overlay, settings, goto])
  useEffect(() => {
    const keyboard = (e: KeyboardEvent) => {
      if (e.defaultPrevented || !s) return
      const cmd = e.metaKey || e.ctrlKey,
        key = e.key.toLowerCase()
      if (!cmd || overlay) return
      if (key === 'n') edit(view === '日历' ? { due: day } : {})
      else if (key === 'f' && document.getElementById('page-filter'))
        document.querySelector<HTMLInputElement>('#page-filter')?.select()
      else if (key === 'k' || key === 'f') search()
      else if (key === ',') settings()
      else if (
        key === 'z' &&
        !e.shiftKey &&
        canUndo &&
        !(e.target as HTMLElement)?.closest?.('input, textarea, [contenteditable]')
      )
        undo()
      else if (/^[1-5]$/.test(key)) goto(pages[Number(key) - 1][0])
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', keyboard)
    return () => window.removeEventListener('keydown', keyboard)
  }, [overlay, s, edit, canUndo, undo, view, day])
  useLayoutEffect(() => {
    if (!s) return
    document.documentElement.dataset.theme = s.preferences.theme
    document.documentElement.dataset.palette = s.preferences.palette || 'campus'
    document.documentElement.dataset.platform = s.platform
    document.documentElement.toggleAttribute('data-continuous', s.continuousCorners)
  }, [s?.preferences.theme, s?.preferences.palette, s?.platform, s?.continuousCorners])
  const events = useMemo(
    () =>
      s
        ? [...s.tasks, ...s.lessons]
            .filter((t) => t.due && !isCandidate(t) && t.state !== 'cancelled')
            .sort(ordered)
        : [],
    [s],
  )
  const byId = useMemo(
    () => new Map<string, Task>([...(s?.tasks || []), ...events].map((t) => [t.id, t])),
    [s, events],
  )
  if (!s)
    return problem ? (
      <Empty
        action={
          <button className="plain" onClick={refresh}>
            重试
          </button>
        }
      >
        {problem}
      </Empty>
    ) : (
      <div className="loading">
        <Spinner />
      </div>
    )
  const Page = pages.find((p) => p[0] === view)[2]
  return (
    <Campus.Provider
      value={{
        s,
        run,
        view,
        now,
        events,
        byId,
        day,
        pick,
        edit,
        goto,
        calendarTarget,
        settings,
        notify,
        promptLogin,
        organize,
        search,
      }}
    >
      <div className="shell" key={s.epoch}>
        <Rail addUser={() => show({ kind: 'settings', tab: '账户', create: true })} />
        <Page key={view} />
      </div>
      {!overlay && <DeadlineIsland open={(ids) => show({ kind: 'reminders', ids })} />}
      {overlay?.kind === 'reminders' && <Reminders ids={overlay.ids} onClose={close} />}
      {overlay?.kind === 'search' && <SearchDialog onClose={close} />}
      {overlay?.kind === 'edit' && (
        <Editor key={overlay.task.id || 'create'} initial={overlay.task} onClose={close} />
      )}
      {overlay?.kind === 'settings' && (
        <Settings key={overlay.tab} initial={overlay.tab} create={overlay.create} onClose={close} />
      )}
      {overlay?.kind === 'AI' && <Organize ids={overlay.ids} onClose={close} />}
      <MessageStack messages={messages} undo={undo} overlay={overlay} />
    </Campus.Provider>
  )
}
createRoot(document.getElementById('root')).render(<App />)
