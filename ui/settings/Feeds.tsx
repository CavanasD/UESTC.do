import { useState } from 'react'
import { ArrowUpRight, RefreshCw } from 'lucide-react'
import { presets } from '../../src/notices/catalog.mjs'
import { useCampus, syncTime } from '../model'
import { Button, Spinner, Switch } from '../components/controls'

const titles = { 教务处: '学生事务公告', 教务科: '教务科', 学生科: '学生科' }

export function Feeds({ pair }: { pair: () => void }) {
  const { s, run } = useCampus()
  const [url, edit] = useState(s.feeds.学院?.url || '')
  const [words, change] = useState(s.feeds.学院?.keywords || '')
  const [busy, wait] = useState('')
  const update = async (name: string, remove = false) => {
    wait(name)
    try {
      await run(
        'feed',
        { name, url, keywords: words, remove },
        remove ? '已取消订阅' : '已同步公告',
      )
    } catch {
    } finally {
      wait('')
    }
  }
  const row = (name: keyof typeof presets) => {
    const selected = !!s.feeds[name],
      usingBrowser = s.feeds[name]?.browser,
      label = titles[name]
    return (
      <div key={name} className="setting-row">
        <div>
          <strong>{label}</strong>
          {s.feedErrors[name] ? (
            <small className="alert">{s.feedErrors[name]}</small>
          ) : (
            selected && (
              <small>
                {usingBrowser ? '浏览器 · ' : ''}
                {usingBrowser && !s.browser.paired ? '已断开' : syncTime(s.checked[name])}
              </small>
            )
          )}
        </div>
        {name !== '教务处' && (s.feedErrors[name] || (usingBrowser && !s.browser.paired)) && (
          <button
            className="link"
            onClick={() => (s.browser.paired ? run('feed', { name, browser: true }) : pair())}
          >
            {s.browser.paired ? '用浏览器同步' : '配对浏览器'}
          </button>
        )}
        {busy === name ? (
          <Spinner />
        ) : (
          selected && (
            <Button
              label={usingBrowser ? '恢复应用同步' : '刷新' + label}
              disabled={!!busy}
              onClick={() => update(name)}
            >
              <RefreshCw />
            </Button>
          )
        )}
        <Button label={'打开' + label} onClick={() => run('open', presets[name])}>
          <ArrowUpRight />
        </Button>
        <Switch
          value={selected}
          label={label}
          disabled={!!busy}
          onChange={(enabled) => update(name, !enabled)}
        />
      </div>
    )
  }
  return (
    <>
      <div className="section-title">
        <h2>校园公告</h2>
      </div>
      <section>
        <h3>学校教务处</h3>
        {row('教务处')}
      </section>
      <section>
        <h3>计网学院 · 本科生</h3>
        {row('教务科')}
        {row('学生科')}
      </section>
      <section>
        <details open={!!s.feeds.学院}>
          <summary>自定义学院</summary>
          <div className="form-area">
            <label>
              通知列表
              <input
                value={url}
                placeholder="https://…uestc.edu.cn/…"
                onChange={(e) => edit(e.target.value)}
              />
            </label>
            <label>
              关键词
              <input
                value={words}
                placeholder="留空接收全部"
                onChange={(e) => change(e.target.value)}
              />
            </label>
            <div className="row">
              {s.feeds.学院 && (
                <>
                  <small>{syncTime(s.checked.学院)}</small>
                  <button className="quiet" disabled={!!busy} onClick={() => update('学院', true)}>
                    取消订阅
                  </button>
                </>
              )}
              <div className="grow" />
              <button
                className="plain"
                disabled={!!busy || !url.trim()}
                onClick={() => update('学院')}
              >
                {busy === '学院' ? <Spinner /> : <RefreshCw />}
                {s.feeds.学院 ? '更新并同步' : '订阅并同步'}
              </button>
            </div>
            {s.feedErrors.学院 && <p className="warning">{s.feedErrors.学院}</p>}
          </div>
        </details>
      </section>
    </>
  )
}
