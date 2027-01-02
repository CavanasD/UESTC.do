import { usePeek } from './Peek'
import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
} from 'react'
import { Clock3, TriangleAlert, Sparkles, ChevronDown, ChevronUp } from 'lucide-react'
import type { Task, CalendarTarget } from '../types'
import {
  clock,
  useCampus,
  minutesOf,
  pad,
  weekDay,
  eventTitle,
  timeSpan,
  calendarTint,
  calendarMark,
  labels,
  stateOf,
  endOf,
  isFixed,
  retime,
  isDone,
  isPast,
} from '../model'
import { stamp } from '../../src/dates.mjs'
import { columns, rect, slices, slot, type Layout } from './layout'
import { timeFrame } from './frame'
import { Button } from '../components/controls'

type Drag = { index: number; start: number; end: number; task?: Task; resize?: boolean }
function Place({ text }: { text: string }) {
  const room = /^(.*[楼馆区座])\s*([A-Za-z]?\d{2,4}(?:-[A-Za-z0-9]+)?)$/.exec(text)
  if (!room) return <small>{text}</small>
  return (
    <small className="room">
      <span>{room[1]}</span>
      {room[2]}
    </small>
  )
}

function Block({
  span,
  scale,
  move,
  grab,
  reveal,
  day,
}: {
  span: Layout
  scale: number
  move: boolean
  reveal: boolean
  day: string
  grab: (e: PointerEvent, t: Task, resize?: boolean) => void
}) {
  const { s } = useCampus()
  const peek = usePeek()
  const { task: t, stack } = span
  const height = ((span.until - span.start) * scale) / 60 - 2
  const alert = !isPast(s, t) && !isDone(s, t) && !!s.plan?.[t.id]?.conflict
  const long = height >= 38
  const crowded = span.lanes > span.width
  const end = endOf(t)
  const group = stack?.every((x) => x.deadlineOnly) ? '截止' : '待办'
  const label = stack ? stack.length + ' 项' + group : eventTitle(t)
  const sameTime = !stack || stack.every((x) => x.due === t.due)
  const fixed = isFixed(t)
  const focus = !!t.focusFor
  const ongoing = t.due.slice(0, 10) < day
  const done = (stack || [t]).every((x) => isDone(s, x) || isPast(s, x))
  const mark = !stack
    ? calendarMark(s, t)
    : stack.every((x) => isDone(s, x))
      ? ' complete'
      : done
        ? ' past'
        : ''
  const mutable = !stack && !done && !t.virtual && (t.source === '手动添加' || !!t.parentId)
  const resizable = mutable && fixed && !ongoing && end.startsWith(day) && height >= 28
  const style: CSSProperties = {
    top: (span.start * scale) / 60 + 1,
    height: Math.max(22, height),
    left: 'calc(' + (span.lane / span.lanes) * 100 + '% + 2px)',
    width: 'calc(' + (span.width / span.lanes) * 100 + '% - 4px)',
  }
  return (
    <button
      className={
        'block ' +
        calendarTint(stack?.find((x) => x.kind === '考试') || t) +
        (move ? ' moving' : '') +
        (reveal ? ' revealed' : '') +
        (crowded ? ' crowded' : '') +
        (height >= 82 ? ' spacious' : height >= 54 ? ' medium' : '') +
        (long && height < 64 ? ' compact' : '') +
        (done ? ' elapsed' : '') +
        mark +
        (!fixed ? ' point' : '') +
        (!long ? ' short' : '') +
        (focus ? ' suggestion' : '') +
        (alert ? ' collision' : '')
      }
      style={style}
      title={
        stack
          ? stack
              .slice(0, 8)
              .map((x) => clock(x.due) + ' ' + eventTitle(x))
              .join('\n')
          : [
              focus ? '建议专注' : '',
              t.title,
              timeSpan(t),
              t.place,
              done && labels[stateOf(s, t)],
              alert ? '时间冲突' : '',
            ]
              .filter(Boolean)
              .join(' · ')
      }
      onPointerDown={(e) => {
        e.stopPropagation()
        if (mutable) grab(e, t, resizable && (e.target as Element).classList.contains('stretch'))
      }}
      onClick={(e) => {
        e.stopPropagation()
        peek(e.currentTarget, stack || t)
      }}
    >
      <span className={'block-label' + (stack && sameTime ? ' grouped' : '')}>
        {alert && <TriangleAlert />}
        {focus && <Sparkles />}

        <strong>
          {stack && sameTime ? (
            <>
              {stack.length} 项<span>{group}</span>
            </>
          ) : (
            label
          )}
        </strong>
        {!long && !crowded && sameTime && <time>{ongoing ? '续' : clock(t.due)}</time>}
      </span>
      {long && !crowded && (
        <time>
          {ongoing ? '接上日' : clock(t.due)}–{end.slice(0, 10) === day ? clock(end) : '次日'}
        </time>
      )}
      {height >= (crowded ? 60 : 52) &&
        (t.place && !focus ? (
          <Place text={t.place} />
        ) : (
          <small>{focus ? '建议专注' : !label.includes(t.course) && t.course}</small>
        ))}
      {resizable && <i className="stretch" aria-hidden="true" title="调整结束时间" />}
    </button>
  )
}
export function Timeline({
  dates,
  tasks,
  selectDate,
  target,
  jump,
}: {
  dates: string[]
  tasks: Task[]
  selectDate: (d: string) => void
  target: CalendarTarget | null
  jump: number
}) {
  const { s, now, day, pick, edit, run } = useCampus()
  const { zoom } = s.preferences
  const peek = usePeek()
  const scroller = useRef<HTMLDivElement>(null),
    grid = useRef<HTMLDivElement>(null)
  const gesture = useRef<{
    x: number
    y: number
    id: number
    drag: Drag
    threshold: boolean
    delta: number
  }>(null)
  const [preview, draw] = useState<Drag>(null)
  const [cursor, select] = useState<{ day: string; start: number }>(null)
  const [outside, hint] = useState({ top: 0, bottom: 0, first: 0, last: 0 })
  const [frame, fit] = useState({ scale: zoom || 56, top: 0 })
  const { scale } = frame
  const today = now.slice(0, 10)
  const key = dates.join(',')
  useLayoutEffect(() => select(null), [key, jump])
  const range = useMemo(() => slices(dates, tasks), [key, tasks])
  const col = useMemo(() => columns(range, scale), [range, scale])
  const allDay = Math.min(2, Math.max(...col.map((d) => d.allDay.length)))
  const spans = useMemo(() => col.flatMap((d) => d.spans), [col])
  const isCurrent = dates.includes(today)
  const current = minutesOf(now)
  const checkEdges = () => {
    const el = scroller.current
    if (!el) return
    const top = (el.scrollTop * 60) / scale,
      bottom = top + (el.clientHeight * 60) / scale
    const above = spans.filter((i) => i.start + (6 * 60) / scale < top),
      below = spans.filter((i) => i.start + (16 * 60) / scale > bottom)
    const first = Math.max(0, ...above.map((t) => t.start))
    const last = Math.min(1440, ...below.map((t) => t.start))
    const count = (rows: Layout[]) =>
      rows.reduce((total, row) => total + (row.stack?.length || 1), 0)
    const offTop = count(above),
      offBottom = count(below)
    hint((old) =>
      old.top === offTop && old.bottom === offBottom && old.first === first && old.last === last
        ? old
        : { top: offTop, bottom: offBottom, first, last },
    )
  }
  const scroll = (m: number, smooth = true, offset = 0.18) => {
    const el = scroller.current
    el?.scrollTo({
      top: Math.max(0, (m * scale) / 60 - el.clientHeight * offset),
      behavior:
        smooth && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'instant',
    })
  }
  // Reframe on navigation and resize. A background sync or clock tick
  // must not pull someone back to the first class while they scroll.
  const onResize = useEffectEvent(() => {
    const height = scroller.current?.clientHeight
    if (height) fit(timeFrame(range, s, height, isCurrent ? current : undefined))
  })
  useLayoutEffect(() => {
    let height = scroller.current.clientHeight
    onResize()
    const observer = new ResizeObserver(() => {
      if (height === scroller.current?.clientHeight) return
      height = scroller.current?.clientHeight
      onResize()
    })
    observer.observe(scroller.current)
    return () => observer.disconnect()
  }, [key, zoom, s.preferences.focus, s.preferences.history])
  useLayoutEffect(() => {
    scroller.current.scrollTop = frame.top
    checkEdges()
  }, [frame])
  useLayoutEffect(() => {
    if (target && dates.includes(target.at.slice(0, 10)) && clock(target.at))
      scroll(minutesOf(target.at), false, 0.35)
  }, [target, key, frame])
  useEffect(() => {
    checkEdges()
  }, [spans])
  useEffect(() => {
    if (jump && isCurrent) scroll(current, true, 0.38)
  }, [jump])
  const create = (date: string, start: number, end = start + 60) => {
    select(null)
    edit({ due: slot(date, start), ends: slot(date, end), kind: '日程' })
  }
  const begin = (e: PointerEvent, t?: Task, resize = false) => {
    if (e.button !== 0 || !e.isPrimary || document.querySelector('.event-info')) return
    const el = grid.current,
      box = el.getBoundingClientRect()
    const a = rect(dates, e.clientX, e.clientY, box, scale)
    const start = t ? minutesOf(t.due) : a.minute
    const len = t && isFixed(t) ? (stamp(endOf(t)) - stamp(t.due)) / 60000 : t ? 25 : 60
    if (t && (t.due.slice(0, 10) !== dates[a.index] || len > 1440)) return
    gesture.current = {
      x: e.clientX,
      y: e.clientY,
      id: e.pointerId,
      threshold: false,
      delta: a.minute - start,
      drag: { index: a.index, start, end: start + len, task: t, resize },
    }
  }
  const previewAt = (e: PointerEvent) => {
    const g = gesture.current
    const box = grid.current.getBoundingClientRect()
    const a = rect(dates, e.clientX, e.clientY, box, scale)
    const { start, end, task } = g.drag
    const last = e.clientY >= box.bottom - scale / 8 ? 1440 : a.minute
    if (g.drag.resize) return { ...g.drag, end: Math.max(start + 15, last) }
    if (!task)
      return {
        index: g.drag.index,
        start: Math.min(start, last),
        end: last < start ? start : Math.max(start + 15, last),
      }
    const len = end - start
    const m = Math.max(0, Math.min(a.minute - g.delta, 1440 - len))
    return { index: a.index, start: m, end: m + len, task }
  }
  const change = (e: PointerEvent) => {
    const g = gesture.current
    if (!g || g.id !== e.pointerId) return
    if (!g.threshold) {
      if (Math.hypot(g.x - e.clientX, g.y - e.clientY) < 6) return
      g.threshold = true
      select(null)
      grid.current.setPointerCapture(e.pointerId)
    }
    const el = scroller.current,
      box = el.getBoundingClientRect()
    if (e.clientY < box.top + 22) el.scrollTop -= 14
    if (e.clientY > box.bottom - 22) el.scrollTop += 14
    draw(previewAt(e))
  }
  const cancel = () => {
    gesture.current = null
    draw(null)
  }
  const finish = (e: PointerEvent) => {
    const g = gesture.current
    if (!g || g.id !== e.pointerId) return
    const { index, start, end, task, resize } = g.threshold ? previewAt(e) : g.drag
    cancel()
    if (!g.threshold && task) return
    const date = dates[index],
      due = slot(date, start)
    pick(date)
    if (task) {
      if (resize && slot(date, end) !== endOf(task))
        void run('save', { data: { ...task, ends: slot(date, end) } }, '时长已更新', true).catch(
          () => {},
        )
      else if (due !== task.due)
        void run('save', { data: retime(task, due) }, '时间已更新', true).catch(() => {})
    } else if (g.threshold || e.pointerType === 'touch') create(date, start, end)
    else {
      grid.current.focus({ preventScroll: true })
      select({ day: date, start })
    }
  }
  useEffect(() => {
    const leave = () => cancel()
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && gesture.current) {
        e.preventDefault()
        cancel()
      }
    }
    window.addEventListener('keydown', escape)
    window.addEventListener('pointerup', leave)
    window.addEventListener('blur', leave)
    window.addEventListener('pointercancel', leave)
    return () => {
      window.removeEventListener('keydown', escape)
      window.removeEventListener('pointerup', leave)
      window.removeEventListener('blur', leave)
      window.removeEventListener('pointercancel', leave)
    }
  }, [])
  const hrs = Array.from({ length: 24 }, (_, i) => i)
  return (
    <div
      className={'time-view' + (dates.length === 1 ? ' single' : '')}
      style={{ '--count': dates.length, '--hour': scale + 'px' } as CSSProperties}
    >
      <div className="time-sticky">
        <div className="grid-dates">
          <div>
            {isCurrent && (
              <Button label="定位现在" onClick={() => scroll(current, true, 0.38)}>
                <Clock3 />
              </Button>
            )}
          </div>
          {dates.map((d) => (
            <button
              key={d}
              className={(today === d ? 'current ' : '') + (day === d ? 'chosen' : '')}
              onClick={() => selectDate(d)}
            >
              <span>{weekDay(d)}</span>
              <strong>{Number(d.slice(-2))}</strong>
            </button>
          ))}
        </div>
        {allDay > 0 && (
          <div className="all-day">
            <span>全天</span>
            {col.map(({ day: d, allDay: a }) => (
              <div key={d}>
                {a.slice(0, a.length > 2 ? 1 : 2).map((t) => (
                  <button
                    key={t.id}
                    className={'pill ' + calendarTint(t) + calendarMark(s, t)}
                    onClick={(e) => peek(e.currentTarget, t)}
                  >
                    {eventTitle(t)}
                  </button>
                ))}
                {a.length > 2 && (
                  <button className="link" onClick={(e) => peek(e.currentTarget, a)}>
                    还有 {a.length - 1} 项
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
      <div className="time-wrap">
        {outside.top > 0 && (
          <button className="edge top" onClick={() => scroll(outside.first, true, 0.6)}>
            <ChevronUp />
            {outside.top} 项
          </button>
        )}
        <div className="time-scroll" ref={scroller} onScroll={checkEdges}>
          <div className="time-body">
            <div className="time-labels">
              {hrs.map((h) => (
                <span key={h}>{h > 0 && pad(h) + ':00'}</span>
              ))}
            </div>
            <div
              className={
                'time-grid' + (preview ? ' dragging' : '') + (preview?.resize ? ' resizing' : '')
              }
              ref={grid}
              tabIndex={-1}
              onBlur={() => select(null)}
              onDoubleClick={(e) => {
                if (cursor && (e.target as Element).classList.contains('time-col'))
                  create(cursor.day, cursor.start)
              }}
              onKeyDown={(e) => {
                if (!cursor || e.target !== e.currentTarget) return
                if (e.key === 'Escape') select(null)
                else if (e.key === 'Enter' || ((e.metaKey || e.ctrlKey) && e.key === 'n'))
                  create(cursor.day, cursor.start)
                else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                  const next = cursor.start + (e.key === 'ArrowUp' ? -15 : 15)
                  const start = Math.max(0, Math.min(next, 1425))
                  select({ day: cursor.day, start })
                  const el = scroller.current
                  const y = (start * scale) / 60 - el.scrollTop
                  if (y < 12 || y > el.clientHeight - 12) scroll(start, false, y < 12 ? 0.12 : 0.88)
                } else return
                e.preventDefault()
              }}
              onPointerDown={(e) => begin(e)}
              onPointerMove={change}
              onPointerUp={finish}
              onPointerCancel={cancel}
            >
              {col.map(({ day: d, spans }, i) => (
                <div key={d} className={'time-col' + (d === today ? ' today' : '')} data-day={d}>
                  {cursor?.day === d && (
                    <div className="time-cursor" style={{ top: (cursor.start * scale) / 60 }}>
                      <time>{clock(slot(d, cursor.start))}</time>
                    </div>
                  )}
                  {spans.map((l) => (
                    <Block
                      key={l.task.id}
                      day={d}
                      span={l}
                      scale={scale}
                      move={preview?.task?.id === l.task.id}
                      reveal={
                        !!target &&
                        (l.stack || [l.task]).some(
                          (task) =>
                            target.at === task.due &&
                            (target.id === task.id || target.id === task.parentId),
                        )
                      }
                      grab={begin}
                    />
                  ))}
                  {preview?.index === i && (
                    <div
                      className="preview"
                      style={{
                        top: (preview.start * scale) / 60,
                        height: ((preview.end - preview.start) * scale) / 60,
                      }}
                    >
                      <b>
                        {clock(slot(d, preview.start))} –{' '}
                        {preview.end === 1440 ? '24:00' : clock(slot(d, preview.end))}
                      </b>
                      {preview.task?.title}
                    </div>
                  )}
                  {today === d && (
                    <div
                      aria-label="当前时间"
                      className="now"
                      style={{ top: (current * scale) / 60 }}
                    >
                      <i />
                      <time>{clock(now)}</time>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
        {outside.bottom > 0 && (
          <button className="edge bottom" onClick={() => scroll(outside.last, true, 0.26)}>
            {outside.bottom} 项<ChevronDown />
          </button>
        )}
      </div>
    </div>
  )
}
