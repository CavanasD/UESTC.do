import { AlarmClock, Bell, CalendarDays } from 'lucide-react'
import { canSnooze } from '../../src/dates.mjs'
import { useCampus, ordered, isActive, relative, sharedCourseEnd } from '../model'
import { Close, Modal } from './controls'
import { TaskRow } from './TaskRow'
import type { Task } from '../types'

export function Reminders({ ids, onClose }: { ids: string[]; onClose: () => void }) {
  const { s, byId, goto, run } = useCampus()
  const tasks = ids
    .map((id) => byId.get(id))
    .filter((t): t is Task => !!t)
    .sort(ordered)
  const first = tasks[0]
  const closing = sharedCourseEnd(tasks.map((t) => s.plan?.[t.id]?.courseEnds))
  const snooze = tasks.filter((t) => isActive(s, t) && canSnooze(t))
  const later = async () => {
    try {
      await run('bulk', { op: 'later', ids: snooze.map((t) => t.id) }, '10 分钟后提醒', true)
      onClose()
    } catch {}
  }
  return (
    <Modal label="日程提醒" onClose={onClose} className="reminders-sheet">
      <header className="dialog-head">
        <Bell size={16} />
        <strong>
          {closing && relative(closing) + '结课 · '}
          {tasks.length > 1 ? tasks.length + ' 项提醒' : '提醒'}
        </strong>
        <div className="grow" />
        <Close action={onClose} />
      </header>
      <section className="main-scroll">
        {tasks.length ? (
          tasks.map((t) => <TaskRow key={t.id} task={t} compact sharedEnd={closing} />)
        ) : (
          <p>事项已移除</p>
        )}
      </section>
      {(!!first?.due || !!snooze.length) && (
        <footer className="dialog-foot">
          {first?.due && (
            <button className="quiet" onClick={() => goto('日历', { id: first.id, at: first.due })}>
              <CalendarDays />
              在日历中查看
            </button>
          )}
          <div className="grow" />
          {snooze.length > 0 && (
            <button className="plain" onClick={later}>
              <AlarmClock />
              {snooze.length < tasks.length ? snooze.length + ' 项 · ' : ''}10 分钟后提醒
            </button>
          )}
        </footer>
      )}
    </Modal>
  )
}
