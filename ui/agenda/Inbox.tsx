import { useState } from 'react'
import { stamp } from '../../src/dates.mjs'
import {
  Inbox as InboxIcon,
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronsRight,
  MessageCircle,
  Search,
  Sparkles,
  Undo2,
  BookMarked,
  CalendarClock,
  ChevronRight,
  MapPin,
  RefreshCw,
} from 'lucide-react'
import type { Task } from '../types'
import {
  useCampus,
  origin,
  publicationDate,
  syncTime,
  tint,
  displayKind,
  relative,
  monthDay,
  weekDay,
  timeSpan,
  matches,
  labels,
} from '../model'
import { Header, Button, Empty, Select } from '../components/controls'
import { SourceInfo } from '../components/TaskRow'

function receivedAt(t: Task) {
  const day = publicationDate(t)
  return day ? stamp(day) : t.sent ? t.sent * 1000 : t.created
}
function messageDate(t: Task) {
  const day = publicationDate(t)
  if (!day) return syncTime(receivedAt(t))
  return Date.now() - stamp(day) < 60 * 86400000 ? monthDay(day) : relative(day)
}

function Detail({ task: t, history }: { task: Task; history: boolean }) {
  const { s, edit, run, byId, organize, goto } = useCampus()
  const exam = byId.get(t.noticeFor)
  const [target, choose] = useState(t.decision?.related || '')
  const ref = byId.get(target)
  const compatible = (a: Task) =>
    a.id !== t.id &&
    ['open', 'late'].includes(a.state) &&
    !a.parentId &&
    (a.kind !== '考试' || t.kind !== '考试' || !!a.deadlineOnly === !!t.deadlineOnly)
  const linked = ref && compatible(ref)
  const checkDate = !!t.decision?.weekdayConflict
  const other = t.decision?.alternateDay
  const notes = t.decision?.reasons.filter((r) =>
    ['时间不一致', '有多个相似事项', '按原时间推算', '后续补充', '重复通知'].includes(r),
  )
  const change = t.decision?.action === 'cancel' ? '取消安排' : '更新安排'
  const submit = async () => {
    if (checkDate) return edit(t)
    if (linked)
      await run('merge', { id: t.id, target, data: t }, '已' + change, true).catch(() => {})
    else if (t.decision?.action !== 'cancel')
      await run('action', { id: t.id, op: 'accept' }, '已加入待办', true).catch(() => {})
  }
  const sources = s.tasks
    .filter(compatible)
    .sort((a, b) => Number(b.course === t.course) - Number(a.course === t.course))
  const message = !publicationDate(t) && t.notes?.trim()
  return (
    <section className="inbox-detail">
      <div className="detail-head">
        <span className={'tag ' + tint(t)} title={t.decision?.reasons.join(' · ')}>
          {displayKind(t)}
        </span>
        <span>{origin(t)}</span>
        <div className="grow" />
        {!history && !s.demo && !exam && (
          <Button label="智能整理" onClick={() => organize([t.id])}>
            <Sparkles />
          </Button>
        )}
        <Button label="查看详情" onClick={() => edit(t)}>
          <ArrowUpRight />
        </Button>
      </div>
      <div className="main-scroll detail-scroll">
        <h2>{t.suggestion?.title || t.title}</h2>
        {t.due && (
          <p>
            <CalendarClock />
            {checkDate ? monthDay(t.due) + ' ' + weekDay(t.due) : relative(t.due)} {timeSpan(t)}
            {t.deadlineOnly && ' 截止'}
            {checkDate && (
              <span className="minor flag">
                {other ? '原文写的是' + weekDay(other) : '日期与星期不符'}
              </span>
            )}
          </p>
        )}
        {t.course && !exam && (
          <p>
            <BookMarked />
            {t.course}
          </p>
        )}
        {t.place && (
          <p>
            <MapPin />
            {t.place}
          </p>
        )}
        {exam && (
          <button
            className="notice-exam"
            onClick={() => (exam.due ? goto('日历', { id: exam.id, at: exam.due }) : edit(exam))}
          >
            <CalendarClock />
            <span>
              <strong>
                {exam.course} · {exam.examType}
              </strong>
              <small>
                {[relative(exam.due), timeSpan(exam), exam.place].filter(Boolean).join('　') ||
                  '时间待定'}
              </small>
            </span>
            <ChevronRight />
          </button>
        )}
        {!!notes?.length && (
          <div className="reason-list">
            {notes.map((r) => (
              <span key={r}>{r}</span>
            ))}
          </div>
        )}
        {t.suggestion && (
          <button
            className="ai-preview"
            onClick={() => run('applyAI', [t.suggestion], '已应用建议', true)}
          >
            <Sparkles />
            {t.suggestion.reason && t.suggestion.reason + ' · '}采用建议
            <ChevronRight />
          </button>
        )}
        {message && (
          <div className="original">
            <h3>{t.source.startsWith('QQ') ? '群消息' : '原文'}</h3>
            <div>{message}</div>
          </div>
        )}
        {!history && (t.change || ref) && (
          <>
            <div className="link-target">
              <h3>{t.decision?.action === 'cancel' ? '将取消' : '关联已有安排'}</h3>
              <Select label="关联待办" value={linked ? target : ''} onChange={choose}>
                <option value="">选择已有待办</option>
                {sources.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.title} {x.due?.replace('T', ' ')}
                  </option>
                ))}
              </Select>
            </div>
            {linked && (
              <div className="compare">
                <span>
                  {ref.due?.replace('T', ' ')} {ref.place}
                </span>
                <ArrowRight />
                <b>
                  {t.decision?.action === 'cancel'
                    ? '取消'
                    : (t.due || ref.due)?.replace('T', ' ') + ' ' + (t.place || ref.place || '')}
                </b>
              </div>
            )}
          </>
        )}
        <SourceInfo task={t} />
      </div>
      <footer className="detail-buttons">
        {history ? (
          <button
            className="plain"
            onClick={() => run('action', { id: t.id, op: 'restore' }, '已移回收件箱', true)}
          >
            <Undo2 />
            恢复
          </button>
        ) : exam ? (
          <>
            <div className="grow" />
            <button
              className="primary"
              onClick={() => run('action', { id: t.id, op: 'dismiss' }, '已移入历史', true)}
            >
              <Check />
              已阅
            </button>
          </>
        ) : (
          <>
            <button
              className="quiet"
              onClick={() => run('action', { id: t.id, op: 'dismiss' }, '已忽略', true)}
            >
              忽略
            </button>
            <div className="grow" />
            {!checkDate && (
              <button className="plain" onClick={() => edit(t)}>
                编辑
              </button>
            )}
            <button
              className={
                'primary' +
                (!checkDate && linked && t.decision?.action === 'cancel' ? ' danger' : '')
              }
              onClick={submit}
              disabled={!checkDate && !linked && t.decision?.action === 'cancel'}
            >
              {checkDate ? <CalendarClock /> : <Check />}
              {checkDate
                ? '核对日期'
                : linked
                  ? change
                  : t.decision?.action === 'cancel'
                    ? '选择原安排'
                    : '加入待办'}
            </button>
          </>
        )}
      </footer>
    </section>
  )
}
export function Inbox() {
  const { s, run, organize, settings } = useCampus()
  const [id, pick] = useState(''),
    [filter, select] = useState('待确认'),
    [query, search] = useState('')
  const queue = s.tasks.filter((t) => t.state === 'inbox')
  const history = filter === '历史'
  const old = s.tasks.filter(
    (t) => t.state === 'dismissed' || (t.state === 'expired' && t.source.startsWith('QQ')),
  )
  const visible = (history ? old : filter === '变更' ? queue.filter((t) => t.change) : queue)
    .filter((t) => matches(t, query))
    .sort((a, b) => receivedAt(b) - receivedAt(a) || b.created - a.created)
  const selected = visible.find((t) => t.id === id) || visible[0]
  const primary = visible.filter(
    (t) =>
      !t.change &&
      t.decision &&
      !t.decision.ambiguous &&
      t.decision.score >= 85 &&
      !!t.due &&
      !t.decision.related,
  )
  return (
    <>
      <Header title="收件箱" meta={queue.length ? queue.length + ' 项待确认' : null}>
        {!s.demo && (
          <button
            className="plain"
            onClick={() => organize(visible.map((t) => t.id))}
            disabled={history || !visible.length}
          >
            <Sparkles />
            智能整理
          </button>
        )}
      </Header>
      <div className="inbox-layout">
        <section className="inbox-list">
          <div className="line-tabs">
            {['待确认', '变更', '历史'].map((x) => (
              <button
                key={x}
                aria-pressed={filter === x}
                onClick={() => {
                  select(x)
                  pick('')
                }}
              >
                {x}
              </button>
            ))}
          </div>
          <label className="search-box">
            <Search size={15} />
            <input
              placeholder="搜索消息或课程"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
          </label>
          <div className="main-scroll">
            {visible.map((t) => (
              <button
                className={'message' + (t.id === selected?.id ? ' selected' : '')}
                key={t.id}
                onClick={() => pick(t.id)}
              >
                <div className="message-meta">
                  {t.source.startsWith('QQ') ? <MessageCircle /> : <BookMarked />}
                  <span>{origin(t)}</span>
                  <time>{messageDate(t)}</time>
                </div>
                <strong>
                  {t.suggestion?.title ||
                    (t.noticeFor ? t.title.replace(/^【[^】]*考试\d+】/, '') : t.title)}
                </strong>
                <div className="message-hint">
                  {t.change && (
                    <span className="t-change">
                      {t.decision?.action === 'cancel' ? '取消' : '变更'}
                    </span>
                  )}
                  {history
                    ? labels[t.state]
                    : t.due
                      ? relative(t.due) + ' ' + timeSpan(t)
                      : t.course || t.kind}
                  {t.suggestion && <Sparkles />}
                </div>
              </button>
            ))}
          </div>
          {!history && primary.length > 1 && (
            <button
              className="line-add"
              onClick={() =>
                run(
                  'bulk',
                  { op: 'accept', ids: primary.map((t) => t.id) },
                  '已加入 ' + primary.length + ' 项',
                  true,
                )
              }
            >
              <ChevronsRight />
              接收 {primary.length} 条明确通知
            </button>
          )}
          {!s.demo && s.weq.connected && (
            <button
              className="line-add"
              disabled={s.weq.unlocking}
              onClick={async () => {
                await run('poll', null, '已检查课程群').catch(() => {})
              }}
            >
              <RefreshCw />
              {s.weq.unlocking ? '等待系统授权' : '同步课程群'}
            </button>
          )}
        </section>
        {selected ? (
          <Detail key={selected.id} task={selected} history={history} />
        ) : (
          <Empty
            icon={<InboxIcon />}
            action={
              !s.weq.connected &&
              !s.demo && (
                <button className="link" onClick={() => settings('QQ 群聊')}>
                  连接课程群
                </button>
              )
            }
          >
            {query ? '未找到匹配项' : history ? '暂无历史消息' : '已处理完毕'}
          </Empty>
        )}
      </div>
    </>
  )
}
