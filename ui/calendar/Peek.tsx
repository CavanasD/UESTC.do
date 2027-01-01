import { createContext, useContext, useState, useLayoutEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { MapPin, Clock3, ArrowUpRight, Pencil, Plus, Check, Undo2 } from 'lucide-react'
import {
  calendarTint,
  eventTitle,
  labels,
  stateOf,
  isPast,
  confirmed,
  origin,
  relative,
  timeSpan,
  useCampus,
  weekDay,
} from '../model'
import { Close } from '../components/controls'
import type { Task } from '../types'

type Selection = { anchor: HTMLElement; event: Task }
const Inspector = createContext<(anchor: HTMLElement, event: Task) => void>(null)
export const usePeek = () => useContext(Inspector)

export function EventInspector({ children }: { children: ReactNode }) {
  const [selected, select] = useState<Selection>(null)
  const { day, s } = useCampus()
  useLayoutEffect(
    () => select(null),
    [day, s.preferences.calendar, s.preferences.zoom, s.preferences.weekends],
  )
  return (
    <Inspector.Provider value={(anchor, event) => select({ anchor, event })}>
      {children}
      {selected && (
        <EventDetails key={selected.event.id} {...selected} close={() => select(null)} />
      )}
    </Inspector.Provider>
  )
}

function EventDetails({ anchor, event, close }: Selection & { close: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const { edit, run, s, byId } = useCampus()
  const item = byId.get(event.focusFor || event.id)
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
        close()
        anchor.focus({ preventScroll: true })
      } else if (e.key === 'Enter' && e.target === el) {
        e.preventDefault()
        close()
        edit(item)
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
  }, [anchor, item?.id])
  if (!item) return null
  const state = stateOf(s, item)
  const actionable =
    !item.virtual &&
    !isPast(s, item) &&
    !confirmed(item) &&
    state !== 'submitted' &&
    !['课程', '考试'].includes(item.kind)
  const date = event.due
  const conflict = byId.get(s.plan?.[item.id]?.conflictWith)
  return createPortal(
    <div
      ref={ref}
      className={'event-info ' + calendarTint(item)}
      role="dialog"
      aria-label="日程详情"
      tabIndex={-1}
    >
      <header>
        <i />
        <strong>{eventTitle(item)}</strong>
        <Close action={close} />
      </header>
      <p>
        <Clock3 />
        {relative(date)} {weekDay(date)}　{timeSpan(event) || '全天'}
        {event.deadlineOnly && ' 截止'}
      </p>
      {(item.place || item.seat) && (
        <p>
          <MapPin />
          {[item.place, item.seat && item.seat + ' 号'].filter(Boolean).join(' · ')}
        </p>
      )}
      <div className="info-source">
        {event.focusFor
          ? '建议专注'
          : [origin(item), state !== 'open' && labels[state]].filter(Boolean).join(' · ')}
        {conflict && !isPast(s, item) && (
          <span className="alert">与「{eventTitle(conflict)}」冲突</span>
        )}
      </div>
      <footer>
        {item.link && (
          <button
            className="link"
            onClick={() => {
              close()
              void run('open', item.link).catch(() => {})
            }}
          >
            来源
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
