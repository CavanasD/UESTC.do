import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type {
  HTMLAttributes,
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent,
  RefObject,
} from 'react'
import { useCampus, minutesOf, endOf, isFixed, retime } from '../model'
import type { Task } from '../types'
import { stamp } from '../../src/dates.mjs'
import { rect, slot } from './layout'

type Drag = { index: number; start: number; end: number; task?: Task; resize?: boolean }

// Keep a click, a range selection and moving an existing event mutually exclusive.
// Nothing is saved until a drag ends or a new event is confirmed in the editor.
export function useTimeGrid(
  dates: string[],
  jump: number,
  scale: number,
  scroller: RefObject<HTMLDivElement>,
  scroll: (minute: number, smooth: boolean, offset: number) => void,
) {
  const { pick, edit, run } = useCampus()
  const grid = useRef<HTMLDivElement>(null)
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

  const key = dates.join(',')
  useLayoutEffect(() => {
    select(null)
    cancel()
  }, [key, jump])

  const keyboard = (e: ReactKeyboardEvent<HTMLDivElement>) => {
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
  }
  const handlers: HTMLAttributes<HTMLDivElement> = {
    tabIndex: -1,
    onBlur: () => select(null),
    onDoubleClick: (e) => {
      if (cursor && (e.target as Element).classList.contains('time-col'))
        create(cursor.day, cursor.start)
    },
    onKeyDown: keyboard,
    onPointerDown: (e) => begin(e),
    onPointerMove: change,
    onPointerUp: finish,
    onPointerCancel: cancel,
  }
  return { bind: { ref: grid, ...handlers }, begin, cursor, preview }
}
