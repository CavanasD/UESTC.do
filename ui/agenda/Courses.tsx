import { useState, useMemo, useEffect, type CSSProperties } from 'react'
import { CalendarDays, GraduationCap, RefreshCw, LogIn, Settings2, NotebookPen } from 'lucide-react'
import {
  validMonday,
  validTerm,
  weekOf,
  termLabel,
  estimatedStart,
  periods,
  bells,
  termOf,
} from '../../src/terms.mjs'
import { shift, cn } from '../../src/dates.mjs'
import {
  useCampus,
  examRules,
  days,
  tint,
  asClass,
  sameSlot,
  monthDay,
  ordered,
  isActive,
  isCandidate,
  shortTitle,
  timeSpan,
  stateOf,
  labels,
} from '../model'
import { Header, Empty, Tabs, Button, Select, Arrows, Popup, Spinner } from '../components/controls'
import { Grades, GradeRange } from './Grades'
import { CourseAlerts } from '../components/CourseAlerts'
import { Priority, Venue, Seat } from '../components/TaskBadges'
import { Selection } from './Selection'
import { Mooc, MoocRefresh } from './Mooc'
import { moocTerms } from './moocOverview'
import type { Lesson, Task } from '../types'

function Exams({ term }: { term: string }) {
  const { s, edit } = useCampus()
  const [filter, set] = useState('全部')
  const exams = s.tasks
    .filter(
      (t) =>
        t.kind === '考试' &&
        !isCandidate(t) &&
        (t.learning?.term
          ? t.learning.term === term
          : t.examTerm || t.due
            ? (validTerm(t.examTerm) ? t.examTerm : termOf(t.examTerm || t.due)) === term
            : term === s.timetable.current),
    )
    .sort((a, b) => Number(isActive(s, b)) - Number(isActive(s, a)) || ordered(a, b))
  const types = ['全部', '期末考试', '期中考试', '补缓考']
  if (exams.some((t) => t.deadlineOnly)) types.push('线上考试')
  const test = (t: Task, type: string) =>
    type === '全部' || (type === '线上考试' ? t.deadlineOnly : t.examType === type)
  const selected = types.includes(filter) ? filter : '全部'
  const list = exams.filter((t) => test(t, selected))
  return (
    <div className="exam-view main-scroll">
      <div className="line-tabs">
        {types.map((n) => (
          <button key={n} aria-pressed={n === selected} onClick={() => set(n)}>
            {n}
            <span>{exams.filter((t) => test(t, n)).length}</span>
          </button>
        ))}
      </div>
      {list.length ? (
        <div className="exam-table">
          <div>
            <span>科目</span>
            <span>时间</span>
            <span>地点</span>
            <span>座位</span>
            <span>状态</span>
          </div>
          {list.map((t) => (
            <button key={t.id} onClick={() => edit(t)} className={isActive(s, t) ? '' : 'past'}>
              <div>
                <div className="exam-name">
                  <strong>{shortTitle(t)}</strong>
                  {isActive(s, t) && <Priority task={t} />}
                </div>
                <small title={examRules(t) || undefined}>
                  {t.deadlineOnly ? t.source : t.examType || '考试'}
                </small>
              </div>
              <div>
                <strong>{t.due ? monthDay(t.due) : isActive(s, t) ? '时间待定' : '—'}</strong>
                <small>
                  {t.due ? timeSpan(t) : examRules(t)}
                  {t.deadlineOnly && t.due ? ' 截止' : ''}
                </small>
              </div>
              {t.place ? <Venue place={t.place} /> : <span>{t.deadlineOnly ? '线上' : '—'}</span>}
              {t.seat ? <Seat seat={t.seat} /> : <span>—</span>}
              <span className={isActive(s, t) ? 'accent' : ''}>
                {isActive(s, t) ? (t.due ? '待考' : '待确认') : labels[stateOf(s, t)]}
              </span>
            </button>
          ))}
        </div>
      ) : (
        <Empty icon={<NotebookPen />}>本学期暂无{filter === '全部' ? '考试' : filter}安排</Empty>
      )}
    </div>
  )
}
function Grid({
  index,
  rows,
  first,
  select,
}: {
  index: number
  rows: Lesson[]
  first: string
  select: (x: Lesson) => void
}) {
  const { now } = useCampus()
  const week = days(shift(first, (index - 1) * 7))
  const grouped = new Map<string, Lesson[]>()
  for (const lesson of rows) {
    const key = lesson.due.slice(0, 10)
    if (!grouped.has(key)) grouped.set(key, [])
    grouped.get(key).push(lesson)
  }
  return (
    <div className="course-scroll">
      <div className="course-board">
        <div className="course-times">
          <span>节次</span>
          {periods.map((v, k) => (
            <div key={v} className={k === 4 || k === 8 ? 'break' : ''} title={v + '–' + bells[k]}>
              <strong>{k + 1}</strong>
              <small>{v}</small>
            </div>
          ))}
        </div>
        {week.map((d, i) => {
          const slots = grouped.get(d) || []
          return (
            <div className={'course-day' + (now.startsWith(d) ? ' today' : '')} key={d}>
              <div className="course-date">
                周{cn[i]}
                <b>{Number(d.slice(-2))}</b>
              </div>
              {periods.map((p, k) => (
                <span key={p} style={{ gridColumn: 1, gridRow: k + 2 }} />
              ))}
              {slots.map((l, j) => {
                const peers = slots.filter(
                  (x) => x.period <= l.lastPeriod && x.lastPeriod >= l.period,
                )
                const width = 100 / Math.max(1, peers.length)
                const start = l.period || 1,
                  end = l.lastPeriod || start
                const style: CSSProperties = {
                  gridColumn: 1,
                  gridRow: start + 1 + ' / ' + (end + 2),
                  marginLeft: peers.indexOf(l) * width + '%',
                  width: 'calc(' + width + '% - 6px)',
                }
                return (
                  <button
                    className={'lesson ' + tint({ ...l, kind: '课程' })}
                    key={l.identity || j}
                    style={style}
                    onClick={() => select(l)}
                    title={[l.title, l.place, l.due?.slice(11) + '–' + l.ends?.slice(11)]
                      .filter(Boolean)
                      .join(' · ')}
                  >
                    <strong>{l.course}</strong>
                    {end > start && <span>{l.place}</span>}
                  </button>
                )
              })}
            </div>
          )
        })}
      </div>
    </div>
  )
}

