import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowUpRight, CalendarDays, ChevronRight, TriangleAlert } from 'lucide-react'
import { Empty } from '../components/controls'
import {
  calendarMark,
  calendarTint,
  eventTitle,
  isActive,
  monthDay,
  timeSpan,
  useCampus,
  weekDay,
} from '../model'
import type { Task } from '../types'
import { agendaLayout, agendaLineHeight } from './layout'
import { Mini } from './Mini'
import { usePeek } from './Peek'

type Props = {
  tasks: Task[]
  start: string
  follow: (day: string) => void
  navigate: (day: string) => void
  zoom: (day: string) => void
}

const overscan = 7
type Position = { day: string; offset: number }

export function Agenda({ tasks, start, follow, navigate, zoom }: Props) {
  const { day, now, edit, s } = useCampus()
  const peek = usePeek()
  const layout = useMemo(() => agendaLayout(tasks, start), [tasks, start])
  const [index, show] = useState(() => layout.indexAt(layout.startAt))
  const [height, resize] = useState(window.innerHeight)
  const list = useRef<HTMLDivElement>(null)
  const position = useRef<Position>(null)
  const from = Math.max(0, index - overscan)
  const to = layout.indexAt((layout.days[index + 1]?.top ?? layout.height) + height) + overscan + 1

  useLayoutEffect(() => {
    const el = list.current
    const observer = new ResizeObserver(() => resize(el.clientHeight))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  // Keep a stable reading position when a refresh adds or removes earlier events.
  useLayoutEffect(() => {
    const el = list.current
    const previous = position.current
    const row = previous && layout.days.find((r) => r.date >= previous.day)
    el.scrollTop = row
      ? row.top + (row.date === previous.day ? Math.min(previous.offset, row.size - 1) : 0)
      : layout.startAt
    show(layout.indexAt(el.scrollTop))
  }, [layout])

  const scroll = () => {
    const y = list.current.scrollTop
    const i = layout.indexAt(y)
    const top = layout.days[i]
    const atStart = Math.abs(y - layout.startAt) < 1
    const current = !top || atStart ? start : top.date
    position.current = !top || atStart ? null : { day: current, offset: y - top.top }
    if (i !== index) show(i)
    if (current !== day) follow(current)
  }

  const section = ({ date: d, rows, size }: (typeof layout.days)[number]) => (
    <section key={d} data-date={d} style={{ height: size }}>
      <button
        className={'agenda-day' + (now.startsWith(d) ? ' accent' : '')}
        onClick={() => zoom(d)}
      >
        <b>{monthDay(d)}</b>
        {weekDay(d)}
        <ChevronRight size={14} />
      </button>
      <div>
        {rows.map((t) => {
          const conflict = isActive(s, t) && s.plan?.[t.id]?.conflict
          return (
            <button
              key={t.id}
              style={{ height: agendaLineHeight(t) }}
              className={'agenda-line ' + calendarTint(t) + calendarMark(s, t)}
              onClick={(e) => peek(e.currentTarget, t)}
            >
              <time>
                {t.deadlineOnly
                  ? t.due.length === 10
                    ? '当日截止'
                    : timeSpan(t) + ' 截止'
                  : timeSpan(t) || '全天'}
              </time>
              <i />
              <div>
                <strong>{eventTitle(t)}</strong>
                {t.place && <small>{t.place}</small>}
              </div>
              {conflict ? (
                <TriangleAlert className="alert" size={14} aria-label="时间冲突" />
              ) : (
                <ArrowUpRight className="external" size={15} />
              )}
            </button>
          )
        })}
      </div>
    </section>
  )
  return (
    <div className="schedule-wrap">
      <div className="schedule-list main-scroll" ref={list} onScroll={scroll}>
        <div
          style={{
            height: layout.height,
            minHeight: 'calc(100% + ' + layout.startAt + 'px)',
            paddingTop: layout.days[from]?.top || 0,
          }}
        >
          {layout.days.slice(from, to).map(section)}
          {layout.empty && to >= layout.days.length && (
            <Empty
              icon={<CalendarDays />}
              action={
                <button className="link" onClick={() => edit({ due: start })}>
                  添加待办
                </button>
              }
            >
              接下来暂无安排
            </Empty>
          )}
        </div>
      </div>
      <aside className="today-side">
        <Mini value={day} onPick={navigate} events={tasks} />
      </aside>
    </div>
  )
}
