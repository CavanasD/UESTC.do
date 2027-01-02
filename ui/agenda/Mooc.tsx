import { useMemo, useState } from 'react'
import {
  ArrowUpRight,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CircleDashed,
  Clock3,
  LogIn,
  RefreshCw,
  Send,
  Settings2,
} from 'lucide-react'
import { Button, Close, Empty, Modal, Select } from '../components/controls'
import {
  clock,
  examRules,
  isActive,
  isDone,
  labels,
  monthDay,
  relative,
  stateOf,
  useCampus,
} from '../model'
import { courseTint } from '../calendar/colors'
import { courseNameKey } from '../../src/course-name.mjs'
import { overview } from '../../src/learning/links.mjs'
import { campusMooc, campusCourses } from '../../src/learning/campus-links.mjs'
import { stamp } from '../../src/dates.mjs'
import { moocCourses, moocSites, type MoocCourse } from './moocOverview'
import type { AppState, Task } from '../types'

type Scope = { term: string; platform: string }
const sites = (platform: string) => (platform ? [platform] : moocSites)
const browserList = (s: AppState, site: string) => {
  const info = s.learning[site]
  if (info?.via === 'browser' && (!info.follow?.connected || info.appLogin || info.follow.login))
    return site === campusMooc ? campusCourses : overview
  return ''
}

export function MoocRefresh({ platform, term }: Scope) {
  const { s, run, settings, notify, promptLogin } = useCampus()
  const [waiting, wait] = useState(false)
  const selected = sites(platform)
  const connected = selected.filter((site) => s.learning[site]?.follow?.connected)
  const browser = selected.find((site) => browserList(s, site))
  const external = !connected.length && browser
  const busy = waiting || selected.some((site) => s.learning[site]?.follow?.busy)
  const historical = term !== s.timetable.current
  async function sync() {
    if (external) return void run('open', browserList(s, external))
    if (!connected.length) return platform ? void run('portal', platform) : settings('学习平台')
    wait(true)
    try {
      const results = await Promise.allSettled(connected.map((site) => run('moocSync', { site })))
      const failures: string[] = []
      let count = 0
      for (const [i, result] of results.entries()) {
        if (result.status !== 'fulfilled' || !result.value) continue
        const { login, mismatch, failed } = result.value
        if (login) return promptLogin(connected[i])
        if (mismatch) return notify('慕课平台学期与当前学期不符', 'error')
        if (failed) failures.push(connected[i])
        count++
      }
      if (failures.length) notify(failures.join('、') + ' · 部分课程未同步', 'error')
      else if (count === connected.length) notify((count === 1 ? connected[0] : '慕课') + '已同步')
    } finally {
      wait(false)
    }
  }
  return (
    <Button
      label={
        historical
          ? '仅查看已同步的记录'
          : external
            ? '在浏览器打开' + external
            : connected.length
              ? '刷新' + (connected.length === 1 ? connected[0] : '慕课')
              : '连接慕课'
      }
      disabled={historical || busy}
      onClick={sync}
    >
      {connected.length || historical ? (
        <RefreshCw className={busy ? 'spin' : ''} />
      ) : external ? (
        <ArrowUpRight />
      ) : (
        <LogIn />
      )}
    </Button>
  )
}

function Progress({ course: c, tasks = false }: { course: MoocCourse; tasks?: boolean }) {
  const published = !tasks && c.learned
  const { done, total } = published || { done: c.completed + c.submitted, total: c.tasks.length }
  if (!total) return null
  const ratio = done === total ? 100 : Math.min(99, Math.round((done / total) * 100))
  const name = published ? '学习进度' : '任务进度'
  return (
    <div className="mooc-progress">
      <div>
        {name}
        <span>
          {done} / {total}
        </span>
        <b>{ratio}%</b>
      </div>
      <div
        className="mooc-track"
        role="progressbar"
        aria-label={c.name + ' · ' + name}
        aria-valuenow={done}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuetext={done + ' / ' + total}
      >
        <i style={{ width: (100 * done) / total + '%' }} />
      </div>
    </div>
  )
}

