import { useState, useEffect } from 'react'
import { days, monthOffset, monthTitle, monday, useCampus, calendarTint, relative } from '../model'
import { cn } from '../../src/dates.mjs'
import { Arrows } from '../components/controls'
import type { Task } from '../types'
export function Mini({
  value,
  onPick,
  events,
}: {
  value: string
  onPick: (d: string) => void
  events?: Task[]
}) {
  const { events: all, now } = useCampus()
  const today = now.slice(0, 10)
  const [month, select] = useState(value.slice(0, 7) + '-01')
  useEffect(() => select(value.slice(0, 7) + '-01'), [value])
  const first = monday(month)
  const marks = new Map<string, Set<string>>()
  for (const t of events ?? all) {
    const key = t.due.slice(0, 10)
    if (!marks.has(key)) marks.set(key, new Set())
    marks.get(key).add(calendarTint(t))
  }
  return (
    <div className="mini">
      <div className="mini-head">
        <button onClick={() => onPick(today)} title="回到今天">
          {monthTitle(month)}
        </button>
        <Arrows label="个月" move={(n) => select(monthOffset(month, n))} />
      </div>
      <div className="mini-grid">
        {[...cn].map((w) => (
          <span key={w}>{w}</span>
        ))}
        {days(first, 42).map((d) => (
          <button
            key={d}
            className={
              (d.slice(0, 7) !== month.slice(0, 7) ? 'off ' : '') +
              (d === today ? 'today ' : '') +
              (d === value ? 'selected' : '')
            }
            aria-label={relative(d) + ' ' + d}
            onClick={() => onPick(d)}
          >
            <span>{Number(d.slice(-2))}</span>
            <i>
              {Array.from(marks.get(d) || [])
                .slice(0, 3)
                .map((c) => (
                  <b key={c} className={c} />
                ))}
            </i>
          </button>
        ))}
      </div>
    </div>
  )
}
