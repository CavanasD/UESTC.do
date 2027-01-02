import { useState, useEffect, useMemo } from 'react'
import { ArrowRight } from 'lucide-react'
import { days, monthOffset, monthTitle, monday, useCampus, calendarTint, relative } from '../model'
import { cn } from '../../src/dates.mjs'
import { Arrows, Button } from '../components/controls'
import type { Task } from '../types'
export function Mini({
  value,
  onPick,
  events,
  editable = false,
}: {
  value: string
  onPick: (d: string) => void
  events?: Task[]
  editable?: boolean
}) {
  const { events: all, now } = useCampus()
  const today = now.slice(0, 10)
  const [month, select] = useState(value.slice(0, 7) + '-01')
  useEffect(() => select(value.slice(0, 7) + '-01'), [value])
  const [draft, setDraft] = useState(value)
  const move = (step: number) => {
    const next = monthOffset(month, step)
    select(next)
    if (editable) setDraft(next)
  }
  const first = monday(month)
  const items = events ?? all
  const marks = useMemo(() => {
    const dots = new Map<string, Set<string>>()
    for (const t of items) {
      const key = t.due.slice(0, 10)
      if (!dots.has(key)) dots.set(key, new Set())
      dots.get(key).add(calendarTint(t))
    }
    return dots
  }, [items])
  return (
    <div className="mini">
      <div className="mini-head">
        {editable ? (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              onPick(draft)
            }}
          >
            <input
              type="date"
              aria-label="日期"
              autoFocus
              required
              min="1990-01-01"
              max="2199-12-31"
              value={draft}
              onChange={(e) => {
                const input = e.currentTarget
                setDraft(input.value)
                if (input.validity.valid) select(input.value.slice(0, 7) + '-01')
              }}
            />
            <Button type="submit" label="前往">
              <ArrowRight />
            </Button>
          </form>
        ) : (
          <button onClick={() => onPick(today)} title="回到今天">
            {monthTitle(month)}
          </button>
        )}
        <Arrows label="个月" move={move} />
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
              (d === (editable ? draft : value) ? 'selected' : '')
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
