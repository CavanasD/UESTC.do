import { Priority, Venue, Seat } from '../components/TaskBadges'
import { importanceOf, isAssignment } from '../../src/attention.mjs'
import { createContext, useContext, useState, useLayoutEffect, useRef, type ReactNode } from 'react'
import { ExamNotice } from '../components/TaskRow'
import { createPortal } from 'react-dom'
import {
  Clock3,
  ArrowUpRight,
  Pencil,
  Plus,
  Check,
  Undo2,
  ChevronLeft,
  GraduationCap,
} from 'lucide-react'
import {
  calendarTint,
  courseAdvice,
  eventTitle,
  labels,
  stateOf,
  isPast,
  confirmed,
  origin,
  relative,
  clock,
  monthDay,
  calendarMark,
  timeSpan,
  useCampus,
  examRules,
  weekDay,
} from '../model'
import { Close, Button } from '../components/controls'
import type { Task } from '../types'

type Selection = { anchor: HTMLElement; items: Task[] }
const Inspector = createContext<(anchor: HTMLElement, event: Task | Task[]) => void>(null)
export const usePeek = () => useContext(Inspector)

export function EventInspector({ children }: { children: ReactNode }) {
  const [selected, select] = useState<Selection>(null)
  const { day, s } = useCampus()
  useLayoutEffect(
    () => select(null),
    [day, s.preferences.calendar, s.preferences.zoom, s.preferences.weekends],
  )
  return (
    <Inspector.Provider
      value={(anchor, event) => select({ anchor, items: Array.isArray(event) ? event : [event] })}
    >
      {children}
      {selected && (
        <EventDetails
          key={selected.items[0].id + ':' + selected.items.length}
          {...selected}
          close={() => select(null)}
        />
      )}
    </Inspector.Provider>
  )
}

