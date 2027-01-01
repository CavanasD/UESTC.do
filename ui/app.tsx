import { useEffect, useState, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowRight,
  ArrowUpRight,
  Bell,
  CalendarDays,
  CalendarPlus,
  CalendarRange,
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronsUpDown,
  ClipboardPaste,
  Clock3,
  FileDown,
  GraduationCap,
  Inbox,
  Layers3,
  Link2,
  Plus,
  Search,
  SquareCheckBig,
  Sun,
  Trash2,
  X,
} from 'lucide-react'
import { date, stamp, shift, cn, dow, extract, defaults, when } from '../src/dates.mjs'
import { examStatus, examTypes } from '../src/exams.mjs'
import { Sources } from './sources'
import { Ginkgo } from './art'
import type { AppState, Task, Run } from './types'
import './style.css'
const labels = {
  今天: Sun,
  全部待办: SquareCheckBig,
  收件箱: Inbox,
  日历: CalendarDays,
  课程: GraduationCap,
  数据源: Layers3,
}
const kinds = Object.keys(defaults)
const color = { 课程: 'blue', 考试: 'red', 选课: 'amber', 待办: 'green', 通知: 'gray' }
const timers = [
  [0, '准时'],
  [10, '10 分钟'],
  [15, '15 分钟'],
  [30, '30 分钟'],
  [60, '1 小时'],
  [90, '90 分钟'],
  [120, '2 小时'],
  [1440, '1 天'],
  [4320, '3 天'],
  [10080, '7 天'],
] as const
const dayOf = (t: Task) => t.due.slice(0, 10)
const byTime = (a: Task, b: Task) => (a.due || 'z').localeCompare(b.due || 'z')
function short(d: string) {
  return d ? Number(d.slice(5, 7)) + '月' + Number(d.slice(8, 10)) + '日' : ''
}
function dayLabel(d: string) {
  if (!d) return '未定时间'
  if (d === date()) return '今天'
  if (d === shift(date(), 1)) return '明天'
  return short(d)
}
function week(d: string) {
  return cn[dow(d) - 1]
}
function draft(day = '', kind = '待办', course = ''): Task {
  return {
    title: '',
    state: 'open',
    source: '手动添加',
    due: day,
    kind,
    reminders: defaults[kind],
    course,
    place: '',
    notes: '',
    link: '',
    id: '',
    created: 0,
  }
}
function Dialog({ close, children }: { close: () => void; children: any }) {
  return (
    <div
      className="shade"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <section className="dialog" role="dialog" aria-modal="true">
        <button className="icon closer" aria-label="关闭" onClick={close}>
          <X />
        </button>
        {children}
      </section>
    </div>
  )
}
function Editor({
  initial,
  all,
  run,
  close,
}: {
  initial: Task
  all: Task[]
  run: Run
  close: () => void
}) {
  const [count, setCount] = useState(16),
    [every, setEvery] = useState(0),
    [series, setSeries] = useState(false),
    [v, set] = useState(initial),
    [target, choose] = useState(''),
    [del, confirm] = useState(false)
  const inbox = initial.state === 'inbox'
  function patch(o: Partial<Task>) {
    set((prev) => ({ ...prev, ...o }))
  }
  const choices = all
    .filter((t) => t.state === 'open')
    .sort((a, b) => Number(b.course === v.course) - Number(a.course === v.course))
  const chosen = choices.find((t) => t.id === target)
  async function submit(e) {
    e.preventDefault()
    if (!v.id && v.kind === '课程' && every)
      await run('repeat', { data: v, count, every }, '已添加 ' + count + ' 次课')
    else if (target) await run('merge', { id: v.id, target, data: v }, '已更新原待办并重新排期')
    else
      await run(
        'save',
        { data: v, accept: inbox, source: v.source },
        inbox ? '已加入日程' : '已保存',
      )
    close()
  }
  return (
    <Dialog close={close}>
      <h2>{inbox ? '确认事项' : v.id ? '编辑事项' : '新建待办'}</h2>
      <form onSubmit={submit}>
        {v.source !== '手动添加' && (
          <div className="origin">
            {v.source}
            {v.link && (
              <button type="button" className="link" onClick={() => run('open', v.link)}>
                打开来源 <ArrowUpRight />
              </button>
            )}
          </div>
        )}
        {inbox && choices.length > 0 && (
          <label>
            处理方式
            <select value={target} onChange={(e) => choose(e.target.value)}>
              <option value="">新增一条事项</option>
              {choices.map((c) => (
                <option key={c.id} value={c.id}>
                  更新 · {c.title}
                </option>
              ))}
            </select>
          </label>
        )}
        {chosen && (
          <p className="hint">
            将保留原标题和提醒偏好。原时间为 {chosen.due.replace('T', ' ') || '未设置'}
            ，请确认新时间。
          </p>
        )}
        {!chosen && (
          <>
            <input
              autoFocus
              required
              maxLength={120}
              className="titleinput"
              aria-label="标题"
              value={v.title}
              onChange={(e) => patch({ title: e.target.value })}
              placeholder="准备做什么？"
            />
            <div className="segments">
              {kinds.map((k) => (
                <button
                  type="button"
                  key={k}
                  className={k === v.kind ? 'active' : ''}
                  onClick={() => patch({ kind: k, reminders: defaults[k] })}
                >
                  {k}
                </button>
              ))}
            </div>
          </>
        )}
        <div className="pair">
          <label>
            日期
            <input
              type="date"
              value={dayOf(v)}
              onChange={(e) =>
                patch({ due: e.target.value ? e.target.value + v.due.slice(10) : '' })
              }
            />
          </label>
          <label>
            时间 · 北京时间
            <input
              type="time"
              value={v.due.slice(11)}
              onChange={(e) =>
                patch({
                  due: e.target.value ? (dayOf(v) || date()) + 'T' + e.target.value : dayOf(v),
                })
              }
            />
          </label>
        </div>
        {!v.id && v.kind === '课程' && (
          <div className="pair">
            <label>
              从首课日期开始
              <select value={every} onChange={(e) => setEvery(+e.target.value)}>
                <option value={0}>仅一次</option>
                <option value={1}>每周</option>
                <option value={2}>隔周（单周或双周）</option>
              </select>
            </label>
            {every > 0 && (
              <label>
                上课次数
                <input
                  type="number"
                  min={2}
                  max={26}
                  required
                  value={count}
                  onChange={(e) => setCount(+e.target.value)}
                />
              </label>
            )}
          </div>
        )}
        {!chosen && v.due.length === 16 && (
          <>
            <div className="caption">提前提醒</div>
            <div className="pills">
              {timers.map(([n, label]) => (
                <button
                  key={n}
                  type="button"
                  className={v.reminders.includes(n) ? 'active' : ''}
                  onClick={() =>
                    patch({
                      reminders: v.reminders.includes(n)
                        ? v.reminders.filter((m) => m !== n)
                        : [...v.reminders, n],
                    })
                  }
                >
                  {label}
                </button>
              ))}
            </div>
          </>
        )}
        {v.due.length !== 16 && <p className="hint">设置具体时间后可开启系统提醒。</p>}
        <div className="pair">
          {!chosen && (
            <label>
              课程或分类
              <input
                value={v.course}
                list="course"
                onChange={(e) => patch({ course: e.target.value })}
                placeholder="选填"
              />
              <datalist id="course">
                {[...new Set(all.map((t) => t.course).filter(Boolean))].map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </datalist>
            </label>
          )}
          <label>
            地点
            <input
              value={v.place}
              onChange={(e) => patch({ place: e.target.value })}
              placeholder="校区、教室或线上"
            />
          </label>
        </div>
        <label>
          链接
          <input
            type="url"
            value={v.link}
            onChange={(e) => patch({ link: e.target.value })}
            placeholder="https://"
          />
        </label>
        <label>
          备注与原文
          <textarea value={v.notes} rows={3} onChange={(e) => patch({ notes: e.target.value })} />
        </label>
        {del && v.series && v.state === 'open' && (
          <label className="series">
            <input type="checkbox" checked={series} onChange={(e) => setSeries(e.target.checked)} />
            同时删除这个系列后续未完成的课程
          </label>
        )}
        <footer>
          {v.id && (
            <button
              type="button"
              className="danger"
              onClick={async () => {
                if (!del) {
                  confirm(true)
                  return
                }
                await run('action', { id: v.id, op: series ? 'series' : 'delete' }, '已删除')
                close()
              }}
            >
              <Trash2 />
              {del ? '确认删除' : inbox ? '忽略' : '删除'}
            </button>
          )}
          <i />
          <button type="button" className="plain" onClick={close}>
            取消
          </button>
          <button className="primary" type="submit">
            {target ? '确认更新' : inbox ? '加入日程' : '保存'}
          </button>
        </footer>
      </form>
    </Dialog>
  )
}
function Paste({ close, parse }: { close: () => void; parse: (s: string) => void }) {
  const [s, write] = useState('')
  return (
    <Dialog close={close}>
      <h2>从通知创建待办</h2>
      <p>粘贴 QQ 群消息或课程平台的通知，在本机识别日期与时间。</p>
      <textarea
        autoFocus
        rows={7}
        value={s}
        onChange={(e) => write(e.target.value)}
        placeholder="例如，实验三报告请在本周五晚上十点前提交到学习通。"
      />
      <footer>
        <i />
        <button className="primary" disabled={!s.trim()} onClick={() => parse(s)}>
          识别并核对 <ArrowRight />
        </button>
      </footer>
    </Dialog>
  )
}
function App() {
  const [tab, chooseTab] = useState('QQ 群聊'),
    [s, setState] = useState<AppState>(),
    [page, nav] = useState('今天'),
    [d, setDay] = useState(date()),
    [edit, setEdit] = useState<Task>(),
    [paste, setPaste] = useState(false),
    [toast, tell] = useState(''),
    [search, query] = useState(''),
    [filter, pick] = useState('进行中'),
    [examFilter, setExamFilter] = useState(''),
    [course, focus] = useState(''),
    [now, clock] = useState(Date.now())
  const timer = useRef<any>(undefined),
    main = useRef<HTMLElement>(null)
  function message(m: string) {
    clearTimeout(timer.current)
    tell(m)
    timer.current = setTimeout(() => tell(''), 3800)
  }
  const reload = () => window.campus.invoke('state').then(setState)
  const run: Run = async (name, input, msg) => {
    try {
      const result = await window.campus.invoke(name, input)
      if (msg) message(msg)
      await reload()
      return result
    } catch (e) {
      message(e.message.split('Error: ').at(-1))
      await reload()
      throw e
    }
  }
  function parse(text: string, origin = '粘贴导入') {
    const data = extract(text) || { title: text.slice(0, 60), notes: text, kind: '待办' }
    setPaste(false)
    setEdit({ ...draft('', data.kind), ...data, source: origin })
  }
  function go(p: string, tab = 'QQ 群聊') {
    nav(p)
    chooseTab(tab)
    if (p === '今天') setDay(date())
    pick('进行中')
    setExamFilter('')
    query('')
    focus('')
    main.current?.scrollTo(0, 0)
  }
  useEffect(() => {
    reload()
    const unsub = window.campus.on((text, source) => {
      reload()
      if (text) parse(text, source)
      if (source === 'new') setEdit(draft(date()))
    })
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setEdit(undefined)
        setPaste(false)
      }
      if ((e.metaKey || e.ctrlKey) && e.key === 'n') {
        e.preventDefault()
        setEdit(draft(date()))
      }
    }
    const every = setInterval(() => clock(Date.now()), 30000)
    window.addEventListener('keydown', key)
    return () => {
      unsub()
      clearInterval(every)
      window.removeEventListener('keydown', key)
    }
  }, [])
  const today = date(now)
  useEffect(() => {
    setDay(today)
  }, [today])
  if (!s) return null
  const at = when(now)
  const status = (t: Task) => examStatus(t, at)
  const tasks = s.tasks,
    open = tasks.filter((t) => t.state === 'open' && status(t) !== '已结束').sort(byTime),
    inbox = tasks.filter((t) => t.state === 'inbox'),
    done = tasks.filter((t) => t.state === 'done').sort(byTime)
  const todayOpen = open.filter((t) => dayOf(t) === today)
  const list = open.filter((t) => dayOf(t) === d),
    finished = done.filter((t) => dayOf(t) === d)
  const old = open.filter((t) => t.due && dayOf(t) < today && !['课程', '考试'].includes(t.kind))
  const next = open.filter((t) => dayOf(t) > today).slice(0, 4)
  const pending = list.filter((t) => !['课程', '考试'].includes(t.kind))
  const schedule = list.filter((t) => ['课程', '考试'].includes(t.kind))
  const groups = [
    ...new Set(
      [
        ...tasks.map((t) => t.course || (t.kind === '课程' ? t.title : '')),
        ...s.weq.groups.map((g) => g.course),
      ].filter(Boolean),
    ),
  ]
  const nextClass = open.find(
    (t) => ['考试', '课程'].includes(t.kind) && t.due && stamp(t.due) >= now,
  )
  const newItem = (kind = '待办') =>
    setEdit(draft(['今天', '日历'].includes(page) ? d : today, kind, course))
  const num = { 今天: todayOpen.length, 收件箱: inbox.length, 全部待办: open.length }
  const navigation = Object.keys(labels)
  const weekStart = shift(d, 1 - dow(d))
  const semester = s.semester
    ? Math.floor((stamp(weekStart) - stamp(s.semester)) / 604800000) + 1
    : 0
  async function action(id: string, op: string, msg?: string) {
    await run('action', { id, op }, msg)
  }
  const row = (t: Task) => {
    const finished = t.state === 'done',
      review = t.state === 'inbox',
      ended = status(t) === '已结束',
      exam = t.kind === '考试',
      showRange = exam && t.examEnd && page === '全部待办',
      late = !exam && t.due && (t.due.length > 10 ? stamp(t.due) < now : dayOf(t) < today)
    return (
      <div key={t.id} className={'task ' + (ended ? 'ended' : finished ? 'done' : '')}>
        {ended ? (
          <Clock3 />
        ) : review ? (
          <span className={'badge ' + (t.change ? 'amber' : 'green')}>
            {t.change ? '变更' : t.kind}
          </span>
        ) : (
          <button
            className={'circle ' + color[t.kind]}
            aria-label={finished ? '恢复' : '完成'}
            onClick={() =>
              action(
                t.id,
                finished ? 'open' : 'done',
                finished ? '已恢复' : '已完成，后续提醒已取消',
              )
            }
          >
            <Check />
          </button>
        )}
        <button className="grow" onClick={() => setEdit(t)}>
          <strong>{t.title}</strong>
          <small>
            {[
              exam && t.title.includes(t.course) ? '' : t.course,
              t.place,
              t.seat && '座位 ' + t.seat,
              t.source,
            ]
              .filter(Boolean)
              .join('  ·  ')}
          </small>
        </button>
        {!review && (
          <span
            className={
              'badge ' + (ended ? 'gray' : t.examType === '期中考试' ? 'amber' : color[t.kind])
            }
          >
            {t.examType?.replace(/考试$/, '') || t.kind}
          </span>
        )}
        <button className={'time ' + (late && !finished ? 'late' : '')} onClick={() => setEdit(t)}>
          {(page === '今天' && dayOf(t) === d && t.due.length > 10
            ? ''
            : dayLabel(dayOf(t)) + ' ') + t.due.slice(11)}
          {showRange ? '–' + t.examEnd.slice(11) : ''}
        </button>
        {t.link && (
          <button className="icon" title="打开来源" onClick={() => run('open', t.link)}>
            <ArrowUpRight />
          </button>
        )}
        {review ? (
          <button className="plain" onClick={() => setEdit(t)}>
            核对
          </button>
        ) : (
          !finished &&
          !ended && (
            <button
              className="icon later"
              title="10 分钟后提醒"
              onClick={() => action(t.id, 'later', '将在 10 分钟后提醒')}
            >
              <Clock3 />
            </button>
          )
        )}
      </div>
    )
  }
  function section(title: string, items: Task[], extra?: any) {
    return items.length || extra ? (
      <div className="section">
        <h3>
          {title} <em>{items.length}</em>
          <i />
          {extra}
        </h3>
        {items.map(row)}
      </div>
    ) : null
  }
  const empty = (title: string, hint: string, label: string, onClick: () => void) => (
    <div className="empty">
      <div className="emptyicon">
        <SquareCheckBig />
      </div>
      <h3>{title}</h3>
      <p>{hint}</p>
      <button className="plain" onClick={onClick}>
        {label} <ArrowRight />
      </button>
    </div>
  )
  const strip = (
    <div className="days">
      {Array.from({ length: 7 }, (_, i) => {
        const key = shift(weekStart, i)
        return (
          <button
            key={key}
            className={key === d ? 'active' : key === today ? 'current' : ''}
            onClick={() => setDay(key)}
          >
            <small>周{week(key)}</small>
            <b>{Number(key.slice(-2))}</b>
            <span>{open.some((t) => dayOf(t) === key) ? '•' : ''}</span>
          </button>
        )
      })}
    </div>
  )
  const top = (
    <div className="daynav">
      <b>
        {d.slice(0, 4)} 年 {Number(d.slice(5, 7))} 月
      </b>
      {semester > 0 && semester < 30 && <small>第 {semester} 教学周</small>}
      <i />
      <button className="icon" onClick={() => setDay(shift(d, -7))}>
        <ChevronLeft />
      </button>
      <button className="link" onClick={() => setDay(today)}>
        本周
      </button>
      <button className="icon" onClick={() => setDay(shift(d, 7))}>
        <ChevronRight />
      </button>
    </div>
  )
  const progress = Math.round((finished.length / (list.length + finished.length || 1)) * 100)
  const matches = (t: Task) =>
    [t.title, t.course, t.place, t.notes, t.source, t.examType]
      .join(' ')
      .toLowerCase()
      .includes(search.trim().toLowerCase())
  const filtered = (filter === '已完成' ? done : open).filter(
    (t) => (filter === '已完成' || filter === '进行中' || t.kind === filter) && matches(t),
  )
  const exams = tasks
    .filter((t) => t.kind === '考试' && t.state !== 'inbox' && matches(t))
    .sort(byTime)
  const thisTerm = (t: Task) => !s.semester || !t.examTerm || t.examTerm === s.semester
  const byExamType = (type: string) =>
    exams.filter((t) => thisTerm(t) && (!type || t.examType === type))
  const finals = byExamType('期末考试')
  const examList = byExamType(examFilter)
  const otherTerms = exams.filter((t) => !thisTerm(t) && (!examFilter || t.examType === examFilter))
  const examGroups = ['待考', '考试中', '时间待定', '已完成', '已结束']
  const counts = (list: Task[]) =>
    examGroups
      .flatMap((label) => {
        const n = list.filter((t) => status(t) === label).length
        return n || label === '待考' ? [label + ' ' + n + ' 场'] : []
      })
      .join(' · ')
  const month = d.slice(0, 7) + '-01'
  const moveMonth = (i: number) =>
    setDay(date(Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1 + i, 1)))
  return (
    <>
      {s.platform === 'darwin' && <div className="drag" />}
      <aside>
        <div className="brand">
          <img src="logo.svg" />
          UESTC<span>.do</span>
        </div>
        <button className="primary wide" onClick={() => newItem()}>
          <Plus /> 新建待办 <i />
          <kbd>{s.platform === 'darwin' ? '⌘ N' : 'Ctrl N'}</kbd>
        </button>
        <nav>
          {navigation.map((p) => {
            const Icon = labels[p]
            return (
              <button key={p} onClick={() => go(p)} className={page === p ? 'active' : ''}>
                <Icon />
                {p}
                <i />
                {num[p] > 0 && <em>{num[p]}</em>}
              </button>
            )
          })}
        </nav>
        <div className="spacer" />
        <button className="minor" onClick={() => setPaste(true)}>
          <ClipboardPaste /> 粘贴通知
        </button>
        <button
          className="minor"
          onClick={async () => {
            const n = await run('ics')
            if (n != null) message('导入了 ' + n + ' 条日程')
          }}
        >
          <FileDown /> 导入课表 <small>.ics</small>
        </button>
        <button
          className="school"
          onClick={async () => {
            await run('demo')
            go('今天')
          }}
        >
          <div className="cap">
            <GraduationCap />
          </div>
          <div>
            <b>{s.demo ? '示例空间' : '电子科技大学'}</b>
            <small>{s.demo ? '退出示例' : '体验示例'}</small>
          </div>
          <i />
          <ChevronsUpDown />
        </button>
      </aside>
      <main ref={main}>
        <div className="wrap">
          {s.demo && (
            <div className="example">
              示例空间 · 以下数据仅用于体验，退出即清空
              <i />
              <button
                className="link"
                onClick={async () => {
                  await run('demo')
                  go('今天')
                }}
              >
                返回个人空间
              </button>
            </div>
          )}
          <header>
            <h1>{page === '今天' && today !== d ? dayLabel(d) : page}</h1>
            {page === '今天' && (
              <p>
                {short(d)} · 星期{week(d)}
              </p>
            )}
            <i />
            {page !== '数据源' && (
              <>
                <button
                  className="icon"
                  title="搜索全部待办"
                  onClick={() => {
                    go('全部待办')
                    setTimeout(
                      () => document.querySelector<HTMLInputElement>('#search')?.focus(),
                      0,
                    )
                  }}
                >
                  <Search />
                </button>
                <button className="icon inbox" title="收件箱" onClick={() => go('收件箱')}>
                  <Bell />
                  {inbox.length > 0 && <b />}
                </button>
              </>
            )}
          </header>
          {page === '今天' && !s.demo && s.academic.problem && (
            <button className="tip" onClick={() => go('数据源', '教务系统')}>
              成电教务 · {s.academic.problem} <ChevronRight />
            </button>
          )}
          {page === '今天' &&
            !s.demo &&
            s.weq.connected &&
            ((s.weq.mode !== 'desktop' && !s.bridge.ready) ||
              s.weq.error ||
              s.weq.missing.length > 0) && (
              <button
                className="tip"
                onClick={() =>
                  go(
                    '数据源',
                    s.weq.mode === 'desktop' || s.bridge.ready ? 'QQ 群聊' : '提醒与更新',
                  )
                }
              >
                {s.weq.mode !== 'desktop' && !s.bridge.ready
                  ? 'WeQ 组件不可用，查看更新'
                  : s.weq.error || '部分群聊可能缺少消息，请核对'}{' '}
                <ChevronRight />
              </button>
            )}
          {page === '今天' && (
            <div className="layout">
              <div>
                <div className="weekbox">
                  {top}
                  {strip}
                </div>
                {d === today && section('已逾期', old)}
                {section('课程与考试', schedule)}
                {section(
                  '待办事项',
                  pending,
                  <button className="link" onClick={() => newItem()}>
                    <Plus /> 添加
                  </button>,
                )}
                {!list.length &&
                  !finished.length &&
                  empty(
                    '这一天还没有安排',
                    '手动添加一件事，或从群通知中提取待办。',
                    '粘贴通知',
                    () => setPaste(true),
                  )}
                {section('已完成', finished)}
              </div>
              <div className="rail">
                <div className="summary">
                  <div>
                    <b>{d === today ? '今日' : '当日'}已完成</b>
                    <strong>
                      {finished.length}
                      <span> / {finished.length + list.length} 项</span>
                    </strong>
                    <div className="progress">
                      <div style={{ width: progress + '%' }} />
                    </div>
                  </div>
                  <Ginkgo />
                </div>
                {!tasks.length ? (
                  <div className="card">
                    <h3>开始使用</h3>
                    {[
                      ['连接 QQ 群聊', Link2],
                      ['同步教务日程', CalendarRange],
                      ['订阅学院通知', Bell],
                    ].map(([title, Icon]: any) => (
                      <button
                        key={title}
                        className="setup"
                        onClick={() =>
                          go(
                            '数据源',
                            title.includes('QQ')
                              ? 'QQ 群聊'
                              : title.includes('学院')
                                ? '校园公告'
                                : '教务系统',
                          )
                        }
                      >
                        <Icon />
                        {title}
                        <i />
                        <ChevronRight />
                      </button>
                    ))}
                  </div>
                ) : (
                  <>
                    <div className="card">
                      <h3>
                        即将到来
                        <i />
                        <button className="icon" onClick={() => go('日历')}>
                          <ChevronRight />
                        </button>
                      </h3>
                      {next.map((t) => (
                        <button className="future" key={t.id} onClick={() => setEdit(t)}>
                          <span className={'dot ' + color[t.kind]} />
                          <div>
                            <b>{t.title}</b>
                            <small>
                              {dayLabel(dayOf(t))} {t.due.slice(11)}
                            </small>
                          </div>
                        </button>
                      ))}
                      {!next.length && <p>未来暂无安排</p>}
                    </div>
                    <button className="card checkin" onClick={() => go('收件箱')}>
                      <h3>
                        <Inbox />
                        收件箱
                        <i />
                        <em>{inbox.length}</em>
                      </h3>
                      <p>{inbox.length ? inbox[0].title : '通知已处理完毕'}</p>
                    </button>
                  </>
                )}
              </div>
            </div>
          )}
          {page === '全部待办' && (
            <>
              <div className="search">
                <Search />
                <input
                  id="search"
                  placeholder="搜索待办、课程或地点"
                  value={search}
                  onChange={(e) => query(e.target.value)}
                />
              </div>
              <div className="pills tabs">
                {['进行中', ...kinds, '已完成'].map((k) => (
                  <button
                    className={filter === k ? 'active' : ''}
                    key={k}
                    onClick={() => {
                      pick(k)
                      setExamFilter('')
                    }}
                  >
                    {k}
                  </button>
                ))}
              </div>
              {filter === '进行中' && finals.length > 0 && !search.trim() && (
                <button
                  className="final-summary"
                  onClick={() => {
                    pick('考试')
                    setExamFilter('期末考试')
                  }}
                >
                  <GraduationCap />
                  <strong>期末考试</strong>
                  <span>共 {finals.length} 场</span>
                  <i />
                  {counts(finals)}
                  <ChevronRight />
                </button>
              )}
              {filter === '考试' ? (
                <>
                  <div className="exam-stats">
                    {['', ...examTypes].map((type) => {
                      const entries = byExamType(type)
                      return (
                        <button
                          key={type}
                          aria-pressed={examFilter === type}
                          onClick={() => setExamFilter(type)}
                        >
                          <span>{type || '全部考试'}</span>
                          <strong>{entries.length} 场</strong>
                          <small>
                            待考 {entries.filter((t) => status(t) === '待考').length} 场
                          </small>
                        </button>
                      )
                    })}
                  </div>
                  {examGroups.map((label) => {
                    const items = examList.filter((t) => status(t) === label)
                    return (
                      <div key={label}>
                        {section(label, label === '已结束' ? items.reverse() : items)}
                      </div>
                    )
                  })}
                  {!examList.length && (
                    <p className="no-exams">
                      {search ? '没有匹配的考试' : '本学期暂无' + (examFilter || '考试') + '安排'}
                    </p>
                  )}
                  {section('其他学期', otherTerms.reverse())}
                </>
              ) : (
                section(filter, filtered) ||
                empty('暂无匹配事项', '换个关键词，或新建待办。', '新建待办', () => newItem())
              )}
            </>
          )}
          {page === '收件箱' && (
            <>
              <div className="sub">
                从通知中识别出的事项先在这里核对。遇到延期，可更新原待办。
                <i />
                <button className="plain" onClick={() => setPaste(true)}>
                  <ClipboardPaste />
                  粘贴通知
                </button>
              </div>
              {section('待确认', inbox) ||
                empty('已全部处理', '新识别的群消息和校园通知会出现在这里。', '管理来源', () =>
                  go('数据源'),
                )}
            </>
          )}
          {page === '日历' && (
            <>
              <div className="daynav">
                <b>
                  {month.slice(0, 4)} 年 {Number(month.slice(5, 7))} 月
                </b>
                <i />
                <button className="icon" onClick={() => moveMonth(-1)}>
                  <ChevronLeft />
                </button>
                <button className="link" onClick={() => setDay(today)}>
                  今天
                </button>
                <button className="icon" onClick={() => moveMonth(1)}>
                  <ChevronRight />
                </button>
              </div>
              <div className="month">
                {cn.split('').map((w) => (
                  <small key={w}>周{w}</small>
                ))}
                {Array.from({ length: 42 }, (_, i) => {
                  const key = shift(month, i + 1 - dow(month)),
                    items = open.filter((t) => dayOf(t) === key)
                  return (
                    <button
                      key={key}
                      onClick={() => setDay(key)}
                      className={
                        key === d ? 'active' : key.slice(0, 7) !== month.slice(0, 7) ? 'out' : ''
                      }
                    >
                      <b>{key === today ? '今天' : Number(key.slice(-2))}</b>
                      {items[0] && <small>{items[0].title}</small>}
                      {items.length > 1 && <small>另 {items.length - 1} 项</small>}
                    </button>
                  )
                })}
              </div>
              {section(
                short(d),
                [...list, ...finished],
                <button className="link" onClick={() => newItem()}>
                  <Plus />
                  添加
                </button>,
              )}
            </>
          )}
          {page === '课程' && (
            <>
              <div className="sub">
                {nextClass
                  ? '下一场 · ' + nextClass.title + '  ' + nextClass.due.replace('T', ' ')
                  : '按课程汇总教学安排和相关待办。'}
                <i />
                <button className="plain" onClick={() => newItem('课程')}>
                  <CalendarPlus />
                  添加课程
                </button>
              </div>
              <div className="pills tabs">
                {['', ...groups].map((g) => (
                  <button key={g} className={course === g ? 'active' : ''} onClick={() => focus(g)}>
                    {g || '全部课程'}
                  </button>
                ))}
              </div>
              {section(
                course || '教学日程',
                open.filter((t) =>
                  course
                    ? t.course === course || t.title === course
                    : t.course || ['考试', '课程'].includes(t.kind),
                ),
              ) ||
                empty(
                  '还没有课程安排',
                  '登录教务系统自动同步课表，也可以关联课程群。',
                  '配置课程来源',
                  () => go('数据源'),
                )}
            </>
          )}
          {page === '数据源' && <Sources initial={tab} s={s} run={run} message={message} />}
        </div>
      </main>
      {edit && <Editor initial={edit} all={tasks} close={() => setEdit(undefined)} run={run} />}
      {paste && <Paste close={() => setPaste(false)} parse={parse} />}
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
