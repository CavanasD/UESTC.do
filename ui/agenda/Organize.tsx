import { useLayoutEffect, useRef, useState } from 'react'
import { batchSize, canOrganize } from '../../src/ai/batches.mjs'
import { Settings2, Sparkles, ArrowRight } from 'lucide-react'
import { useCampus, duration, errorText } from '../model'
import { Modal, Close, Spinner, Tabs, Button, Empty } from '../components/controls'
import { PlanChoices } from './PlanChoices'
import type { Proposal } from '../types'

export function Organize({ ids, onClose }: { ids: string[]; onClose: () => void }) {
  const { s, run, byId, settings } = useCampus()
  const [items, show] = useState<Proposal[]>([])
  const [progress, update] = useState('')
  const [error, tell] = useState('')
  const [selected, pick] = useState<string[]>([])
  const active = useRef(false)
  useLayoutEffect(
    () => () => {
      active.current = false
    },
    [s.epoch],
  )
  const tasks = ids.map((id) => byId.get(id)).filter(canOrganize)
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
  const available = new Set(tasks.map((t) => t.id))
  const ready = items.filter((item) => available.has(item.id))
  const chosen = ready.filter((item) => selected.includes(item.id))
  const suggested = new Set(ready.map((p) => p.id))
  const remaining = tasks.filter((t) => !suggested.has(t.id))
  const request = async () => {
    if (active.current) return
    active.current = true
    tell('')
    try {
      for (let i = 0; active.current && i < remaining.length; i += batchSize) {
        const batch = remaining.slice(i, i + batchSize)
        update(
          remaining.length > batchSize
            ? i / batchSize + 1 + ' / ' + Math.ceil(remaining.length / batchSize)
            : '整理中',
        )
        const rows: Proposal[] = await run('organize', {
          ids: batch.map((t) => t.id),
          append: i > 0 || ready.length > 0,
        })
        if (!active.current) return
        show((prior) => [...prior, ...rows])
        pick((prior) => [...prior, ...rows.filter((p) => p.bucket === '行动').map((p) => p.id)])
      }
    } catch (e) {
      tell(errorText(e))
    } finally {
      active.current = false
      update('')
    }
  }
  const apply = async () => {
    try {
      await run('applyAI', chosen, '已应用 ' + chosen.length + ' 条建议', true)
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
      ) : (
        <>
          <section className="main-scroll">
            {ready.map((p) => (
              <label className="proposal" key={p.id}>
                <input
                  type="checkbox"
                  checked={selected.includes(p.id)}
                  onChange={(e) =>
                    pick(
                      e.target.checked ? [...selected, p.id] : selected.filter((id) => id !== p.id),
                    )
                  }
                />
                <div>
                  {byId.get(p.id)?.title !== p.title && <small>{byId.get(p.id)?.title}</small>}
                  <strong>{p.title}</strong>
                  <small>
                    {[p.bucket, p.reason, p.minutes ? duration(p.minutes) : '']
                      .filter(Boolean)
                      .join(' · ')}
                  </small>
                </div>
              </label>
            ))}
            {remaining.map((t) => (
              <div key={t.id} className="proposal">
                <div>
                  <strong>{t.title}</strong>
                  <small>
                    {[
                      !t.title.includes(t.course) && t.course,
                      t.due?.replace('T', ' '),
                      s.plan?.[t.id]?.reason,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </small>
                </div>
              </div>
            ))}
            {!tasks.length && <Empty>暂无可整理的待办</Empty>}
          </section>
          {!progress && (error || (!ready.length && s.assistant.problem)) && (
            <p role="status" className="warning">
              {error || s.assistant.problem}
            </p>
          )}
          <footer className="dialog-foot">
            <div className="grow minor">
              <span title={s.assistant.model}>{s.assistant.model || '本机分析'}</span>
              {!ready.length && s.assistant.model && <small>发送标题、课程、日期和类型</small>}
            </div>
            {progress ? (
              <button className="primary" aria-live="polite" disabled>
                <Spinner />
                {progress}
              </button>
            ) : !s.assistant.model ? (
              <button className="primary" onClick={() => settings('智能整理')}>
                选择模型
              </button>
            ) : (
              <>
                {remaining.length > 0 && (
                  <button
                    className={ready.length ? 'plain' : 'primary'}
                    disabled={s.assistant.busy}
                    onClick={request}
                  >
                    {ready.length ? '重试' : '整理'} {remaining.length} 项
                    {!ready.length && <ArrowRight />}
                  </button>
                )}
                {ready.length > 0 && (
                  <button className="primary" disabled={!chosen.length} onClick={apply}>
                    应用 {chosen.length} 项
                  </button>
                )}
              </>
            )}
          </footer>
        </>
      )}
    </Modal>
  )
}
