import { EventInspector, usePeek } from './Peek'
import { useState, useMemo, useEffect, useLayoutEffect, useRef } from 'react'
import {
  CalendarDays,
  Plus,
  SlidersHorizontal,
  ChevronDown,
  ChevronRight,
  ChevronLeft,
  ArrowUpRight,
  Clock3,
} from 'lucide-react'
import { cn, dow, shift } from '../../src/dates.mjs'
import {
  useCampus,
  monthTitle,
  monthDay,
  weekDay,
  monthOffset,
  monday,
  days,
  groupBy,
  calendarTint,
  calendarMark,
  eventTitle,
  examLabel,
  shortTitle,
  ordered,
  clock,
  timeSpan,
  isDone,
  isPast,
} from '../model'
import { Header, Button, Tabs, Popup, MenuItem, Empty } from '../components/controls'
import { Mini } from './Mini'
import { Timeline } from './Timeline'
import { focusEvents, monthRows } from './layout'
import type { Task } from '../types'
import type { CSSProperties } from 'react'

function Month({ tasks, zoom }: { tasks: Task[]; zoom: (d: string) => void }) {
  const { day, now, pick, edit, s } = useCampus()
  const peek = usePeek()
  const grid = useRef<HTMLDivElement>(null)
  const [lines, capacity] = useState(3)
  const [narrow, wrap] = useState(true)
  const first = monday(day.slice(0, 7) + '-01')
  const weeks = shift(first, 35).slice(0, 7) === day.slice(0, 7) ? 6 : 5
  const byDay = new Map(groupBy(tasks, (t) => t.due.slice(0, 10)))
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      capacity(Math.max(1, Math.floor((entry.contentRect.height / weeks - 36) / 22)))
      wrap(entry.contentRect.width / 7 < 210)
    })
    observer.observe(grid.current)
    return () => observer.disconnect()
  }, [weeks])
  return (
    <div className="month-view">
      <div className="week-head">
        {[...cn].map((w) => (
          <span key={w}>周{w}</span>
        ))}
      </div>
      <div className="month-grid" ref={grid} style={{ '--weeks': weeks } as CSSProperties}>
        {days(first, weeks * 7).map((d) => {
          const rows = byDay.get(d) || []
          const visible = monthRows(s, rows, lines)
          const more = rows.length - visible.length
          const hiddenExam = more > 0 && rows.some((t) => t.kind === '考试' && !visible.includes(t))
          // Use only spare lines. Expanding an exam must never hide another event.
          const exams =
            narrow && !more
              ? visible.filter(
                  (t) => t.kind === '考试' && !t.deadlineOnly && eventTitle(t) !== shortTitle(t),
                )
              : []
          const room = visible.length + exams.length <= lines
          return (
            <div
              key={d}
              className={
                'month-cell' +
                (day === d ? ' chosen' : '') +
                (now.startsWith(d) ? ' today' : '') +
                (d.slice(0, 7) !== day.slice(0, 7) ? ' off' : '')
              }
              onClick={() => pick(d)}
              onDoubleClick={(e) => {
                if (e.target === e.currentTarget) edit({ due: d })
              }}
            >
              <button
                className="date-btn"
                onClick={(e) => {
                  e.stopPropagation()
                  zoom(d)
                }}
              >
                {d.endsWith('-01') ? Number(d.slice(5, 7)) + '月1日' : Number(d.slice(-2))}
              </button>
              <Button
                label={'添加 ' + monthDay(d) + ' 待办'}
                className="small-add"
                onClick={(e) => {
                  e.stopPropagation()
                  pick(d)
                  edit({ due: d })
                }}
              >
                <Plus />
              </Button>
              {visible.map((t) => {
                const split = room && exams.includes(t)
                return (
                  <button
                    className={
                      'pill ' + calendarTint(t) + calendarMark(s, t) + (split ? ' split' : '')
                    }
                    key={t.id}
                    title={[eventTitle(t), timeSpan(t), t.place].filter(Boolean).join(' · ')}
                    onClick={(e) => {
                      e.stopPropagation()
                      peek(e.currentTarget, t)
                    }}
                  >
                    <i />
                    <span>{split ? shortTitle(t) : eventTitle(t)}</span>
                    {split && <small>{examLabel(t)}</small>}
                    <time>{clock(t.due)}</time>
                  </button>
                )
              })}
              {more > 0 && (
                <button
                  className={'overflow' + (hiddenExam ? ' has-exam' : '')}
                  onClick={(e) => {
                    e.stopPropagation()
                    peek(e.currentTarget, rows)
                  }}
                >
                  {visible.length > 0 ? '还有 ' : ''}
                  {more} 项{hiddenExam && ' · 含考试'}
                </button>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
function Schedule({ tasks, zoom }: { tasks: Task[]; zoom: (d: string) => void }) {
  const { day, now, edit, pick, s } = useCampus()
  const peek = usePeek()
  const items = tasks.filter((t) => t.due.slice(0, 10) >= day)
  const [take, more] = useState(60)
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    list.current?.scrollTo(0, 0)
    more(60)
  }, [day])
  return (
    <div className="schedule-wrap">
      <div className="schedule-list main-scroll" ref={list}>
        {groupBy(items.slice(0, take), (t) => t.due.slice(0, 10)).map(([d, rows]) => (
          <section key={d}>
            <button
              className={'agenda-day' + (now.startsWith(d) ? ' accent' : '')}
              onClick={() => zoom(d)}
            >
              <b>{monthDay(d)}</b>
              {weekDay(d)}
              <ChevronRight size={14} />
            </button>
            <div>
              {rows.map((t) => (
                <button
                  key={t.id}
                  className={'agenda-line ' + calendarTint(t) + calendarMark(s, t)}
                  onClick={(e) => peek(e.currentTarget, t)}
                >
                  <time>{timeSpan(t) || '全天'}</time>
                  <i />
                  <div>
                    <strong>{eventTitle(t)}</strong>
                    {t.place && <small>{t.place}</small>}
                  </div>
                  <ArrowUpRight className="external" size={15} />
                </button>
              ))}
            </div>
          </section>
        ))}
        {items.length > take && (
          <button className="line-add" onClick={() => more(take + 60)}>
            更多
          </button>
        )}
        {!items.length && (
          <Empty
            icon={<CalendarDays />}
            action={
              <button className="link" onClick={() => edit({ due: day })}>
                添加待办
              </button>
            }
          >
            接下来暂无安排
          </Empty>
        )}
      </div>
      <aside className="today-side">
        <Mini value={day} onPick={pick} events={tasks} />
      </aside>
    </div>
  )
}
// A single trackpad fling changes exactly one page, including its inertial tail.
function usePaging(period: string, move: (step: number) => void) {
  const body = useRef<HTMLDivElement>(null)
  const previous = useRef(period)
  const gesture = useRef({ at: 0, distance: 0, handled: false })
  useLayoutEffect(() => {
    const prior = previous.current
    previous.current = period
    if (prior === period || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const content = body.current.querySelector<HTMLElement>('.time-view,.month-grid,.schedule-list')
    const animation = content?.animate(
      [
        { opacity: 0.54, translate: (prior < period ? 13 : -13) + 'px 0' },
        { opacity: 1, translate: '0 0' },
      ],
      { duration: 180, easing: 'cubic-bezier(.2,.78,.24,1)' },
    )
    return () => animation?.cancel()
  }, [period])
  useEffect(() => {
    const el = body.current
    const wheel = (e: WheelEvent) => {
      if (
        e.ctrlKey ||
        e.altKey ||
        e.metaKey ||
        !e.deltaX ||
        Math.abs(e.deltaX) < 2 * Math.abs(e.deltaY) ||
        document.querySelector('dialog[open],.event-info,.popup,.time-grid.dragging')
      )
        return
      e.preventDefault()
      const g = gesture.current
      if (e.timeStamp - g.at > 160) {
        g.distance = 0
        g.handled = false
      }
      g.at = e.timeStamp
      if (g.handled) return
      g.distance += e.deltaX * (e.deltaMode === 1 ? 16 : 1)
      if (Math.abs(g.distance) >= 65) {
        g.handled = true
        move(Math.sign(g.distance))
      }
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [move])
  return body
}
export function Calendar() {
  const { s, now, events, day, byId, pick, run, calendarTarget } = useCampus()
  const { calendar, zoom, history: showDone, weekends } = s.preferences
  // A deep link or an explicit date can point outside the saved workweek.
  const [released, release] = useState<typeof calendarTarget>(null)
  const [temporaryDay, showDay] = useState(false)
  const target = calendarTarget === released ? null : calendarTarget
  const forceDay = target && (calendar !== '周' || (!weekends && dow(target.at.slice(0, 10)) > 5))
  const mode = forceDay || temporaryDay ? '日' : calendar
  const choose = (calendar: string) => {
    release(calendarTarget)
    showDay(false)
    return run('preferences', { calendar }).catch(() => {})
  }
  const [jump, tick] = useState(0)
  const [options, menu] = useState<HTMLElement>(null)
  const headingButton = useRef<HTMLButtonElement>(null)
  const [jumping, showDates] = useState(false)
  const physical = useMemo(
    () =>
      events
        .filter((t) => showDone || t.id === target?.id || (!isDone(s, t) && !isPast(s, t)))
        .sort(ordered),
    [events, showDone, s, target],
  )
  const tasks = useMemo(() => [...physical, ...focusEvents(s, byId)], [physical, s, byId])
  const today = now.slice(0, 10),
    week = monday(day)
  const range = mode === '日' ? [day] : days(week, s.preferences.weekends ? 7 : 5)
  const move = (n: number) =>
    pick(
      mode === '月'
        ? monthOffset(day, n)
        : shift(day, n * (mode === '周' || mode === '时间线' ? 7 : 1)),
    )
  const open = (d: string) => {
    pick(d)
    choose('日')
  }
  const goToDate = (d: string) => {
    if (jumping) {
      showDates(false)
      headingButton.current?.focus()
    }
    if (calendar === '周') showDay(!weekends && dow(d) > 5)
    pick(d)
  }
  const page = usePaging(mode === '周' ? week : mode === '月' ? day.slice(0, 7) : day, move)
  const home = () => {
    goToDate(today)
    tick((x) => x + 1)
  }
  const label = mode === '月' ? '个月' : mode === '日' ? '天' : '周'
  const heading = mode === '日' ? monthDay(day) + ' ' + weekDay(day) : monthTitle(day)
  const grid = mode === '日' || mode === '周'
  const mac = s.platform === 'darwin'
  const mod = mac ? '⌘' : 'Ctrl+'
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        e.defaultPrevented ||
        document.querySelector('dialog[open],.event-info,.popup,.time-grid.dragging') ||
        (mac ? e.ctrlKey : e.metaKey) ||
        e.altKey ||
        /INPUT|TEXTAREA|SELECT/.test((e.target as Element).tagName)
      )
        return
      if (e.shiftKey) {
        if (!(mac ? e.metaKey : e.ctrlKey) || e.key.toLowerCase() !== 't') return
        showDates(true)
      } else if (e.key === 'ArrowLeft') move(-1)
      else if (e.key === 'ArrowRight') move(1)
      else if (e.key.toLowerCase() === 't') home()
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  return (
    <div className="cal-page">
      <Header
        title={
          <button
            className="date-heading"
            ref={headingButton}
            aria-haspopup="dialog"
            aria-expanded={jumping}
            title={'前往日期  ' + (mac ? '⇧⌘T' : 'Ctrl+Shift+T')}
            onClick={() => showDates(!jumping)}
          >
            {heading}
            <ChevronDown />
          </button>
        }
      >
        <Tabs
          value={mode}
          onChange={choose}
          label="日历视图"
          items={['日', '周', '月', '时间线']}
        />
        <div className="cal-jump">
          <Button
            label={'上一' + label}
            title={'上一' + label + '  ' + mod + '←'}
            onClick={() => move(-1)}
          >
            <ChevronLeft />
          </Button>
          <button onClick={home} title={'今天  ' + mod + 'T'}>
            今天
          </button>
          <Button
            label={'下一' + label}
            title={'下一' + label + '  ' + mod + '→'}
            onClick={() => move(1)}
          >
            <ChevronRight />
          </Button>
        </div>
        <Button label="日历选项" onClick={(e) => menu(options ? null : e.currentTarget)}>
          <SlidersHorizontal />
        </Button>
      </Header>
      {jumping && (
        <Popup anchor={headingButton.current} width={276} onClose={() => showDates(false)}>
          <div role="dialog" aria-label="前往日期" className="date-panel">
            <Mini value={day} onPick={goToDate} events={physical} editable />
          </div>
        </Popup>
      )}
      {options && (
        <Popup anchor={options} align="right" onClose={() => menu(null)} width={188}>
          {mode === '周' && (
            <MenuItem
              selected={s.preferences.weekends}
              onClick={() => run('preferences', { weekends: !s.preferences.weekends })}
            >
              显示周末
            </MenuItem>
          )}
          <MenuItem selected={showDone} onClick={() => run('preferences', { history: !showDone })}>
            显示历史事项
          </MenuItem>
          {grid && (
            <>
              <MenuItem
                selected={s.preferences.focus}
                onClick={() => run('preferences', { focus: !s.preferences.focus })}
              >
                专注时段建议
              </MenuItem>
              <hr />
              {[
                ['适应窗口', 0],
                ['紧凑', 44],
                ['标准', 56],
                ['宽松', 80],
              ].map(([opt, v]) => (
                <MenuItem
                  icon={<Clock3 />}
                  key={opt}
                  selected={v === zoom}
                  onClick={() => {
                    run('preferences', { zoom: Number(v) })
                    menu(null)
                  }}
                >
                  {opt}
                </MenuItem>
              ))}
            </>
          )}
        </Popup>
      )}
      <EventInspector>
        <div className="calendar-body" key={mode} ref={page}>
          {mode === '月' ? (
            <Month tasks={physical} zoom={open} />
          ) : mode === '时间线' ? (
            <Schedule tasks={physical} zoom={open} />
          ) : (
            <>
              <Timeline dates={range} tasks={tasks} selectDate={open} jump={jump} target={target} />
              {mode === '日' && (
                <aside className="today-side day-tools">
                  <Mini value={day} onPick={pick} events={physical} />
                  <div className="day-summary">
                    <h3>{monthDay(day)}</h3>
                    {physical
                      .filter((t) => t.due.startsWith(day))
                      .map((t) => (
                        <DayPill key={t.id} task={t} />
                      ))}
                    {!physical.some((t) => t.due.startsWith(day)) && <span>暂无安排</span>}
                  </div>
                </aside>
              )}
            </>
          )}
        </div>
      </EventInspector>
    </div>
  )
}
function DayPill({ task: t }: { task: Task }) {
  const peek = usePeek()
  const { s } = useCampus()
  return (
    <button
      className={'day-pill ' + calendarTint(t) + calendarMark(s, t)}
      onClick={(e) => peek(e.currentTarget, t)}
    >
      <i />
      <span>{eventTitle(t)}</span>
      <time>{clock(t.due) || '全天'}</time>
    </button>
  )
}