export function Courses() {
  const { s, run, now, edit, goto } = useCampus()
  const tm = s.timetable,
    term = tm.selected || tm.current,
    table = tm.courses[term]
  const [tab, select] = useState('课程')
  const [platform, choosePlatform] = useState('')
  const [busy, load] = useState(false)
  const [problem, tell] = useState('')
  const [range, setRange] = useState('')
  const [assessment, setAssessment] = useState<string | null>(null)
  const evaluating = assessment !== null
  const gradeKey = assessment ?? (range || term)
  const [gradeRefresh, refreshGrades] = useState(0)
  const [readingGrades, gradeBusy] = useState(false)
  const [menu, open] = useState<HTMLElement>(null)
  const today = now.slice(0, 10)
  const first = table?.first || tm.starts[term] || estimatedStart(term)
  const [custom, adjust] = useState(first)
  const [index, set] = useState(1)
  const currentWeek = weekOf(first, today)
  const lessons = table?.lessons || []
  const max = Math.max(20, ...lessons.map((l) => l.week || 0))
  const actual = lessons.find((l) => l.week >= currentWeek)?.week
  useEffect(() => {
    set(
      currentWeek > 0 && currentWeek <= max && lessons.some((l) => l.week === currentWeek)
        ? currentWeek
        : actual || Math.max(1, ...lessons.map((t) => t.week || 1)),
    )
    adjust(first)
  }, [term, first, lessons.length])
  const options = useMemo(() => {
    const start = Number(today.slice(0, 4))
    const years = s.demo
      ? []
      : Array.from({ length: 10 }, (_, i) => start + 1 - i).flatMap((y) => [y + '-1', y + '-2'])
    const keys = Array.from(
      new Set([
        tm.current,
        term,
        ...tm.terms,
        ...(tab === '选课' ? s.courses.terms : []),
        ...(!s.demo || tab === '成绩' ? s.academic.gradeTerms || [] : []),
        ...moocTerms(s),
        ...Object.keys(tm.courses),
        ...years,
      ]),
    )
      .sort()
      .reverse()
    return keys.map(
      (k) =>
        [k, termLabel(k).replace(' 学年 · ', ' ') + (tm.current === k ? ' · 当前' : '')] as [
          string,
          string,
        ],
    )
  }, [
    term,
    tm.terms,
    tm.courses,
    tm.current,
    tab,
    s.courses.terms,
    s.academic.gradeTerms,
    s.demo,
    s.learning,
    s.tasks,
    s.demo,
    today,
  ])
  const view = async (key: string, force = false) => {
    if (key !== term) setRange('')
    load(true)
    tell('')
    try {
      await run('viewTerm', { key, force, fetchClasses: tab === '课程' })
    } catch (e) {
      tell(e.message.split('Error: ').at(-1))
    } finally {
      load(false)
    }
  }
  const rows = lessons.filter((l) => l.week === index)
  const week = shift(first, (index - 1) * 7)
  const college = s.academic.enabled && !s.academic.expired && !s.academic.verification
  const confirmFirst = async () => {
    try {
      await run('semester', { key: term, first: custom }, '首周已更新')
      open(null)
    } catch {}
  }
  const elections =
    tab === '选课'
      ? s.tasks.filter(
          (t) =>
            (t.kind === '选课' ||
              (t.source === '成电教务' &&
                t.kind === '通知' &&
                /选课|退课|补选|选中/.test(t.title))) &&
            termOf(t.due || today) === term,
        )
      : []
  const refreshing =
    busy ||
    s.academic.busy ||
    (tab === '成绩' && readingGrades) ||
    (tab === '选课' && s.courses.busy)
  const update = () => {
    if (tab === '选课' && (s.demo || college)) return run('courseRefresh')
    if (!college) return run('loginAcademic')
    if (tab === '成绩') return refreshGrades((n) => n + 1)
    return tab === '课程' ? view(term, true) : run('syncAcademic')
  }
  return (
    <>
      <Header
        title={tab === '课程' ? '课表' : tab}
        syncAction={
          tab === '慕课' ? (
            <MoocRefresh platform={platform} term={term} />
          ) : (
            <Button
              label={
                college || s.demo
                  ? tab === '选课'
                    ? '刷新选课'
                    : '刷新教务'
                  : s.academic.verification
                    ? '继续浏览器验证'
                    : s.academic.enabled
                      ? '重新登录教务'
                      : '连接成电教务'
              }
              disabled={refreshing}
              onClick={update}
            >
              {college || s.demo || refreshing ? (
                <RefreshCw className={refreshing ? 'spin' : ''} />
              ) : (
                <LogIn className={s.academic.enabled ? 'accent' : ''} />
              )}
            </Button>
          )
        }
      >
        {tab === '成绩' ? (
          <GradeRange
            value={gradeKey}
            options={options}
            onChange={evaluating ? setAssessment : setRange}
          />
        ) : (
          <Select
            label="选择学期"
            className="term-select"
            value={term}
            onChange={view}
            options={options}
          />
        )}
        <Tabs
          label="课表视图"
          className="course-tabs"
          value={tab}
          onChange={(next) => {
            open(null)
            if (next !== '成绩') setAssessment(null)
            select(next)
          }}
          items={['课程', '慕课', '考试', '选课', '成绩']}
        />
      </Header>
      <main className="page">
        {menu && (
          <Popup anchor={menu} width={244} align="right" onClose={() => open(null)}>
            <div className="term-options">
              <label>
                首周周一
                <input
                  aria-label="首周周一"
                  type="date"
                  value={custom}
                  step={7}
                  min={shift(estimatedStart(term), -70)}
                  max={shift(estimatedStart(term), 70)}
                  onChange={(e) => adjust(e.target.value)}
                />
              </label>
              <button
                className="primary"
                disabled={!validMonday(term, custom)}
                onClick={confirmFirst}
              >
                确认首周
              </button>
              <CourseAlerts term={term} />
            </div>
          </Popup>
        )}
        {tab === '成绩' ? (
          <Grades
            evaluate={evaluating}
            toggle={() => setAssessment(evaluating ? null : 'all')}
            term={
              gradeKey === 'all'
                ? term
                : gradeKey.startsWith('year:')
                  ? gradeKey.slice(5) + '-1'
                  : gradeKey
            }
            scope={gradeKey === 'all' ? 'all' : gradeKey.startsWith('year:') ? 'year' : 'term'}
            refresh={gradeRefresh}
            retry={update}
            onBusy={gradeBusy}
          />
        ) : tab === '慕课' ? (
          <Mooc key={term} term={term} platform={platform} choosePlatform={choosePlatform} />
        ) : tab === '考试' ? (
          <Exams term={term} />
        ) : tab === '选课' ? (
          <Selection key={term} term={term} college={s.demo || college} elections={elections} />
        ) : busy && !table ? (
          <Empty icon={<Spinner />}>正在读取课表</Empty>
        ) : !table ? (
          <Empty
            icon={<GraduationCap />}
            action={
              <button className="primary" onClick={update}>
                {college ? '读取该学期' : '连接成电教务'}
              </button>
            }
          >
            {problem || '暂无本学期课表'}
          </Empty>
        ) : (
          <>
            <div className="week-pager">
              <Select
                label="选择周次"
                value={String(index)}
                onChange={(v) => set(Number(v))}
                options={Array.from(
                  { length: max },
                  (_, i) => [String(i + 1), '第 ' + (i + 1) + ' 周'] as [string, string],
                )}
              />
              <Arrows label="周" move={(n) => set(Math.max(1, Math.min(max, index + n)))} />
              <span>
                {monthDay(week)} – {monthDay(shift(week, 6))}
              </span>
              {currentWeek >= 1 && currentWeek <= max && index !== currentWeek && (
                <button className="link" onClick={() => set(currentWeek)}>
                  本周
                </button>
              )}
              <div className="grow" />
              {table.estimated && (
                <button className="alert" onClick={(e) => open(e.currentTarget)}>
                  确认首周
                </button>
              )}
              <span>
                {new Set(lessons.map((l) => l.course)).size} 门 · 本周 {rows.length} 次课
              </span>
              {!s.demo && (
                <Button
                  label="学期设置"
                  aria-expanded={!!menu}
                  onClick={(e) => open(menu ? null : e.currentTarget)}
                >
                  <Settings2 />
                </Button>
              )}
              <Button label="在日历中查看" onClick={() => goto('日历', week)}>
                <CalendarDays />
              </Button>
            </div>
            <Grid
              first={first}
              index={index}
              rows={rows}
              select={(lesson) =>
                edit(
                  s.tasks.find((t) => t.kind === '课程' && sameSlot(t) === sameSlot(lesson)) ||
                    asClass(lesson, term),
                )
              }
            />
          </>
        )}
      </main>
    </>
  )
}
