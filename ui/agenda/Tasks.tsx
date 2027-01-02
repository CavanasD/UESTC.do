import { useState } from 'react'
import {
  ListFilter,
  ListChecks,
  CheckCheck,
  ArrowDownWideNarrow,
  ClipboardCheck,
  X,
  ArrowRight,
} from 'lucide-react'
import { Header, Button, Empty, Select, Popup } from '../components/controls'
import { TaskRow } from '../components/TaskRow'
import {
  useCampus,
  stateOf,
  isActive,
  isPast,
  isCandidate,
  groupBy,
  matches,
  ordered,
  rank,
  relative,
  monthTitle,
} from '../model'
import type { Task } from '../types'
import { shift } from '../../src/dates.mjs'
import { isAssignment } from '../../src/attention.mjs'

export function Tasks() {
  const { s, now, notify, run } = useCampus()
  const [tab, set] = useState('未完成'),
    [query, search] = useState(''),
    [kind, filter] = useState('全部类型'),
    [sort, order] = useState('按时间'),
    [source, choose] = useState('所有来源')
  const [selection, pick] = useState<Set<string>>(null)
  const [menu, open] = useState<HTMLElement>(null)
  const filtered = kind !== '全部类型' || source !== '所有来源'
  const [limit, more] = useState(100)
  const today = now.slice(0, 10)
  const items = s.tasks.filter((t) => !isCandidate(t))
  const from = (t: Task) => (t.source?.startsWith('QQ') ? 'QQ 群聊' : t.source?.split(' · ')[0])
  const sources = Array.from(new Set(items.map(from))).filter(Boolean)
  const list = items.filter(
    (t) =>
      (kind === '全部类型' || (isAssignment(t) ? '作业' : t.kind) === kind) &&
      (source === '所有来源' || from(t) === source) &&
      matches(t, query),
  )
  const groups: Record<string, (t: Task) => boolean> = {
    未完成: (t) => isActive(s, t),
    已提交: (t) => stateOf(s, t) === 'submitted',
    已完成: (t) => stateOf(s, t) === 'done',
    已截止: (t) => isPast(s, t),
    全部: () => true,
  }
  const active = list.filter(groups[tab])
  const archive = ['已提交', '已完成', '已截止'].includes(tab)
  const timeline = (a: Task, b: Task) => (archive && a.due && b.due ? ordered(b, a) : ordered(a, b))
  const visible = active
    .sort((a, b) =>
      sort === '智能排序'
        ? rank(s, a, b)
        : sort === '最近添加'
          ? b.created - a.created
          : timeline(a, b),
    )
    .slice(0, limit)
  const title = (t: Task) => {
    if (sort === '按课程') return t.course || '其他'
    if (sort === '智能排序')
      return archive
        ? tab
        : (s.plan?.[t.id]?.priority || 0) >= 75
          ? '优先处理'
          : (s.plan?.[t.id]?.priority || 0) >= 45
            ? '近期安排'
            : '稍后'
    if (sort === '最近添加') return '最近添加'
    const d = t.due?.slice(0, 10)
    return !d
      ? '未定时间'
      : archive
        ? monthTitle(d)
        : d < today
          ? '过去'
          : d <= shift(today, 1)
            ? relative(d)
            : d <= shift(today, 7)
              ? '未来七天'
              : monthTitle(d)
  }
  const resetFilters = () => {
    filter('全部类型')
    choose('所有来源')
  }
  const clear = () => {
    search('')
    resetFilters()
  }
  const finish = async () => {
    if (!selection.size) return
    const ids = [...selection]
    try {
      await run('bulk', { ids, op: 'done' })
      pick(null)
      notify('已完成 ' + ids.length + ' 项', true)
    } catch {}
  }
  return (
    <>
      <Header title="待办" filter={{ label: '搜索待办', query, change: search }}>
        <Button
          label={selection ? '取消多选' : '多选'}
          aria-pressed={!!selection}
          onClick={() => pick(selection ? null : new Set())}
        >
          {selection ? <X /> : <ListChecks />}
        </Button>
      </Header>
      <div className="tasks-layout">
        <div className="filters">
          <div className="line-tabs">
            {Object.keys(groups).map((n) => (
              <button
                key={n}
                aria-pressed={n === tab}
                onClick={() => {
                  set(n)
                  more(100)
                  pick(null)
                }}
              >
                {n}
                <span>{list.filter(groups[n]).length}</span>
              </button>
            ))}
          </div>
          <div className="filterbar">
            <Button
              className={'filter-button' + (filtered ? ' filtered' : '')}
              label="筛选"
              aria-expanded={!!menu}
              onClick={(e) => open(menu ? null : e.currentTarget)}
            >
              <ListFilter />
            </Button>
            <div className="sort-order">
              <ArrowDownWideNarrow size={15} />
              <Select
                label="排序"
                options={['按时间', '智能排序', '按课程', '最近添加']}
                value={sort}
                onChange={order}
              />
            </div>
          </div>
        </div>
        {menu && (
          <Popup anchor={menu} width={240} align="right" onClose={() => open(null)}>
            <div className="filter-menu">
              <div>
                类型
                <Select
                  label="筛选类型"
                  value={kind}
                  options={['全部类型', '待办', '作业', '日程', '课程', '考试', '选课', '通知']}
                  onChange={filter}
                />
              </div>
              <div>
                来源
                <Select
                  label="按来源筛选"
                  value={source}
                  options={['所有来源', ...sources]}
                  onChange={choose}
                />
              </div>
              {filtered && (
                <button className="link" onClick={resetFilters}>
                  重置筛选
                </button>
              )}
            </div>
          </Popup>
        )}
        {filtered && (
          <div className="applied-filters">
            {kind !== '全部类型' && (
              <button className="tiny selected" onClick={() => filter('全部类型')}>
                {kind} <X />
              </button>
            )}
            {source !== '所有来源' && (
              <button className="tiny selected" onClick={() => choose('所有来源')}>
                {source} <X />
              </button>
            )}
          </div>
        )}
        <div className="main-scroll" key={tab + sort}>
          {!visible.length && (
            <Empty
              icon={<ClipboardCheck />}
              action={
                (query || kind !== '全部类型' || source !== '所有来源') && (
                  <button className="link" onClick={clear}>
                    清空筛选
                  </button>
                )
              }
            >
              {query ? '未找到匹配项' : '暂无' + (tab === '全部' ? '' : tab) + '事项'}
            </Empty>
          )}
          {groupBy(visible, title).map(([group, rows]) => (
            <section className="task-section" key={group}>
              <div className="subhead">
                <h3>
                  {group}
                  <span>{rows.length}</span>
                </h3>
              </div>
              {rows.map((t) =>
                selection ? (
                  <label className="select-row" key={t.id}>
                    <input
                      type="checkbox"
                      disabled={!isActive(s, t)}
                      checked={selection.has(t.id)}
                      onChange={(e) => {
                        const n = new Set(selection)
                        e.target.checked ? n.add(t.id) : n.delete(t.id)
                        pick(n)
                      }}
                    />
                    <strong>{t.title}</strong>
                    <span>{t.due?.replace('T', ' ')}</span>
                  </label>
                ) : (
                  <TaskRow
                    task={t}
                    key={t.id}
                    extra={sort === '智能排序' ? s.plan?.[t.id]?.reason : ''}
                  />
                ),
              )}
            </section>
          ))}
          {visible.length < active.length && (
            <button className="line-add" onClick={() => more(limit + 100)}>
              展开更多 <ArrowRight size={15} />
            </button>
          )}
        </div>
        {selection && (
          <footer className="bulk">
            <span>已选 {selection.size} 项</span>
            <button
              onClick={() => pick(new Set(visible.filter((t) => isActive(s, t)).map((t) => t.id)))}
            >
              全选当前待办
            </button>
            <button className="primary" disabled={!selection.size} onClick={finish}>
              <CheckCheck />
              标记完成
            </button>
          </footer>
        )}
      </div>
    </>
  )
}
