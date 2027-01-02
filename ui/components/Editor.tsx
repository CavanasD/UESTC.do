import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  Clock3,
  CalendarDays,
  MapPin,
  BookOpen,
  Bell,
  Armchair,
  ChevronDown,
  Trash2,
  ArrowUpRight,
  Timer,
  Repeat2,
  Link2,
  ArrowRight,
  Sparkles,
  Plus,
  X,
} from 'lucide-react'
import { defaults, date, stamp, when, shift } from '../../src/dates.mjs'
import {
  importanceOf,
  importanceNames,
  isAssignment,
  isScheduledExam,
  warningMinutes,
} from '../../src/attention.mjs'
import { Priority } from './TaskBadges'
import {
  useCampus,
  courseAdvice,
  examRules,
  relative,
  weekDay,
  timeSpan,
  clock,
  endOf,
  isFixed,
  labels,
  stateOf,
  retime,
  tint,
  duration,
  shortcut,
} from '../model'
import { Close, Modal, Button, Select, Spinner } from './controls'
import { SourceInfo } from './TaskRow'
import { CourseAlerts } from './CourseAlerts'
import type { Task } from '../types'
const offsets = [0, 5, 10, 15, 30, 60, 90, 120, 180, 720, 1440, 2880, 4320, 10080]
const remindLabel = (v: number) =>
  v === 0
    ? '准时'
    : v % 1440 === 0
      ? v / 1440 + ' 天前'
      : v % 60 === 0
        ? v / 60 + ' 小时前'
        : v + ' 分钟前'
const kinds = Object.keys(defaults).flatMap((k) => (k === '待办' ? [k, '作业'] : [k]))
const examKinds = kinds.flatMap((k) => (k === '考试' ? [k, '线上考试'] : [k]))

function ClassInfo({ initial, onClose }: { initial: Task; onClose: () => void }) {
  const { goto, edit } = useCampus()
  return (
    <Modal label="课程详情" onClose={onClose} className="editor">
      <header className="dialog-head">
        <span className={'tag ' + tint(initial)}>课程</span>
        <div className="grow" />
        <Close action={onClose} />
      </header>
      <section className="lesson-summary">
        <h2>{initial.course}</h2>
        <p>
          <CalendarDays />
          {relative(initial.due)} {timeSpan(initial)}
        </p>
        <p>
          <Clock3 />第 {initial.week} 周 · 第 {initial.period}–{initial.lastPeriod} 节
        </p>
        <p>
          <MapPin />
          {initial.place || '教室待定'}
        </p>
        <CourseAlerts term={initial.courseTerm} />
      </section>
      <footer className="dialog-foot">
        <button
          className="quiet"
          onClick={() => {
            onClose()
            goto('日历', { id: initial.id, at: initial.due })
          }}
        >
          日历 <ArrowUpRight />
        </button>
        <div className="grow" />
        <button
          className="primary"
          onClick={() => edit({ course: initial.course, due: initial.due })}
        >
          <Plus />
          添加待办
        </button>
      </footer>
    </Modal>
  )
}

