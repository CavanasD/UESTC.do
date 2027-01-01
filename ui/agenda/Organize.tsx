import { useState } from 'react'
import { Settings2, Sparkles, ArrowRight, Clock3 } from 'lucide-react'
import { useCampus, duration, errorText } from '../model'
import { Modal, Close, Spinner, Tabs, Button, Empty } from '../components/controls'
import { PlanChoices } from './PlanChoices'
import type { Proposal } from '../types'

export function Organize({ ids, onClose }: { ids: string[]; onClose: () => void }) {
  const { s, run, byId, settings } = useCampus()
  const [items, show] = useState<Proposal[]>([])
  const [busy, wait] = useState(false),
    [error, tell] = useState('')
  const [selected, pick] = useState<string[]>([])
  const tasks = ids
    .map((id) => byId.get(id))
    .filter(
      (t) => t && ['inbox', 'open', 'late'].includes(t.state) && !['日程', '课程'].includes(t.kind),
    )
  const local = tasks.some((t) => s.plan?.[t.id]?.blocks?.length || s.plan?.[t.id]?.unscheduled)
  const exams = tasks.some((t) => s.plan?.[t.id]?.review?.length)
  const single = ids.length === 1 && exams
  const sections = [
    ...(local || (s.demo && !exams) ? ['安排时间'] : []),
    ...(exams ? ['考前复习'] : []),
    ...(s.demo || single ? [] : ['AI 整理']),
  ]
  const [selectedSection, change] = useState(sections[0])
  const section = sections.includes(selectedSection) ? selectedSection : sections[0]
  const plan = section !== 'AI 整理'
  const candidates = tasks.slice(0, 18)
  const request = async () => {
    wait(true)
    tell('')
    try {
      const rows = await run(
        'organize',
        candidates.map((t) => t.id),
      )
      show(rows)
      pick(rows.filter((p) => p.bucket === '行动').map((p) => p.id))
    } catch (e) {
      tell(errorText(e))
    } finally {
      wait(false)
    }
  }
  const apply = async () => {
    try {
      await run('applyAI', selected, '已应用 ' + selected.length + ' 条建议', true)
      onClose()
    } catch {}
  }
  return (
    <Modal label="整理建议" className="organize" onClose={onClose}>
      <header className="dialog-head">
        <Sparkles />
        <h2>{single ? '考前复习' : '智能整理'}</h2>
        {sections.length > 1 && (
          <Tabs items={sections} value={section} onChange={change} label="整理方式" />
        )}
        <div className="grow" />
        {!s.demo && (
          <Button
            label={plan ? '专注设置' : '配置模型'}
            onClick={() => settings(plan ? '通用' : '智能整理')}
          >
            <Settings2 />
          </Button>
        )}
        <Close action={onClose} />
      </header>
      {plan ? (
        <PlanChoices key={section} tasks={tasks} review={section === '考前复习'} />
      ) : busy ? (
        <Empty icon={<Spinner />}>正在整理 {candidates.length} 项</Empty>
      ) : (
        <>
          <section className="main-scroll">
            {items.length
              ? items.map((p) => (
                  <label className="proposal" key={p.id}>
                    <input
                      type="checkbox"
                      checked={selected.includes(p.id)}
                      onChange={(e) =>
                        pick(
                          e.target.checked
                            ? [...selected, p.id]
                            : selected.filter((id) => id !== p.id),
                        )
                      }
                    />
                    <div>
                      <small>{byId.get(p.id)?.title}</small>
                      <strong>{p.title}</strong>
                      <small>
                        {p.bucket} · {p.reason}
                        {p.minutes ? ' · ' + duration(p.minutes) : ''}
                      </small>
                    </div>
                  </label>
                ))
              : candidates.map((t) => (
                  <div key={t.id} className="proposal">
                    <Clock3 size={15} />
                    <div>
                      <strong>{t.title}</strong>
                      <small>
                        {[t.course, t.due?.replace('T', ' '), s.plan?.[t.id]?.reason]
                          .filter(Boolean)
                          .join(' · ')}
                      </small>
                    </div>
                  </div>
                ))}
            {!tasks.length && <Empty>暂无可整理的待办</Empty>}
          </section>
          {!items.length && (error || s.assistant.problem) && (
            <p className="warning">{error || s.assistant.problem}</p>
          )}
          <footer className="dialog-foot">
            <div className="grow minor">
              {s.assistant.model || '本机分析'}
              {!items.length && s.assistant.model && <small>仅发送标题、课程和日期</small>}
            </div>
            {items.length ? (
              <button className="primary" disabled={!selected.length} onClick={apply}>
                应用 {selected.length} 项
              </button>
            ) : s.assistant.model ? (
              <button className="primary" disabled={!tasks.length} onClick={request}>
                生成建议
                <ArrowRight />
              </button>
            ) : (
              <button className="primary" onClick={() => settings('智能整理')}>
                选择模型
              </button>
            )}
          </footer>
        </>
      )}
    </Modal>
  )
}