function EventDetails({ anchor, items, close }: Selection & { close: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const { edit, run, s, byId, organize } = useCampus()
  const [chosen, choose] = useState(items.length > 1 ? -1 : 0)
  const stack = chosen === -1
  const event = items[stack ? 0 : chosen]
  const item = byId.get(event.focusFor || event.id)
  const current = useRef(item)
  current.current = item
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || !anchor.isConnected) return close()
    const place = () => {
      if (!anchor.isConnected) return close()
      const rect = anchor.getBoundingClientRect()
      const frame = anchor.closest('.time-scroll, .main-scroll')?.getBoundingClientRect()
      if (frame && (rect.bottom < frame.top || rect.top > frame.bottom)) return close()

      const margin = 10
      const right = rect.right + margin
      const left = rect.left - el.offsetWidth - margin
      const x =
        right + el.offsetWidth <= innerWidth - margin
          ? right
          : left >= margin
            ? left
            : Math.max(margin, (innerWidth - el.offsetWidth) / 2)
      const y = Math.max(
        margin,
        Math.min(
          innerHeight - margin - el.offsetHeight,
          rect.top + rect.height / 2 - el.offsetHeight / 2,
        ),
      )
      el.style.left = x + 'px'
      el.style.top = y + 'px'
      el.style.transformOrigin =
        (x === right ? 'left' : x === left ? 'right' : 'center') + ' center'
    }
    place()
    el.focus({ preventScroll: true })
    const outside = (e: Event) => {
      if (!el.contains(e.target as Node)) close()
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        if (!stack && items.length > 1) return choose(-1)
        close()
        anchor.focus({ preventScroll: true })
      } else if (stack && ['ArrowDown', 'ArrowUp'].includes(e.key)) {
        e.preventDefault()
        const children = Array.from(el.querySelectorAll<HTMLButtonElement>('.stack-entry'))
        const ix = children.indexOf(document.activeElement as HTMLButtonElement)
        const pos =
          ix < 0
            ? e.key === 'ArrowDown'
              ? 0
              : children.length - 1
            : (ix + (e.key === 'ArrowDown' ? 1 : -1) + children.length) % children.length
        children[pos]?.focus()
      } else if (e.key === 'Enter' && e.target === el) {
        e.preventDefault()
        if (stack) return choose(0)
        close()
        edit(current.current)
      }
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('scroll', place, true)
    document.addEventListener('keydown', key, true)
    document.addEventListener('focusin', outside, true)
    window.addEventListener('resize', place)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('scroll', place, true)
      document.removeEventListener('keydown', key, true)
      document.removeEventListener('focusin', outside, true)
      window.removeEventListener('resize', place)
    }
  }, [anchor, item?.id, stack])
  if (!item) return null
  if (stack)
    return createPortal(
      <div
        ref={ref}
        className="event-info stack-info"
        role="dialog"
        aria-label="当日事项"
        tabIndex={-1}
      >
        <header>
          <strong>
            {monthDay(event.due)}　{weekDay(event.due)}
          </strong>
          <Close action={close} />
        </header>
        <div className="main-scroll">
          {items.map((t, i) => {
            const entry = byId.get(t.id)
            if (!entry) return null
            return (
              <button
                key={t.id}
                className={'stack-entry ' + calendarTint(entry) + calendarMark(s, entry)}
                onClick={() => choose(i)}
              >
                <i />
                <span>{eventTitle(entry)}</span>
                <time>{clock(entry.due) || '全天'}</time>
              </button>
            )
          })}
        </div>
      </div>,
      document.body,
    )
  const state = stateOf(s, item)
  const actionable =
    !item.virtual &&
    !isPast(s, item) &&
    !confirmed(item) &&
    state !== 'submitted' &&
    !['课程', '考试'].includes(item.kind)
  const date = event.due
  const conflict = byId.get(s.plan?.[item.id]?.conflictWith)
  const parent = byId.get(item.parentId)
  const advice = courseAdvice(s.plan?.[parent?.id || item.id]?.courseEnds)
  return createPortal(
    <div
      ref={ref}
      className={'event-info ' + calendarTint(item)}
      role="dialog"
      aria-label="日程详情"
      tabIndex={-1}
    >
      <header>
        {items.length > 1 ? (
          <Button label="返回当天事项" onClick={() => choose(-1)}>
            <ChevronLeft />
          </Button>
        ) : (
          <i />
        )}
        <strong>{eventTitle(item)}</strong>
        <Close action={close} />
      </header>
      <p>
        <Clock3 />
        {relative(date)} {weekDay(date)}　{timeSpan(event) || '全天'}
        {event.deadlineOnly && ' 截止'}
      </p>
      {examRules(item) && (
        <p>
          <Clock3 />
          {examRules(item)}
        </p>
      )}
      {advice && (
        <p>
          <GraduationCap />
          {advice}
        </p>
      )}
      {item.place || item.seat || importanceOf(item) || isAssignment(item) ? (
        <p className="task-context">
          <Priority task={item} />
          {isAssignment(item) && <span className="chip homework">作业</span>}
          {item.place && <Venue place={item.place} />}
          {item.seat && <Seat seat={item.seat} />}
        </p>
      ) : null}
      <div className="info-source">
        {event.focusFor
          ? '建议专注'
          : [origin(item), state !== 'open' && labels[state]].filter(Boolean).join(' · ')}
        {!parent && !event.focusFor && <ExamNotice task={item} />}
        {conflict && !isPast(s, item) && (
          <span className="alert">与「{eventTitle(conflict)}」冲突</span>
        )}
      </div>
      <footer>
        {parent && (
          <button
            className="link"
            onClick={() => {
              close()
              edit(parent)
            }}
          >
            {parent.kind === '考试' ? '关联考试' : '关联待办'} <ArrowUpRight />
          </button>
        )}
        {item.link && !parent && (
          <button
            className="link"
            onClick={() => {
              close()
              void run('open', item.learning ? { task: item.id } : item.link).catch(() => {})
            }}
          >
            {item.examNotice ? '教务系统' : '来源'}
            <ArrowUpRight />
          </button>
        )}
        <div className="grow" />
        <button
          className="quiet"
          onClick={() => {
            close()
            edit(item)
          }}
        >
          <Pencil />
          {item.virtual ? '课程详情' : '编辑'}
        </button>
        {event.focusFor ? (
          <button
            className="primary"
            onClick={() => {
              close()
              run(
                'reserve',
                { id: event.focusFor, start: event.due, end: event.ends },
                '已安排专注时间',
                true,
              )
            }}
          >
            <Check />
            采用时段
          </button>
        ) : s.plan?.[item.id]?.review?.length ? (
          <button
            className="plain"
            onClick={() => {
              close()
              organize([item.id])
            }}
          >
            安排复习
          </button>
        ) : actionable ? (
          <button
            className="plain"
            onClick={() => {
              close()
              void run(
                'action',
                { id: item.id, op: state === 'done' ? 'open' : 'done' },
                state === 'done' ? '已恢复' : '已完成',
                true,
              ).catch(() => {})
            }}
          >
            {state === 'done' ? (
              <>
                <Undo2 />
                恢复
              </>
            ) : (
              <>
                <Check />
                完成
              </>
            )}
          </button>
        ) : (
          <button
            className="plain"
            onClick={() => {
              close()
              edit({ course: item.course, due: date.slice(0, 10) })
            }}
          >
            <Plus />
            待办
          </button>
        )}
      </footer>
    </div>,
    document.body,
  )
}