function TaskLine({ task: t, detail = false }: { task: Task; detail?: boolean }) {
  const { s, now, edit } = useCampus()
  const state = stateOf(s, t)
  const pending = isActive(s, t)
  const Icon = pending
    ? CircleDashed
    : state === 'submitted'
      ? Send
      : isDone(s, t)
        ? CheckCircle2
        : Clock3
  const date = [relative(t.due, now.slice(0, 10)), clock(t.due)].filter(Boolean).join(' ')
  const meta = [date && date + ' 截止', examRules(t)].filter(Boolean).join(' · ')
  const urgent = pending && t.due && stamp(t.due) - stamp(now) <= 86400000
  const tag = !detail && state === 'open' && date ? date : labels[state]
  return (
    <button
      type="button"
      className={
        'mooc-task ' +
        (urgent ? 'urgent' : pending ? 'pending' : isDone(s, t) ? 'complete' : 'ended')
      }
      title={[t.title, meta, labels[state]].filter(Boolean).join(' · ')}
      onClick={() => edit(t)}
    >
      <Icon size={15} aria-hidden />
      <span>
        {t.title}
        {detail && meta && <small>{meta}</small>}
      </span>
      <em>{tag}</em>
    </button>
  )
}

function PlatformLink({ course: c }: { course: MoocCourse }) {
  const { s, run } = useCampus()
  if (s.demo) return null
  const browser = browserList(s, c.site)
  return (
    <Button
      label={c.list ? '打开课程 · ' + c.name : '打开' + c.site}
      onClick={() =>
        browser
          ? run('open', c.list || browser)
          : run('portal', c.list ? { site: c.site, list: c.list } : c.site)
      }
    >
      <ArrowUpRight />
    </Button>
  )
}

function Subtitle({ course: c }: { course: MoocCourse }) {
  return (
    <small>
      {c.site}
      {c.missed ? (
        <span className="alert"> · 列表未同步</span>
      ) : c.closed ? (
        ' · 已结课'
      ) : c.ends ? (
        ' · ' + monthDay(c.ends) + '结课'
      ) : (
        ''
      )}
    </small>
  )
}

function CourseSheet({
  course: c,
  tone,
  close,
}: {
  course: MoocCourse
  tone: string
  close: () => void
}) {
  return (
    <Modal label={c.name + ' · 课程任务'} className={'mooc-sheet ' + tone} onClose={close}>
      <header>
        <div>
          <h2>{c.name}</h2>
          <Subtitle course={c} />
        </div>
        <PlatformLink course={c} />
        <Close action={close} />
      </header>
      <div className="mooc-metrics">
        <Progress course={c} />
        {c.learned && <Progress course={c} tasks />}
      </div>
      <div className="main-scroll">
        {c.tasks.length ? (
          c.tasks.map((t) => <TaskLine key={t.id} task={t} detail />)
        ) : (
          <p>{c.missed ? '作业列表未同步' : '暂无作业记录'}</p>
        )}
      </div>
    </Modal>
  )
}

const statuses = ['全部', '待完成', '已提交', '已完成', '已截止'] as const
type Filter = (typeof statuses)[number]
function inFilter(s: AppState, t: Task, filter: Filter) {
  if (filter === '全部') return true
  if (filter === '待完成') return isActive(s, t)
  if (filter === '已截止') return !isActive(s, t) && !isDone(s, t)
  return labels[stateOf(s, t)] === filter
}

function CourseCard({
  course: c,
  filter,
  tone,
  open,
}: {
  course: MoocCourse
  filter: Filter
  tone: string
  open: () => void
}) {
  const { s } = useCampus()
  const rows =
    filter === '全部' && c.pending.length
      ? c.pending
      : c.tasks.filter((t) => inFilter(s, t, filter))
  const counts = [
    c.pending.length && c.pending.length + ' 待完成',
    c.submitted && c.submitted + ' 已提交',
    c.completed && c.completed + ' 已完成',
    c.expired && c.expired + ' 已截止',
  ].filter(Boolean)
  return (
    <article className={'mooc-card ' + tone}>
      <header>
        <button onClick={open} title={c.name}>
          <h3>{c.name}</h3>
          <Subtitle course={c} />
        </button>
        <PlatformLink course={c} />
      </header>
      <Progress course={c} />
      <div className="mooc-list">
        {rows.slice(0, 3).map((t) => (
          <TaskLine key={t.id} task={t} />
        ))}
      </div>
      <button className="mooc-all" onClick={open} aria-label={c.name + ' · 全部任务'}>
        <span>{counts.join(' · ') || (c.missed ? '作业列表未同步' : '暂无作业记录')}</span>
        {rows.length > 3 ? '还有 ' + (rows.length - 3) + ' 项' : '详情'}
        <ChevronRight size={13} />
      </button>
    </article>
  )
}

