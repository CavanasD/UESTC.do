import { EventInspector, usePeek } from './Peek'
import { useState, useMemo, useEffect, useRef } from 'react'
import {
  CalendarDays,
  Plus,
  SlidersHorizontal,
  ChevronRight,
  ChevronLeft,
  ArrowUpRight,
  Clock3,
} from 'lucide-react'
import { cn, shift } from '../../src/dates.mjs'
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
  eventTitle,
  ordered,
  clock,
  timeSpan,
  isDone,
  isPast,
} from '../model'
import { Header, Button, Tabs, Popup, MenuItem, Empty } from '../components/controls'
import { Mini } from './Mini'
import { Timeline } from './Timeline'
import { focusEvents } from './layout'
import type { Task } from '../types'
import type { CSSProperties } from 'react'

function Month({ tasks, zoom }: { tasks: Task[]; zoom: (d: string) => void }) {
  const { day, now, pick, edit, s } = useCampus()
  const peek = usePeek()
  const grid = useRef<HTMLDivElement>(null)
  const [lines, capacity] = useState(3)
  const first = monday(day.slice(0, 7) + '-01')
  const weeks = shift(first, 35).slice(0, 7) === day.slice(0, 7) ? 6 : 5
  const byDay = new Map(groupBy(tasks, (t) => t.due.slice(0, 10)))
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) =>
      capacity(Math.max(1, Math.floor((entry.contentRect.height / weeks - 36) / 22))),
    )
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
          const count = rows.length > lines ? Math.max(0, lines - 1) : lines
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
              {rows.slice(0, count).map((t) => (
                <button
                  className={'pill ' + calendarTint(t) + (isDone(s, t) ? ' complete' : '')}
                  key={t.id}
                  title={[eventTitle(t), timeSpan(t), t.place].filter(Boolean).join(' · ')}
                  onClick={(e) => {
                    e.stopPropagation()
                    peek(e.currentTarget, t)
                  }}
                >
                  <i />
                  <span>{eventTitle(t)}</span>
                  <time>{clock(t.due)}</time>
                </button>
              ))}
              {rows.length > count && (
                <button
                  className="overflow"
                  onClick={(e) => {
                    e.stopPropagation()
                    peek(e.currentTarget, rows)
                  }}
                >
                  还有 {rows.length - count} 项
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
                  className={
                    'agenda-line ' +
                    calendarTint(t) +
                    (isDone(s, t) ? ' past complete' : isPast(s, t) ? ' past' : '')
                  }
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
        <Mini value={day} onPick={pick} />
      </aside>
    </div>
  )
}
export function Calendar() {
  const { s, now, events, day, byId, pick, run } = useCampus()
  const { calendar: mode, zoom, history: showDone } = s.preferences
  const choose = (calendar: string) => run('preferences', { calendar }).catch(() => {})
  const [jump, tick] = useState(0)
  const [options, menu] = useState<HTMLElement>(null)
  const physical = useMemo(
    () => events.filter((t) => showDone || (!isDone(s, t) && !isPast(s, t))).sort(ordered),
    [events, showDone, s],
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
  const home = () => {
    pick(today)
    tick((x) => x + 1)
  }
  const label = mode === '月' ? '个月' : mode === '日' ? '天' : '周'
  const heading = mode === '日' ? monthDay(day) + ' ' + weekDay(day) : monthTitle(day)
  const grid = mode === '日' || mode === '周'
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        document.querySelector('dialog[open],.event-info,.popup') ||
        e.metaKey ||
        e.ctrlKey ||
        e.shiftKey ||
        e.altKey ||
        /INPUT|TEXTAREA|SELECT/.test((e.target as Element).tagName)
      )
        return
      if (e.key === 'ArrowLeft') move(-1)
      if (e.key === 'ArrowRight') move(1)
      if (e.key.toLowerCase() === 't') home()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  return (
    <div className="cal-page">
      <Header title={heading}>
        <Tabs
          value={mode}
          onChange={choose}
          label="日历视图"
          items={['日', '周', '月', '时间线']}
        />
        <div className="cal-jump">
          <Button label={'上一' + label} onClick={() => move(-1)}>
            <ChevronLeft />
          </Button>
          <button onClick={home} title="今天  T">
            今天
          </button>
          <Button label={'下一' + label} onClick={() => move(1)}>
            <ChevronRight />
          </Button>
        </div>
        <Button label="日历选项" onClick={(e) => menu(options ? null : e.currentTarget)}>
          <SlidersHorizontal />
        </Button>
      </Header>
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
        <div className="calendar-body" key={mode}>
          {mode === '月' ? (
            <Month tasks={physical} zoom={open} />
          ) : mode === '时间线' ? (
            <Schedule tasks={physical} zoom={open} />
          ) : (
            <>
              <Timeline dates={range} tasks={tasks} selectDate={open} scale={zoom} jump={jump} />
              {mode === '日' && (
                <aside className="today-side day-tools">
                  <Mini value={day} onPick={pick} />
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
  return (
    <button className={'day-pill ' + calendarTint(t)} onClick={(e) => peek(e.currentTarget, t)}>
      <i />
      <span>{eventTitle(t)}</span>
      <time>{clock(t.due) || '全天'}</time>
    </button>
  )
}
