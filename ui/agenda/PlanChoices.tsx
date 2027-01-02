import { useState } from 'react'
import { CalendarDays, Check } from 'lucide-react'
import { stamp } from '../../src/dates.mjs'
import {
  useCampus,
  clock,
  courseAdvice,
  duration,
  relative,
  weekDay,
  groupBy,
  monthDay,
  sharedCourseEnd,
} from '../model'
import { Empty, Spinner } from '../components/controls'
import type { Task } from '../types'

export function PlanChoices({ tasks, review }: { tasks: Task[]; review: boolean }) {
  const { s, run, goto } = useCampus()
  const rows = tasks
    .flatMap((task) =>
      (s.plan?.[task.id]?.[review ? 'review' : 'blocks'] || []).map(({ start, end }) => ({
        key: task.id + '/' + start + '/' + end,
        task,
        courseEnds: s.plan[task.id].courseEnds,
        start,
        end,
      })),
    )
    .sort((a, b) => a.start.localeCompare(b.start))
  const [selection, pick] = useState(() => new Set(rows.map((t) => t.key)))
  const days = groupBy(rows, (r) => r.start.slice(0, 10)).map(([day, list]) => ({
    day,
    list,
    closing: !review && list.length > 1 && sharedCourseEnd(list.map((r) => r.courseEnds)),
  }))
  const [busy, wait] = useState(false)
  const chosen = rows.filter((row) => selection.has(row.key))
  const amount = chosen.reduce((sum, r) => sum + (stamp(r.end) - stamp(r.start)) / 60000, 0)
  const courses = new Set(rows.map((r) => r.task.course).filter(Boolean))
  const short = review ? [] : tasks.filter((task) => s.plan?.[task.id]?.unscheduled > 0)
  const save = async () => {
    if (!chosen.length || busy) return
    wait(true)
    try {
      const batch = chosen.map(({ task, start, end }) => ({ id: task.id, start, end }))
      await run('reserve', batch, '已安排 ' + batch.length + ' 个时段', true)
      goto('日历', { id: batch[0].id, at: batch[0].start })
    } catch {
      await run('state').catch(() => {})
    } finally {
      wait(false)
    }
  }
  return (
    <>
      <section className="main-scroll plan-choices">
        {days.map(({ day, list, closing }) => (
          <div key={day}>
            <h3>
              {relative(day)}
              <span>{weekDay(day)}</span>
              {closing && (
                <span title={courseAdvice(closing)}>
                  {day >= closing ? '核对提交入口' : monthDay(closing) + '结课'}
                </span>
              )}
            </h3>
            {list.map((row) => (
              <label key={row.key} className="slot-row">
                <input
                  type="checkbox"
                  disabled={busy}
                  checked={selection.has(row.key)}
                  onChange={() =>
                    pick((old) => {
                      const next = new Set(old)
                      if (next.has(row.key)) next.delete(row.key)
                      else next.add(row.key)
                      return next
                    })
                  }
                />
                <time>
                  {clock(row.start)}–{clock(row.end)}
                </time>
                <span title={row.task.title}>
                  {review ? row.task.course || row.task.title : row.task.title}
                </span>
                {review && (
                  <small>
                    {monthDay(row.task.due)} {clock(row.task.due)} 考试
                  </small>
                )}
                {!review && !closing && row.courseEnds && (
                  <small title={courseAdvice(row.courseEnds)}>
                    {day >= row.courseEnds ? '核对提交入口' : monthDay(row.courseEnds) + '结课'}
                  </small>
                )}
                {!review &&
                  (!row.courseEnds || closing) &&
                  courses.size > 1 &&
                  row.task.course &&
                  !row.task.title.includes(row.task.course) && (
                    <small title={row.task.course}>{row.task.course}</small>
                  )}
              </label>
            ))}
          </div>
        ))}
        {!!short.length && (
          <div>
            <h3>空档不足</h3>
            {short.map((t) => (
              <div key={t.id} className="slot-row unfilled">
                <span>{t.title}</span>
                <small>
                  {s.plan[t.id].reason === '缺少连续空档' ? '需连续 ' : '还需 '}
                  {duration(s.plan[t.id].unscheduled)}
                </small>
              </div>
            ))}
          </div>
        )}
        {!rows.length && !short.length && (
          <Empty icon={<CalendarDays />}>未来七天暂无待安排的任务</Empty>
        )}
      </section>
      <footer className="dialog-foot">
        {!!rows.length && (
          <button
            className="quiet"
            disabled={busy}
            onClick={() =>
              pick(new Set(chosen.length === rows.length ? [] : rows.map((t) => t.key)))
            }
          >
            {chosen.length === rows.length ? '取消全选' : '全选'}
          </button>
        )}
        <div className="grow" />
        {!!amount && <span className="minor">{duration(amount)}</span>}
        {rows.length ? (
          <button className="primary" disabled={!chosen.length || busy} onClick={save}>
            {busy ? <Spinner /> : <Check />}安排 {chosen.length} 个时段
          </button>
        ) : (
          <button className="plain" onClick={() => goto('日历')}>
            查看日历
          </button>
        )}
      </footer>
    </>
  )
}
