import { useRef, useState } from 'react'
import { ArrowRight, Sparkles, RefreshCw, Settings2, Check, Clock3 } from 'lucide-react'
import { useCampus, duration, errorText } from '../model'
import { Modal, Close, Spinner, Select, Switch, Button, Empty } from '../components/controls'
import type { Proposal } from '../types'
const protocols = {
  auto: '自动检测',
  chat: 'Chat Completions',
  responses: 'Responses',
  anthropic: 'Anthropic Messages',
  gemini: 'Gemini',
}
export function AI() {
  const { s, run, notify } = useCampus()
  const saved = s.assistant
  const [base, url] = useState(saved.base),
    [protocol, choose] = useState(saved.protocol),
    [model, set] = useState(saved.model)
  const [auto, enable] = useState(saved.automatic),
    [clear, forget] = useState(false)
  const [busy, wait] = useState(''),
    [result, put] = useState<any>(
      saved.checked ? { ok: saved.detected && !saved.problem, ...saved } : null,
    )
  const [models, list] = useState<string[]>([])
  const key = useRef<HTMLInputElement>(null)
  const cfg = () => ({
    base,
    protocol,
    model,
    automatic: auto,
    key: key.current.value,
    clearKey: clear,
  })
  const job = async (which: string) => {
    if (busy) return
    wait(which)
    try {
      const result = await run(which, cfg())
      if (which === 'models') {
        list(result)
        if (!result.includes(model))
          set(result.find((n: string) => /^mistral\/deepseek-v4-1-flash/.test(n)) || result[0])
        put(null)
        notify('已获取 ' + result.length + ' 个模型')
      } else {
        put(result)
        if (which === 'configureAI') {
          key.current.value = ''
          forget(false)
          if (!result.ok) enable(false)
          notify(result.ok ? '已保存模型' : '配置已保存，连接异常')
        }
      }
    } catch (e) {
      put({ problem: errorText(e) })
    } finally {
      wait('')
    }
  }
  const preset = () => {
    url('http://127.0.0.1:3425/v1')
    choose('auto')
    key.current.value = ''
    put(null)
    list([])
    set('')
    forget(true)
  }
  return (
    <>
      <div className="section-title">
        <h2>智能整理</h2>
        <button className="plain" onClick={preset}>
          本机 Magpie
        </button>
      </div>
      <section className="form-area">
        <label>
          API 地址
          <input
            aria-label="API 地址"
            placeholder="https://…"
            value={base}
            onChange={(e) => {
              url(e.target.value)
              put(null)
              list([])
              if (key.current) key.current.value = ''
            }}
          />
        </label>
        <label>
          API Key
          <input
            aria-label="API Key"
            ref={key}
            type="password"
            autoComplete="off"
            placeholder={
              saved.hasKey && !clear && saved.base === base ? '已保存，留空沿用' : '可选'
            }
            onChange={() => put(null)}
          />
        </label>
        {saved.hasKey && saved.base === base && (
          <button className="link" onClick={() => forget(!clear)}>
            {clear ? '保留原密钥' : '移除原密钥'}
          </button>
        )}
        <div className="setting-row">
          <span>协议</span>
          <div className="grow" />
          <Select
            label="API 协议"
            value={protocol}
            options={Object.entries(protocols)}
            onChange={(n) => {
              choose(n)
              put(null)
            }}
          />
        </div>
        <label>
          模型
          <div className="row">
            <input
              aria-label="模型 ID"
              value={model}
              list="model-list"
              placeholder="选择或输入模型 ID"
              onChange={(e) => {
                set(e.target.value)
                put(null)
              }}
            />
            <button
              type="button"
              className="plain"
              disabled={!!busy || !base}
              onClick={() => job('models')}
            >
              {busy === 'models' ? <Spinner /> : <RefreshCw />}获取模型
            </button>
          </div>
        </label>
        {models.length > 0 && (
          <Select
            label="可用模型"
            value={model}
            options={models}
            onChange={(n) => {
              set(n)
              put(null)
            }}
            className="model-select"
          />
        )}
        <datalist id="model-list">
          {models.map((m) => (
            <option value={m} key={m} />
          ))}
        </datalist>
        {result && (
          <div className={'service-state ' + (result.ok ? 'online' : 'alert')}>
            {result.ok ? (
              <>
                <Check size={14} />
                {protocols[result.detected]} · {result.elapsed} ms
              </>
            ) : (
              result.problem
            )}
          </div>
        )}
        <div className="setting-row">
          <div>
            <strong>自动整理新通知</strong>
            <small>向所选模型发送标题、课程和日期</small>
          </div>
          <Switch label="自动整理新通知" value={auto} onChange={enable} />
        </div>
        <div className="setting-row">
          {saved.model && (
            <button
              className="quiet alert"
              disabled={!!busy}
              onClick={async () => {
                await run('resetAI')
                preset()
                enable(false)
                notify('已清除连接')
              }}
            >
              移除连接
            </button>
          )}
          <div className="grow" />
          <button
            type="button"
            className="plain"
            disabled={!model || !!busy}
            onClick={() => job('testAI')}
          >
            {busy === 'testAI' && <Spinner />}测试连接
          </button>
          <button
            type="button"
            className="primary"
            disabled={!model || !!busy}
            onClick={() => job('configureAI')}
          >
            {busy === 'configureAI' && <Spinner />}保存
          </button>
        </div>
      </section>
    </>
  )
}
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
  const request = async () => {
    wait(true)
    tell('')
    try {
      const rows = await run(
        'organize',
        tasks.map((t) => t.id),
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
        <h2>整理建议</h2>
        <div className="grow" />
        <Button label="配置模型" onClick={() => settings('智能整理')}>
          <Settings2 />
        </Button>
        <Close action={onClose} />
      </header>
      {busy ? (
        <Empty icon={<Spinner />}>正在整理 {tasks.length} 项</Empty>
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
              : tasks.map((t) => (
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
          {error && <p className="warning">{error}</p>}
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
