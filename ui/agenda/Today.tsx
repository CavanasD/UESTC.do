import { useMemo, useState } from 'react'
import {
  ArrowUpRight,
  ChevronUp,
  Plus,
  SunMedium,
  Check,
  ArrowRight,
  Sparkles,
  ChevronDown,
  GraduationCap,
  PanelRight,
} from 'lucide-react'
import { stamp, shift } from '../../src/dates.mjs'
import { weekOf } from '../../src/terms.mjs'
import {
  useCampus,
  monthDay,
  weekDay,
  rank,
  relative,
  ordered,
  eventTitle,
  calendarTint,
  clock,
  isActive,
  isDone,
  isFixed,
  duration,
} from '../model'
import { Button, Header } from '../components/controls'
import { TaskRow } from '../components/TaskRow'
import { Mini } from '../calendar/Mini'
import type { Task } from '../types'

function TodaySide() {
  const { day, s, events, pick, now, goto, edit, byId } = useCampus()
  const today = now.slice(0, 10)
  const timed = events
    .filter((t) => t.due.startsWith(day) && isFixed(t) && t.due.length === 16)
    .map((t) => ({ t, start: t.due, end: t.examEnd || t.ends, focus: false }))
  const focus = s.preferences.focus
    ? Object.entries(s.plan || {})
        .flatMap(([id, plan]) =>
          plan.blocks
            .filter((b) => b.start.startsWith(day))
            .map((b) => ({ t: byId.get(id), ...b, focus: true })),
        )
        .filter((i) => i.t)
    : []
  const timeline = [...timed, ...focus].sort((a, b) => a.start.localeCompare(b.start))
  const next = events.find((t) => t.due.slice(0, 10) > day && isActive(s, t))
  return (
    <aside className="today-side">
      <Mini value={day} onPick={pick} />
      <section className="plan-list">
        <div className="subhead">
          <h3>{day === today ? '今日日程' : monthDay(day)}</h3>
          <Button label="打开日历" onClick={() => goto('日历', day)}>
            <ArrowUpRight />
          </Button>
        </div>
        {timeline.length ? (
          timeline.map(({ t, start, end, focus }) => (
            <button
              className={'moment ' + calendarTint(t) + (end && end < now ? ' passed' : '')}
              key={t.id + start}
              onClick={() => edit(t)}
            >
              <time>{clock(start)}</time>
              <i />
              <div>
                <strong>{eventTitle(t)}</strong>
                <small>
                  {focus ? (
                    <>
                      <Sparkles size={12} />
                      建议专注 · {duration((stamp(end) - stamp(start)) / 60000)}
                    </>
                  ) : (
                    t.place || [clock(start), clock(end)].filter(Boolean).join(' – ')
                  )}
                </small>
              </div>
            </button>
          ))
        ) : next ? (
          <button
            className={'next-event ' + calendarTint(next)}
            onClick={() => pick(next.due.slice(0, 10))}
          >
            <div>
              下一项{' '}
              <span>
                {relative(next.due)} {clock(next.due)}
              </span>
            </div>
            <strong>{eventTitle(next)}</strong>
          </button>
        ) : (
          <button className="line-add" onClick={() => edit({ kind: '日程', due: day + 'T09:00' })}>
            <Plus size={16} />
            添加日程
          </button>
        )}
        {focus.length > 0 && (
          <button className="link plan-link" onClick={() => goto('日历', day)}>
            查看日历 <ArrowRight size={13} />
          </button>
        )}
      </section>
    </aside>
  )
}
export function Today() {
  const { s, now, day, events, pick, edit, settings } = useCampus()
  const [expandedDay, unfold] = useState('')
  const expanded = expandedDay === day
  const [showDone, expand] = useState(false)
  const [side, toggle] = useState(true)
  const today = now.slice(0, 10)
  const week = s.semester ? weekOf(s.semester, day) : 0
  const all = useMemo(() => [...s.tasks, ...s.lessons], [s.tasks, s.lessons])
  const current = all.filter((t) => isActive(s, t) && t.due.startsWith(day))
  const tomorrow = shift(today, 1)
  const waiting = all.filter((t) => {
    if (day !== today || !isActive(s, t) || isFixed(t)) return false
    if (!t.due) return t.kind !== '通知'
    const due = t.due.slice(0, 10)
    const end = s.plan?.[t.id]?.courseEnds
    return due < day || (due > day && end && end <= tomorrow)
  })
  const shown = new Set(waiting.map((t) => t.id))
  const finished = s.tasks.filter((t) => isDone(s, t) && t.due.startsWith(day))
  const last = shift(day, 7)
  const later = events.filter(
    (t) =>
      !shown.has(t.id) && isActive(s, t) && t.due.slice(0, 10) > day && t.due.slice(0, 10) <= last,
  )
  const upcoming = expanded ? later : later.slice(0, 5)
  const priority = (a: Task, b: Task) => rank(s, a, b)
  const empty = !s.tasks.length && !s.lessons.length
  const sections: [string, Task[]][] = [
    [today === day ? '今天' : monthDay(day), current.sort(ordered)],
    ['需要处理', waiting.sort(priority)],
    ['未来七天', upcoming],
  ]
  const headline = monthDay(day) + ' ' + weekDay(day)
  return (
    <>
      <Header
        title={day === today ? '今天' : monthDay(day)}
        meta={[
          day === today ? headline : weekDay(day),
          week > 0 && week <= 26 ? '第 ' + week + ' 周' : '',
        ]
          .filter(Boolean)
          .join(' · ')}
      >
        {day !== today && (
          <button className="plain" onClick={() => pick(today)}>
            今天
          </button>
        )}
        <Button
          label={side ? '收起日程' : '展开日程'}
          className="side-switch"
          onClick={() => toggle(!side)}
        >
          <PanelRight />
        </Button>
      </Header>
      <section className={'today-layout' + (side ? '' : ' full')}>
        <div className="main-scroll">
          <div className="page-content">
            {!empty && (
              <button className="capture" onClick={() => edit({ due: day })}>
                <Plus />
                <span>添加待办</span>
                <kbd>{s.platform === 'darwin' ? '⌘ N' : 'Ctrl N'}</kbd>
              </button>
            )}
            {empty ? (
              <div className="welcome">
                <h2>安排你的第一天</h2>
                <button onClick={() => settings('成电教务')}>
                  <GraduationCap />
                  同步成电教务
                  <ArrowRight />
                </button>
                <button onClick={() => edit({ due: day })}>
                  <Plus />
                  添加第一项待办
                  <ArrowRight />
                </button>
              </div>
            ) : (
              <>
                {!current.length && !waiting.length && (
                  <div className="day-free">
                    <SunMedium size={18} />
                    {today === day ? '今天暂无安排' : '这一天暂无安排'}
                  </div>
                )}
                {sections.map(
                  ([title, tasks]) =>
                    tasks.length > 0 && (
                      <section className="task-section" key={title}>
                        <div className="subhead">
                          <h3>
                            {title}
                            <span>{title === '未来七天' ? later.length : tasks.length}</span>
                          </h3>
                          {title === '未来七天' && later.length > 5 && (
                            <button
                              className="quiet"
                              aria-expanded={expanded}
                              onClick={() => unfold(expanded ? '' : day)}
                            >
                              {expanded ? '收起' : '展开其余 ' + (later.length - 5) + ' 项'}
                              {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                            </button>
                          )}
                        </div>
                        {tasks.map((t) => (
                          <TaskRow key={t.id} task={t} withDay={title !== sections[0][0]} />
                        ))}
                      </section>
                    ),
                )}
                {!!finished.length && (
                  <section className="task-section">
                    <button
                      className="group-button"
                      aria-expanded={showDone}
                      onClick={() => expand(!showDone)}
                    >
                      <ChevronDown />
                      <Check />
                      已完成 {finished.length}
                    </button>
                    {showDone && finished.map((t) => <TaskRow key={t.id} task={t} />)}
                  </section>
                )}
              </>
            )}
          </div>
        </div>
        {side && <TodaySide />}
      </section>
    </>
  )
}