export function Mooc({
  term,
  platform,
  choosePlatform,
}: Scope & { choosePlatform: (site: string) => void }) {
  const { s, now, settings, run, promptLogin } = useCampus()
  const [filter, select] = useState<Filter>('全部')
  const [id, inspect] = useState('')
  const today = now.slice(0, 10)
  const courses = useMemo(
    () => moocCourses(s, term, today).filter((c) => !platform || c.site === platform),
    [s, term, today, platform],
  )
  const tasks = courses.flatMap((c) => c.tasks)
  const selected = courses.find((c) => c.id === id)
  const tones = useMemo(
    () => new Map(s.timetable.courses[term]?.lessons.map((l) => [courseNameKey(l.course), l.tone])),
    [s.timetable.courses, term],
  )
  const tone = (c: MoocCourse) => tones.get(courseNameKey(c.name)) || courseTint({ course: c.name })
  const matches = courses.filter(
    (c) => filter === '全部' || c.tasks.some((t) => inFilter(s, t, filter)),
  )
  const cards = matches.filter((c) => c.tasks.length || c.learned || c.missed)
  const quiet = matches.filter((c) => !c.tasks.length && !c.learned && !c.missed)
  const selectedSites = sites(platform)
  const login = selectedSites.find((site) => {
    const info = s.learning[site]
    return browserList(s, site) ? info.browserLogin : info?.follow?.login || info?.appLogin
  })
  const loaded = selectedSites.some((site) => s.learning[site]?.last)
  const current = term === s.timetable.current
  const needsSetup = current && !s.demo && !loaded
  const configure = () => (platform ? run('portal', platform) : settings('学习平台'))
  return (
    <>
      <div className="mooc-tools">
        {tasks.length || filter !== '全部' ? (
          <div className="line-tabs" role="group" aria-label="任务状态">
            {statuses.map((k) => (
              <button key={k} aria-pressed={filter === k} onClick={() => select(k)}>
                {k}
                <span>{tasks.filter((t) => inFilter(s, t, k)).length}</span>
              </button>
            ))}
          </div>
        ) : (
          <span>{courses.length ? courses.length + ' 门课程' : '课程进度'}</span>
        )}
        <div className="grow" />
        <Select
          label="慕课平台"
          value={platform}
          onChange={(site) => {
            choosePlatform(site)
            select('全部')
          }}
          options={[['', '全部平台'], ...moocSites]}
        />
        {!s.demo && (
          <Button label="管理学习平台" onClick={() => settings('学习平台')}>
            <Settings2 />
          </Button>
        )}
      </div>
      {login && current && !s.demo && (
        <div className="mooc-status">
          {login}需要登录
          <button
            className="link"
            onClick={() =>
              browserList(s, login) ? run('open', browserList(s, login)) : promptLogin(login, true)
            }
          >
            登录
          </button>
        </div>
      )}
      {matches.length ? (
        <div className="mooc-view main-scroll" key={filter + platform}>
          <div className="mooc-grid">
            {cards.map((c) => (
              <CourseCard
                key={c.id}
                course={c}
                tone={tone(c)}
                filter={filter}
                open={() => inspect(c.id)}
              />
            ))}
          </div>
          {!!quiet.length && (
            <details className="mooc-quiet" open={!cards.length}>
              <summary>
                <ChevronDown size={14} />
                暂无作业记录 <span>{quiet.length} 门</span>
              </summary>
              <div className="mooc-grid">
                {quiet.map((c) => (
                  <article key={c.id}>
                    <button onClick={() => inspect(c.id)} title={c.name}>
                      <h3>{c.name}</h3>
                      <Subtitle course={c} />
                    </button>
                    <PlatformLink course={c} />
                  </article>
                ))}
              </div>
            </details>
          )}
        </div>
      ) : (
        <Empty
          icon={<BookOpen />}
          action={
            needsSetup && (
              <button className="primary" onClick={configure}>
                连接{platform || '慕课'}
              </button>
            )
          }
        >
          {filter === '全部' ? '本学期暂无慕课记录' : '暂无' + filter + '的任务'}
        </Empty>
      )}
      {selected && (
        <CourseSheet course={selected} tone={tone(selected)} close={() => inspect('')} />
      )}
    </>
  )
}
