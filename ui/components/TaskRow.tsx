import { useRef, useState } from 'react'
import {
  ArrowUpRight,
  CalendarClock,
  Check,
  Clock3,
  Ellipsis,
  GraduationCap,
  NotebookPen,
  AlarmClock,
  BookOpen,
  RotateCcw,
  Trash2,
  TriangleAlert,
  Copy,
} from 'lucide-react'
import type { Task } from '../types'
import { canSnooze } from '../../src/dates.mjs'
import {
  useCampus,
  courseAdvice,
  examRules,
  stateOf,
  labels,
  isDone,
  confirmed,
  isPast,
  displayKind,
  publicationDate,
  syncTime,
  shortTitle,
  tint,
  origin,
  relative,
  timeSpan,
  clock,
} from '../model'
import { Button, Popup, MenuItem } from './controls'
import { Priority, Venue, Seat } from './TaskBadges'
import { isAssignment, deadlineLabel } from '../../src/attention.mjs'

export function Tick({ task: t }: { task: Task }) {
  const { run, s, edit } = useCampus()
  const done = isDone(s, t)
  const [checking, animate] = useState(false)
  const pending = useRef(false)
  const past = isPast(s, t)
  const locked = t.virtual || past || confirmed(t) || t.state === 'submitted' || t.state === 'inbox'
  const description = t.virtual || locked ? '查看' : done ? '恢复' : '完成'
  const action = async () => {
    if (locked) return edit(t)
    if (pending.current) return
    pending.current = true
    animate(true)
    try {
      await run(
        'action',
        { id: t.id, op: done ? 'open' : 'done' },
        done ? '已恢复' : '已完成',
        true,
      )
    } catch {
    } finally {
      pending.current = false
      animate(false)
    }
  }
  const glyph =
    t.kind === '考试' ? (
      <NotebookPen />
    ) : t.kind === '课程' ? (
      <BookOpen />
    ) : t.kind === '日程' ? (
      <CalendarClock />
    ) : t.kind === '选课' ? (
      <GraduationCap />
    ) : null
  return (
    <button
      className={
        'tick ' +
        tint(t) +
        (checking ? ' checking' : '') +
        (done ? ' done' : '') +
        (locked ? ' locked' : '')
      }
      title={description}
      aria-label={description + ' ' + t.title}
      onClick={action}
    >
      {done || checking ? (
        <i>
          <Check />
        </i>
      ) : (
        glyph || (
          <i>
            <Check />
          </i>
        )
      )}
    </button>
  )
}
export function TaskRow({
  task: t,
  withDay = true,
  extra,
  open,
  compact = false,
  sharedEnd,
}: {
  task: Task
  withDay?: boolean
  extra?: string
  open?: () => void
  compact?: boolean
  sharedEnd?: string
}) {
  const { s, edit, run, now } = useCampus()
  const plan = s.plan?.[t.id],
    state = stateOf(s, t),
    done = isDone(s, t),
    past = isPast(s, t)
  const [menu, show] = useState<HTMLElement>(null)
  const title = shortTitle(t)
  const assignment = isAssignment(t)
  const deadline = s.deadlines?.find((entry) => entry.id === t.id)
  const subtitle = [
    (!compact || !t.place) && t.course && !title.includes(t.course) && t.course,
    examRules(t),
    t.source !== '手动添加' && t.source !== '成电教务' && origin(t),
  ]
    .filter(Boolean)
    .join(' · ')
  const today = now.slice(0, 10)
  const closing = plan?.courseEnds !== sharedEnd && plan?.courseEnds
  const reason = (() => {
    if (past || done) return extra
    if (plan?.conflict) return '时间冲突'
    if (plan?.slack != null && plan.slack < 60) return plan.reason
    if (closing) return relative(closing, today) + '结课'
    return extra
  })()
  const alert = state === 'overdue' || state === 'late' || !!plan?.conflict || !!deadline
  const due = t.due
    ? [withDay && relative(t.due, today), timeSpan(t) || (!withDay && '全天')]
        .filter(Boolean)
        .join(' ')
    : t.kind === '考试'
      ? '时间待定'
      : ''
  const inspect = () => (open ? open() : edit(t))
  const act = async (op: string, text: string) => {
    show(null)
    await run('action', { id: t.id, op }, text, true).catch(() => {})
  }
  return (
    <div
      className={
        'task ' +
        tint(t) +
        (done ? ' done' : '') +
        (past ? ' past' : '') +
        (compact ? ' compact' : '') +
        (menu ? ' popup-open' : '')
      }
      data-kind={t.kind}
    >
      <Tick task={t} />
      <button className="task-body" onClick={inspect}>
        <div className="task-copy">
          <div className="line-title">
            <strong>{title}</strong>
            {!past && !done && <Priority task={t} />}
            {deadline && <span className="chip closing">{deadlineLabel(deadline)}</span>}
            {reason && (!deadline || plan?.conflict) && (
              <small
                className={plan?.conflict ? 'alert' : 'advice'}
                data-closing={closing || undefined}
                title={closing ? courseAdvice(closing, today) : undefined}
              >
                {plan?.conflict && <TriangleAlert size={13} />}
                {reason}
              </small>
            )}
          </div>
          {(subtitle || t.place || t.seat || assignment) && (
            <span className="task-context">
              {assignment && <span className="chip homework">作业</span>}
              {t.place && <Venue place={t.place} />}
              {t.seat && <Seat seat={t.seat} />}
              {subtitle && (
                <span className="meta" title={subtitle}>
                  {subtitle}
                </span>
              )}
            </span>
          )}
        </div>
        <div className="task-tail">
          {!compact && (t.kind !== '待办' || !['open', 'overdue', 'inbox'].includes(state)) && (
            <span className={'tag ' + (past || done ? 'muted-tag' : '')}>
              {['open', 'overdue', 'inbox'].includes(state) ? displayKind(t) : labels[state]}
            </span>
          )}
          {due && <time className={alert ? 'alert' : ''}>{due}</time>}
        </div>
      </button>
      {!compact && !t.virtual && (
        <div className="task-actions">
          {t.link && (
            <Button
              label="打开来源"
              onClick={() => run('open', t.learning ? { task: t.id } : t.link)}
            >
              <ArrowUpRight />
            </Button>
          )}
          <Button label="更多操作" onClick={(e) => show(menu ? null : e.currentTarget)}>
            <Ellipsis />
          </Button>
        </div>
      )}
      {menu && (
        <Popup anchor={menu} onClose={() => show(null)} align="right" width={165}>
          <MenuItem
            onClick={() => {
              show(null)
              inspect()
            }}
            icon={<Clock3 />}
          >
            编辑
          </MenuItem>
          {canSnooze(t) && (
            <MenuItem icon={<AlarmClock />} onClick={() => act('later', '10 分钟后提醒')}>
              稍后提醒
            </MenuItem>
          )}
          <MenuItem
            icon={<Copy />}
            onClick={() => {
              show(null)
              edit({
                title: t.title,
                course: t.course,
                place: t.place,
                kind: t.kind,
                deadlineOnly: t.deadlineOnly,
                importance: t.importance,
                assignment: t.assignment,
                due: t.due,
                notes: t.notes,
                reminders: t.reminders,
                ends: t.ends,
              })
            }}
          >
            复制为新事项
          </MenuItem>
          {['dismissed', 'expired'].includes(state) && !t.learning && (
            <MenuItem icon={<RotateCcw />} onClick={() => act('restore', '已恢复到收件箱')}>
              恢复到收件箱
            </MenuItem>
          )}
          <hr />
          <MenuItem icon={<Trash2 />} onClick={() => act('delete', '已删除')}>
            <span className="alert">删除</span>
          </MenuItem>
        </Popup>
      )}
    </div>
  )
}
export function ExamNotice({ task: t }: { task: Task }) {
  const { run } = useCampus()
  if (!t.examNotice) return null
  const { title, link } = t.examNotice
  return (
    <button type="button" className="link" title={title} onClick={() => run('open', link)}>
      学院公告 <ArrowUpRight size={13} />
    </button>
  )
}

export function SourceInfo({ task: t }: { task: Task }) {
  const { run } = useCampus()
  return (
    <footer className="source-info">
      <span>{t.source}</span>
      <time>
        {publicationDate(t)
          ? t.notes
          : t.sent
            ? syncTime(t.sent * 1000)
            : t.learning
              ? syncTime(t.learning.changed)
              : clock(t.due)}
      </time>
      <ExamNotice task={t} />
      {t.link && (
        <button type="button" onClick={() => run('open', t.learning ? { task: t.id } : t.link)}>
          {t.examNotice ? '教务系统' : publicationDate(t) ? '查看原文' : '打开来源'}{' '}
          <ArrowUpRight size={13} />
        </button>
      )}
    </footer>
  )
}
