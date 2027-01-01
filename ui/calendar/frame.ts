import { isDone, isPast } from '../model'
import type { AppState } from '../types'
import { markerHeight, type DaySlice } from './layout'

// Work in pixels only after slicing events at local midnight. A deadline
// needs a full hit target even when it lands in the last minute of the day.
export function timeFrame(range: DaySlice[], s: AppState, height: number, current?: number) {
  const { zoom } = s.preferences
  const intervals = range.flatMap((d) => d.intervals)
  const now = current >= 420 && current < 1350 ? current : undefined
  const first = intervals.length ? Math.min(...intervals.map((i) => i.start)) : (now ?? 480)
  const pad = 10
  let scale = zoom || 56
  if (!zoom) {
    const startAt = Math.min(first, now ?? first)
    const room = height - 2 * pad
    for (const { start, end } of intervals) {
      scale = Math.min(scale, (room * 60) / (end - startAt))
      if (start > startAt) scale = Math.min(scale, ((room - markerHeight) * 60) / (start - startAt))
    }
    if (now > first) scale = Math.min(scale, ((room - markerHeight) * 60) / (now - first))
    scale = Math.max(28, Math.floor(scale))
  }

  // Each event contributes the interval of scroll positions that show it
  // in full. Sweep those endpoints once instead of sampling every pixel.
  const limit = Math.max(0, 24 * scale + pad - height)
  const ideal = Math.round((first * scale) / 60 - height * 0.095)
  const clamp = (n: number) => Math.min(limit, Math.max(0, n))
  const steps = new Map<number, number>([
    [0, 0],
    [limit + 1, 0],
  ])
  const add = (y: number, delta: number) => steps.set(y, (steps.get(y) || 0) + delta)
  const include = (start: number, end: number, weight: number) => {
    const top = Math.min((start * scale) / 60, 24 * scale - markerHeight)
    const bottom = Math.max((end * scale) / 60, top + markerHeight)
    // Use the same rounding rule at both ends. Half-hour events at odd
    // scales can share exactly one valid (half-pixel) scroll position.
    const hi = clamp(Math.round(top - pad))
    const lo = clamp(Math.round(bottom + pad - height))
    // For an event longer than the window, keep its title visible.
    add(lo <= hi ? lo : clamp(Math.ceil(top + markerHeight + pad - height)), weight)
    add(hi + 1, -weight)
  }
  // Five deadlines at the same time occupy one marker, not five rows.
  for (const { intervals } of range) {
    const markers = new Map<number, number>()
    for (const { start, end, task } of intervals) {
      const historical = isDone(s, task) || isPast(s, task)
      const weight = historical || task.focusFor ? 1 : task.kind === '考试' ? 8 : 3
      if (end - start <= 1) markers.set(start, Math.max(markers.get(start) || 0, weight))
      else include(start, end, weight)
    }
    for (const [start, weight] of markers) include(start, start, weight)
  }
  if (now != null) include(now, now, 1)
  const points = [...steps.keys()].sort((a, b) => a - b)
  let score = 0,
    best = -1,
    top = 0
  for (let i = 0; i + 1 < points.length; i++) {
    score += steps.get(points[i])
    const y = Math.max(points[i], Math.min(ideal, points[i + 1] - 1))
    if (score > best || (score === best && Math.abs(y - ideal) < Math.abs(top - ideal))) {
      best = score
      top = y
    }
  }
  return { scale, top }
}
