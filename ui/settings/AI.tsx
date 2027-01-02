import { useEffect, useRef, useState } from 'react'
import { ModelPicker } from './ModelPicker'
import { RefreshCw, Check } from 'lucide-react'
import { useCampus, errorText } from '../model'
import { Spinner, Select, Switch, Button } from '../components/controls'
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
  const revision = useRef(0)
  const timer = useRef<ReturnType<typeof setTimeout>>(null)
  const saving = busy === 'configureAI'
  const invalidate = (reset = false) => {
    clearTimeout(timer.current)
    revision.current++
    wait('')
    put(null)
    if (reset) list([])
  }
  const job = async (which: 'models' | 'testAI' | 'configureAI', silent = false) => {
    clearTimeout(timer.current)
    const request = ++revision.current
    wait(which)
    const config = cfg()
    try {
      const result =
        which === 'configureAI'
          ? await run(which, config)
          : await window.campus.invoke(which, { ...config, reuse: silent })
      if (request !== revision.current || !key.current) return
      if (which === 'models') {
        const models = result as string[]
        list(models)
        if (!config.model) {
          const preferred =
            config.base === 'http://127.0.0.1:3425/v1' &&
            models.find((n) => /^mistral\/deepseek-v4-1-flash/.test(n))
          set(preferred || models[0] || '')
        }
        if (!silent) notify('已获取 ' + models.length + ' 个模型')
      } else {
        put(result)
        if (which === 'testAI' && !silent)
          notify(
            result.ok ? '连接成功' : result.problem || '连接失败',
            result.ok ? 'success' : 'error',
          )
        if (which === 'configureAI') {
          key.current.value = ''
          forget(false)
          if (!result.ok) enable(false)
          notify(result.ok ? '已保存模型' : '配置已保存，连接异常', result.ok ? 'success' : 'error')
        }
      }
    } catch (e) {
      if (request === revision.current && !silent && which !== 'configureAI')
        notify(errorText(e), 'error')
      if (request === revision.current && (!silent || !config.model)) put({ problem: errorText(e) })
    } finally {
      if (request === revision.current) wait('')
    }
  }
  // The delayed action uses the latest form, never a previous URL/key pair.
  const latest = useRef(job)
  latest.current = job
  const schedule = (action: 'models' | 'testAI', delay = 600) => {
    clearTimeout(timer.current)
    timer.current = setTimeout(() => void latest.current(action, true), delay)
  }
  useEffect(() => {
    if (saved.model || saved.base === 'http://127.0.0.1:3425/v1') schedule('models', 300)
    return () => {
      revision.current++
      clearTimeout(timer.current)
    }
  }, [])
  const preset = (load = true) => {
    invalidate(true)
    url('http://127.0.0.1:3425/v1')
    choose('auto')
    key.current.value = ''
    set('')
    forget(true)
    if (load) schedule('models', 60)
  }
  return (
    <>
      <div className="section-title">
        <h2>智能整理</h2>
        <button className="plain" onClick={() => preset()} disabled={saving}>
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
            disabled={saving}
            onChange={(e) => {
              invalidate(true)
              url(e.target.value)
              set('')
              enable(false)
              if (key.current) key.current.value = ''
              if (URL.canParse(e.target.value)) schedule('models')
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
            disabled={saving}
            onChange={() => invalidate(true)}
            onBlur={() => {
              if (base && !saving && !models.length) schedule('models', 140)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                schedule('models', 10)
              }
            }}
          />
        </label>
        {saved.hasKey && saved.base === base && (
          <button
            className="link"
            disabled={saving}
            onClick={() => {
              invalidate(true)
              forget(!clear)
              schedule('models', 100)
            }}
          >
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
            disabled={saving}
            onChange={(n) => {
              invalidate(true)
              choose(n)
              schedule('models', 150)
            }}
          />
        </div>
        <div className="model-row">
          <label htmlFor="model-id">模型</label>
          <div className="row">
            <ModelPicker
              value={model}
              models={models}
              disabled={saving}
              change={(name, committed) => {
                invalidate()
                set(name)
                if (committed && name.trim()) schedule('testAI', 550)
              }}
            />
            <Button label="获取模型" disabled={!!busy || !base} onClick={() => job('models')}>
              {busy === 'models' ? <Spinner /> : <RefreshCw />}
            </Button>
          </div>
        </div>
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
            <small>向所选模型发送标题、课程、日期和类型</small>
          </div>
          <Switch label="自动整理新通知" value={auto} disabled={saving} onChange={enable} />
        </div>
        <div className="setting-row">
          {saved.model && (
            <button
              className="quiet alert"
              disabled={!!busy}
              onClick={async () => {
                await run('resetAI')
                preset(false)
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