export function Editor({ initial, onClose }: { initial: Partial<Task>; onClose: () => void }) {
  const { s, run, organize, goto } = useCampus()
  const fresh = !initial.id,
    inbox =
      initial.state === 'inbox' &&
      initial.decision?.action !== 'cancel' &&
      !initial.decision?.related
  const kind = initial.kind || '待办'
  const [v, set] = useState<Task>(
    () =>
      ({
        title: '',
        kind,
        course: '',
        due: '',
        place: '',
        notes: '',
        link: '',
        important: false,
        minutes: 0,
        reminders: [...defaults[kind]],
        ...initial,
        ends: initial.examEnd || initial.ends || (fresh && isFixed(initial) ? endOf(initial) : ''),
        examEnd: '',
      }) as Task,
  )
  const [saving, wait] = useState(false),
    [error, tell] = useState(''),
    [remove, ask] = useState(false)
  const [more, expand] = useState(!!initial.notes || !!initial.link || !!initial.series)
  const [repeat, weekly] = useState(1),
    [every, freq] = useState(1),
    [tip, suggest] = useState<any>()
  const [auto, smart] = useState(fresh)
  const input = useRef<HTMLInputElement>(null)
  const hasClock = v.due?.length === 16
  const day = v.due?.slice(0, 10) || ''
  const schedule = !!v.ends || isFixed(v)
  const fixedWarnings = warningMinutes(v)
  const level = importanceOf(v)
  const allowOnline = !v.learning && !v.source?.startsWith('成电教务')
  const checkDate = !!initial.decision?.weekdayConflict
  const alternate = initial.decision?.alternateDay
  const dates =
    alternate && initial.due ? [initial.due.slice(0, 10), alternate] : [date(), shift(date(), 1)]
  const plan = !fresh && s.plan?.[initial.id]
  const suggested = plan?.blocks?.[0]
  const unchanged =
    initial.due === v.due &&
    (initial.examEnd || initial.ends || '') === v.ends &&
    initial.title === v.title &&
    initial.course === v.course &&
    initial.kind === v.kind &&
    !!initial.deadlineOnly === !!v.deadlineOnly &&
    initial.notes === v.notes &&
    initial.place === v.place &&
    initial.seat === v.seat &&
    initial.assignment === v.assignment &&
    importanceOf(initial) === level &&
    (initial.minutes || 0) === (v.minutes || 0) &&
    initial.link === v.link &&
    initial.reminders?.join() === v.reminders?.join()
  const courses = Array.from(
    new Set([
      ...s.tasks.map((x) => x.course),
      ...Object.values(s.timetable.courses).flatMap((x) => x.lessons.map((t) => t.course)),
    ]),
  )
    .filter(Boolean)
    .sort()
  const change = (data: Partial<Task>) => {
    set((prev) => ({ ...prev, ...data }))
    tell('')
  }
  const changeDate = (newDate: string) => {
    const next = retime(v, newDate)
    if (schedule && newDate.length === 16 && !next.ends) next.ends = endOf(next)
    change({ due: newDate, ends: next.ends })
  }
  const changeKind = (value: string) => {
    if (v.parentId) return
    const name = value === '线上考试' ? '考试' : value === '作业' ? '待办' : value
    const deadlineOnly = value === '作业' || (allowOnline && value === '线上考试')
    const data = { ...v, kind: name, ends: '', deadlineOnly }
    const ends = isFixed(data) && hasClock ? v.ends || endOf(data) : ''
    if (name !== '课程') weekly(1)
    change({
      kind: name,
      assignment: name === '待办' ? value === '作业' : undefined,
      ends,
      deadlineOnly,
      reminders: [...defaults[name]],
    })
  }
  useEffect(() => {
    if (!auto || !fresh || v.title.trim().length < 3) {
      suggest(null)
      return
    }
    let stopped = false
    suggest(null)
    const timer = setTimeout(async () => {
      try {
        const result = await window.campus.invoke('analyze', { text: v.title, course: v.course })
        if (!stopped) suggest(result[0]?.due && !result[0].weekdayConflict ? result[0] : null)
      } catch {}
    }, 240)
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [auto, v.title, v.course])
  const apply = () => {
    if (!tip) return
    const kind = tip.kind === '待办' && v.kind !== '待办' ? v.kind : tip.kind
    const deadlineOnly =
      (kind === '考试' || kind === '待办') &&
      !tip.end &&
      (tip.deadlineOnly || (tip.kind === '待办' && v.deadlineOnly))
    const scheduled = { due: tip.due, kind, deadlineOnly }
    const previous = retime(v, tip.due)
    change({
      title: tip.title || v.title,
      due: tip.due,
      kind,
      deadlineOnly,
      ends: tip.end || (isFixed(scheduled) ? previous.ends || endOf(scheduled) : ''),
      place: tip.place || v.place,
      reminders: kind === v.kind ? v.reminders : [...defaults[kind]],
    })
    smart(false)
  }
  const save = async (e?: FormEvent) => {
    e?.preventDefault()
    if (saving) return
    if (!v.title.trim()) {
      input.current?.focus()
      tell('请填写标题')
      return
    }
    if (v.ends && v.ends <= v.due) {
      tell('结束时间需晚于开始时间')
      return
    }
    wait(true)
    try {
      const data = { ...v, reminders: hasClock ? v.reminders : [], ends: v.ends || '' }
      await run(
        repeat > 1 ? 'repeat' : 'save',
        {
          data,
          count: repeat,
          every,
          accept: inbox,
          confirmDate: checkDate,
          source: fresh ? initial.source : undefined,
        },
        inbox ? '已加入待办' : fresh ? '已添加' : '已保存',
        true,
      )
      onClose()
    } catch (e) {
      tell(e.message.split('Error: ').at(-1))
    } finally {
      wait(false)
    }
  }
  const del = async (op: string) => {
    try {
      await run('action', { id: v.id, op }, op === 'series' ? '已删除后续课程' : '已删除', true)
      onClose()
    } catch {}
  }
  if (initial.virtual) return <ClassInfo initial={initial as Task} onClose={onClose} />
  return (
    <Modal label={fresh ? '新建待办' : '编辑事项'} onClose={onClose} className="editor">
      <form
        onSubmit={save}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
            e.preventDefault()
            void save()
          }
        }}
      >
        <header className="dialog-head">
          {v.parentId ? (
            <span className="tag aqua">专注时段</span>
          ) : v.learning ? (
            <span className="chip homework">作业</span>
          ) : (
            <Select
              className={'kind-picker ' + tint(v)}
              options={allowOnline ? examKinds : kinds}
              label="事项类型"
              value={
                isAssignment(v)
                  ? '作业'
                  : allowOnline && v.kind === '考试' && v.deadlineOnly
                    ? '线上考试'
                    : v.kind
              }
              onChange={changeKind}
            />
          )}
          {!fresh && <span className="minor">{labels[stateOf(s, initial as Task)]}</span>}
          <div className="grow" />
          {isScheduledExam(v) ? (
            <Priority task={v} />
          ) : (
            <Select
              label="优先级"
              className={'importance-picker level-' + level}
              options={importanceNames.map((n, i) => [String(i), n])}
              value={String(level)}
              onChange={(n) => change({ importance: Number(n), important: Number(n) > 0 })}
            />
          )}
          <Close action={onClose} />
        </header>
        <div className="edit-fields main-scroll">
          <input
            className="title-field"
            ref={input}
            data-focus
            aria-label="标题"
            placeholder="要做什么？"
            maxLength={120}
            value={v.title}
            onChange={(e) => change({ title: e.target.value })}
          />
          {tip && auto && (tip.due !== v.due || tip.place) && (
            <div className="smart-line">
              <button type="button" className="link" onClick={apply}>
                <Sparkles />
                {relative(tip.due)} {clock(tip.due)} {tip.end && '–' + clock(tip.end)} {tip.place}
                <ArrowRight />
              </button>
              <Button label="忽略建议" onClick={() => smart(false)}>
                <X />
              </Button>
            </div>
          )}
          {checkDate && <div className="smart-line minor flag">原文的日期与星期不符</div>}
          <div className="field date-field">
            <CalendarDays />
            <input
              aria-label="日期"
              type="date"
              min="2000-01-01"
              max="2099-12-31"
              value={day}
              onChange={(e) =>
                changeDate(
                  e.target.value ? e.target.value + (hasClock ? 'T' + clock(v.due) : '') : '',
                )
              }
            />
            {dates.map((d) => (
              <button
                type="button"
                key={d}
                className={'tiny' + (day === d ? ' selected' : '')}
                aria-pressed={day === d}
                onClick={() => changeDate(d + (hasClock ? 'T' + clock(v.due) : ''))}
              >
                {alternate
                  ? Number(d.slice(5, 7)) + '/' + Number(d.slice(8, 10)) + ' ' + weekDay(d)
                  : relative(d)}
              </button>
            ))}
            <div className="grow" />
            {v.due && (
              <Button label="清除日期" onClick={() => changeDate('')}>
                <X />
              </Button>
            )}
          </div>
          <div className="field time-field">
            <Clock3 />
            {hasClock ? (
              <>
                <input
                  aria-label="时间"
                  type="time"
                  value={clock(v.due)}
                  onChange={(e) => changeDate(e.target.value ? day + 'T' + e.target.value : day)}
                />
                {(v.deadlineOnly || isAssignment(v)) && <span className="minor">截止</span>}
                {v.ends ? (
                  <>
                    <span>至</span>
                    <input
                      aria-label="结束时间"
                      type="time"
                      value={clock(v.ends)}
                      onChange={(e) => {
                        const val = e.target.value
                        change({
                          ends: val ? (val <= clock(v.due) ? shift(day, 1) : day) + 'T' + val : '',
                        })
                      }}
                    />
                    {v.ends.slice(0, 10) !== day && <span className="minor">次日</span>}
                  </>
                ) : (
                  !v.deadlineOnly &&
                  !isAssignment(v) && (
                    <button
                      type="button"
                      className="tiny"
                      onClick={() => change({ ends: when(stamp(v.due) + 3600000) })}
                    >
                      结束时间
                    </button>
                  )
                )}
                <div className="grow" />
                <Button label="设为全天" onClick={() => changeDate(day)}>
                  <X />
                </Button>
              </>
            ) : (
              <button
                className="placeholder"
                type="button"
                onClick={() => changeDate((day || date()) + 'T' + (schedule ? '09:00' : '22:00'))}
              >
                {day ? '全天 · 添加时间' : '添加时间'}
              </button>
            )}
          </div>
          <label className="field">
            <BookOpen />
            <input
              list="course-picks"
              aria-label="课程"
              maxLength={80}
              placeholder="关联课程"
              value={v.course}
              onChange={(e) => change({ course: e.target.value })}
            />
          </label>
          <datalist id="course-picks">
            {courses.map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
          <label className="field">
            <MapPin />
            <input
              aria-label="地点"
              maxLength={100}
              value={v.place}
              placeholder="地点"
              onChange={(e) => change({ place: e.target.value })}
            />
          </label>
          {isScheduledExam(v) && (
            <label className="field seat-field">
              <Armchair />
              <input
                aria-label="座位号"
                maxLength={24}
                placeholder="座位号"
                value={v.seat || ''}
                onChange={(e) => change({ seat: e.target.value })}
              />
            </label>
          )}
          {examRules(v) && (
            <div className="field">
              <Timer />
              <span>{examRules(v)}</span>
            </div>
          )}
          {!schedule && !v.learning?.limitMinutes && ['待办', '考试'].includes(v.kind) && (
            <div className="field">
              <Timer />
              <label>预计耗时</label>
              <Select
                label="预计耗时"
                value={String(v.minutes || 0)}
                options={Array.from(new Set([0, 15, 30, 45, 60, 90, 120, 180, 240, v.minutes || 0]))
                  .sort((a, b) => a - b)
                  .map(
                    (n) =>
                      [
                        String(n),
                        n
                          ? duration(n)
                          : plan?.estimated && !v.minutes
                            ? '自动 · ' + duration(plan.estimated)
                            : '自动',
                      ] as [string, string],
                  )}
                onChange={(n) => change({ minutes: Number(n) })}
              />
            </div>
          )}
          {suggested && unchanged && !schedule && (
            <div className="field slot-suggestion">
              <Sparkles />
              <span>
                {relative(suggested.start)} {clock(suggested.start)}–{clock(suggested.end)}
              </span>
              <div className="grow" />
              <button
                type="button"
                className="link"
                onClick={async () => {
                  try {
                    await run('reserve', { id: initial.id, ...suggested }, '已安排专注时间', true)
                    goto('日历', { id: initial.id, at: suggested.start })
                  } catch {}
                }}
              >
                安排专注
              </button>
            </div>
          )}
          {hasClock && (
            <div className="field">
              <Bell />
              <div className="reminders">
                {fixedWarnings.length > 0 && (
                  <span className="chip closing" title="作业自动提醒">
                    {fixedWarnings.join(' / ')} 分钟前
                  </span>
                )}
                {v.reminders
                  .filter((n) => !fixedWarnings.includes(n))
                  .map((n) => (
                    <button
                      type="button"
                      className="tiny"
                      key={n}
                      onClick={() => change({ reminders: v.reminders.filter((m) => m !== n) })}
                    >
                      {remindLabel(n)}
                      <X />
                    </button>
                  ))}
                {v.reminders.length < 10 && (
                  <Select
                    value=""
                    label="添加提醒"
                    onChange={(n) =>
                      change({ reminders: [...v.reminders, Number(n)].sort((a, b) => b - a) })
                    }
                  >
                    <option value="" disabled>
                      {v.reminders.length || fixedWarnings.length ? '+ 提醒' : '添加提醒'}
                    </option>
                    {offsets
                      .filter(
                        (n) =>
                          !v.reminders.includes(n) &&
                          !fixedWarnings.includes(n) &&
                          !(fixedWarnings.length && !n),
                      )
                      .map((n) => (
                        <option value={n} key={n}>
                          {remindLabel(n)}
                        </option>
                      ))}
                  </Select>
                )}
              </div>
            </div>
          )}
          {fresh && v.kind === '课程' && hasClock && (
            <div className="field">
              <Repeat2 />
              <Select
                value={String(every)}
                label="上课频率"
                options={[
                  ['1', '每周'],
                  ['2', '隔周'],
                ]}
                onChange={(n) => freq(Number(n))}
              />
              <Select
                value={String(repeat)}
                label="重复次数"
                options={Array.from(
                  { length: 26 },
                  (_, i) =>
                    [String(i + 1), i ? '共 ' + (i + 1) + ' 次' : '单次课'] as [string, string],
                )}
                onChange={(n) => weekly(Number(n))}
              />
            </div>
          )}
          <button
            type="button"
            className="group-button"
            aria-expanded={more}
            onClick={() => expand(!more)}
          >
            <ChevronDown />
            备注与链接
          </button>
          {more && (
            <div className="extra">
              <textarea
                placeholder="备注"
                rows={3}
                aria-label="备注"
                maxLength={1800}
                value={v.notes}
                onChange={(e) => change({ notes: e.target.value })}
              />
              <label className="field">
                <Link2 />
                <input
                  aria-label="链接"
                  placeholder="https://"
                  value={v.link}
                  onChange={(e) => change({ link: e.target.value })}
                />
              </label>
            </div>
          )}
          {(!fresh || v.source) && <SourceInfo task={v} />}
          {v.learning && (
            <p className="minor">
              {(unchanged && courseAdvice(plan?.courseEnds)) || v.learning.reason}
            </p>
          )}
          {error && (
            <p role="alert" className="alert">
              {error}
            </p>
          )}
        </div>
        <footer className="dialog-foot">
          {remove ? (
            <>
              <button type="button" className="quiet" onClick={() => ask(false)}>
                取消
              </button>
              <div className="grow" />
              {v.series && (
                <button type="button" className="plain" onClick={() => del('series')}>
                  删除本次及后续
                </button>
              )}
              <button type="button" className="primary danger" onClick={() => del('delete')}>
                确认删除
              </button>
            </>
          ) : (
            <>
              {!fresh && (
                <Button label="删除" onClick={() => ask(true)}>
                  <Trash2 />
                </Button>
              )}
              {!!plan?.review?.length && unchanged && (
                <button type="button" className="link" onClick={() => organize([initial.id])}>
                  安排复习
                </button>
              )}
              <div className="grow" />
              <button type="button" className="quiet" onClick={onClose}>
                取消
              </button>
              <button type="submit" className="primary" disabled={saving}>
                {saving && <Spinner />}
                {inbox ? '加入待办' : '保存'}
                <kbd>{shortcut(s.platform === 'darwin')}↵</kbd>
              </button>
            </>
          )}
        </footer>
      </form>
    </Modal>
  )
}
