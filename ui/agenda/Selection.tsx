import { useEffect, useState } from 'react'
import { ArrowUpRight, BookOpen, Heart, HeartOff, Trash2 } from 'lucide-react'
import { cn } from '../../src/dates.mjs'
import { termLabel } from '../../src/terms.mjs'
import { useCampus, errorText } from '../model'
import { Empty, Spinner } from '../components/controls'
import type { CourseState, CourseCandidate, CourseWish, Task } from '../types'

export function Selection({
  term,
  college,
  elections,
}: {
  term: string
  college: boolean
  elections: Task[]
}) {
  const { s, run, edit } = useCampus()
  const { busy, at, revision, terms } = s.courses
  const [data, setData] = useState<CourseState | null>(null)
  const [problem, tell] = useState('')
  const [text, search] = useState('')
  const [editing, editWish] = useState(false)
  const [limit, show] = useState(50)
  const running = busy || editing
  const updated = s.timetable.courses[term]?.updated
  useEffect(() => {
    if (college && !at && !busy) void run('courseRefresh')
  }, [college, at, busy, run])
  useEffect(() => {
    let active = true
    if (college && at) {
      run('courseCatalog', { term }).then(
        (state) => {
          if (!active) return
          setData(state)
          tell('')
        },
        (e) => {
          if (active) tell(errorText(e))
        },
      )
    }
    return () => {
      active = false
    }
  }, [college, term, updated, revision, at, run])
  const act = async (action: Record<string, unknown>) => {
    editWish(true)
    try {
      await run('courseWish', { ...action, term })
    } catch {
      // The global message already reports the failure.
    } finally {
      editWish(false)
    }
  }
  const other = terms.find((key) => key !== term)
  const portal = !s.demo && college && (
    <button className="link" onClick={() => run('portal', '成电教务')}>
      进入教务 <ArrowUpRight size={14} />
    </button>
  )
  if (!college)
    return (
      <Empty
        icon={<BookOpen />}
        action={
          <button className="primary" onClick={() => run('loginAcademic')}>
            连接成电教务
          </button>
        }
      >
        连接教务后查看可选课程
      </Empty>
    )
  if (!data && !problem) return <Empty icon={<Spinner />}>正在读取选课平台</Empty>
  const message = problem || data?.problem
  const needle = text.trim().toLowerCase()
  const courses = (data?.courses || []).filter((c: CourseCandidate) => {
    if (!needle) return true
    return [c.name, c.code, c.teachers, c.campus, c.profileName, c.remark]
      .filter(Boolean)
      .some((v) => String(v).toLowerCase().includes(needle))
  })
  const wishes: CourseWish[] = data?.wishlist || []
  const arrangeText = (c: CourseCandidate) =>
    c.arrange
      .map((a) =>
        [
          '周' + (cn[a.weekDay - 1] || a.weekDay),
          `${a.startUnit}-${a.endUnit}节`,
          a.weekStateText,
          a.rooms,
        ]
          .filter(Boolean)
          .join(' '),
      )
      .join('；') || '未安排时间'
  const toggle = (c: CourseCandidate) =>
    c.wished
      ? act({ type: 'remove', id: 'p' + c.profileId + ':l' + c.id })
      : act({ type: 'add', lessonId: c.id, profileId: c.profileId })
  return (
    <div className="main-scroll course-pick">
      {message && <p className="warning">{message}</p>}
      {!!wishes.length && (
        <>
          <div className="subhead">
            <h3>
              心愿单 <span>{wishes.length}</span>
            </h3>
          </div>
          <div className="wish-list">
            {wishes.map((w) => (
              <div className={`pick-row wish-row${w.available ? ' open' : ''}`} key={w.id}>
                <div className="pick-main">
                  <strong>{w.name || w.code}</strong>
                  <small>{[w.code, w.teachers, w.campus].filter(Boolean).join(' · ')}</small>
                  <div className="pick-tags">
                    {w.elected ? (
                      <span className="tag ok">已选</span>
                    ) : w.available && w.remaining != null ? (
                      <span className="tag ok">有名额 · 余 {w.remaining}</span>
                    ) : w.full ? (
                      <span className="tag bad">已满</span>
                    ) : w.found ? (
                      <span className="tag">名额待定</span>
                    ) : (
                      <span className="tag">未在列表</span>
                    )}
                    {w.priority ? <span className="tag">优先级 {w.priority}</span> : null}
                  </div>
                </div>
                <button
                  className="quiet"
                  disabled={running}
                  onClick={() => act({ type: 'remove', id: w.id })}
                  title="移出心愿单"
                >
                  <Trash2 size={15} />
                </button>
              </div>
            ))}
          </div>
        </>
      )}
      {data?.open ? (
        <>
          <div className="subhead">
            <h3>
              可选课程 <span>{courses.length}</span>
            </h3>
            <input
              type="search"
              className="course-search"
              placeholder="课程、代码或教师"
              value={text}
              onChange={(e) => {
                search(e.target.value)
                show(50)
              }}
              aria-label="搜索可选课程"
            />
            {portal}
          </div>
          {courses.length ? (
            <div className="pick-list">
              {courses.slice(0, limit).map((c: CourseCandidate) => (
                <div
                  className={`pick-row${c.full ? ' full' : ''}${c.conflict ? ' conflict' : ''}`}
                  key={`${c.profileId}:${c.id}`}
                >
                  <div className="pick-main">
                    <div className="pick-title">
                      <strong>{c.name}</strong>
                      <small>
                        {[c.code, `${c.credits || 0} 学分`, c.courseTypeName]
                          .filter(Boolean)
                          .join(' · ')}
                      </small>
                    </div>
                    <small>
                      {[c.teachers, c.campus, c.profileName].filter(Boolean).join(' · ')}
                    </small>
                    <small>
                      {arrangeText(c)}
                      {c.places && !arrangeText(c).includes(c.places) ? ` · ${c.places}` : ''}
                    </small>
                    <div className="pick-tags">
                      {c.elected && <span className="tag ok">已选</span>}

                      {c.crossCollege && <span className="tag">跨专业</span>}
                      {c.isRestudy && <span className="tag">重修</span>}
                      {c.conflict && (
                        <span className="tag bad">
                          冲突{c.conflictsWith?.length ? `：${c.conflictsWith.join('、')}` : ''}
                        </span>
                      )}
                      {c.weight != null && <span className="tag">权重 {c.weight}</span>}
                    </div>
                  </div>
                  <div className="pick-side">
                    <span className={c.full ? 'bad' : c.remaining != null ? 'ok' : ''}>
                      {c.remaining != null ? (c.full ? '已满' : `余 ${c.remaining}`) : '名额待定'}
                    </span>
                    <button
                      className={c.wished ? 'quiet' : 'wish-add'}
                      disabled={running}
                      onClick={() => toggle(c)}
                    >
                      {c.wished ? <HeartOff size={15} /> : <Heart size={15} />}
                      {c.wished ? '移出' : '加入心愿'}
                    </button>
                  </div>
                </div>
              ))}
              {limit < courses.length && (
                <button className="link" onClick={() => show(limit + 50)}>
                  查看更多
                </button>
              )}
            </div>
          ) : (
            <Empty icon={<BookOpen />}>{needle ? '没有匹配的课程' : '当前平台没有可选课程'}</Empty>
          )}
        </>
      ) : (
        !message && (
          <Empty
            icon={<BookOpen />}
            action={
              other ? (
                <button
                  className="link"
                  onClick={() => run('viewTerm', { key: other, fetchClasses: false })}
                >
                  查看{termLabel(other).replace(' 学年 · ', ' ')} <ArrowUpRight size={14} />
                </button>
              ) : (
                portal
              )
            }
          >
            {other ? '所选学期暂无可选课程' : '选课暂未开放'}
          </Empty>
        )
      )}
      {!!elections.length && (
        <>
          <div className="subhead">
            <h3>选课动态</h3>
          </div>
          {elections.map((t) => (
            <button className="log-item" onClick={() => edit(t)} key={t.id}>
              {t.title}
              <time>{t.due?.replace('T', ' ')}</time>
            </button>
          ))}
        </>
      )}
    </div>
  )
}
