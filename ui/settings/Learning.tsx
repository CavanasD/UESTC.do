import { useEffect, useState } from 'react'
import { Globe2, ArrowUpRight, ChevronRight, FolderOpen, RefreshCw } from 'lucide-react'
import { useCampus, syncTime } from '../model'
import { Switch, Spinner } from '../components/controls'

export function Platforms({ browser }: { browser: () => void }) {
  const { s, run } = useCampus()
  const [ask, confirm] = useState('')
  return (
    <>
      <div className="section-title">
        <h2>学习平台</h2>
      </div>
      {Object.entries(s.learning).map(([site, info]) => {
        const list = s.tasks.filter((t) => t.learning?.site === site)
        const done = list.filter((t) => t.state === 'done').length
        const follow = site === '中国大学 MOOC' ? s.mooc : null
        const appLogin = follow?.login || info.appLogin
        return (
          <section key={site}>
            <div className="setting-row">
              <div>
                <strong>{site}</strong>
                <small>
                  {appLogin && (info.via !== 'browser' || info.browserLogin)
                    ? '请重新登录'
                    : info.browserLogin
                      ? '浏览器需重新登录'
                      : [
                          info.last ? syncTime(info.last) : '待连接',
                          info.via === 'browser' ? '浏览器' : '',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                </small>
              </div>
              {follow?.connected && !!follow.count && !appLogin && (
                <button className="quiet" disabled={follow.busy} onClick={() => run('moocSync')}>
                  {follow.busy ? <Spinner /> : <RefreshCw />}同步
                </button>
              )}
              <button className="plain" onClick={() => run('portal', site)}>
                {info.connected && !appLogin ? '打开' : info.last ? '应用内登录' : '登录'}
                <ArrowUpRight />
              </button>
            </div>
            {!!list.length && (
              <div className="platform-stats">
                {[
                  ['待完成', list.filter((t) => ['open', 'late'].includes(t.state)).length],
                  ['已提交', list.filter((t) => t.state === 'submitted').length],
                  ['已完成', done],
                  ['已截止', list.filter((t) => t.state === 'expired').length],
                ].map(([k, n]) => (
                  <span key={k}>
                    {k} <b>{n}</b>
                  </span>
                ))}
              </div>
            )}
            {info.courses.length > 0 && (
              <details>
                <summary>课程进度 · {info.courses.length}</summary>
                {info.courses.map((c) => (
                  <div className="course-progress" key={c.term + c.name}>
                    <span>{c.name}</span>
                    {c.total ? (
                      <>
                        <progress value={c.done} max={c.total} />
                        <small>
                          {c.done}/{c.total}
                        </small>
                      </>
                    ) : (
                      <small>{c.closed ? '已结课' : c.ends + ' 结课'}</small>
                    )}
                  </div>
                ))}
              </details>
            )}
            {follow?.connected && !!follow.count && (
              <div className="setting-row">
                <div>
                  <strong>每小时更新 · {follow.count} 门课</strong>
                  {!!follow.failed && !follow.login && <small>部分列表加载失败</small>}
                </div>
                <Switch
                  label="自动更新慕课"
                  value={!!follow.enabled}
                  onChange={(on) => run('moocFollow', on)}
                />
              </div>
            )}
            {info.connected &&
              (ask === site ? (
                <div className="setting-row">
                  <button className="quiet" onClick={() => confirm('')}>
                    取消
                  </button>
                  <button
                    className="primary danger"
                    onClick={() => {
                      run('clear', site, '已退出')
                      confirm('')
                    }}
                  >
                    确认退出
                  </button>
                </div>
              ) : (
                <button className="quiet" onClick={() => confirm(site)}>
                  退出登录
                </button>
              ))}
          </section>
        )
      })}
      <button className="setting-row row-link" onClick={browser}>
        <Globe2 />
        同步浏览器进度
        <div className="grow" />
        <ChevronRight />
      </button>
    </>
  )
}
export function Browser() {
  const { s, run } = useCampus()
  const [code, show] = useState(''),
    [seconds, left] = useState(0),
    [busy, wait] = useState(false)
  useEffect(() => {
    if (!seconds) return
    const t = setInterval(() => left((n) => Math.max(0, n - 1)), 1000)
    return () => clearInterval(t)
  }, [!!seconds])
  useEffect(() => {
    if (s.browser.paired) show('')
  }, [s.browser.paired])
  useEffect(
    () => () => {
      void window.campus.invoke('cancelBrowser').catch(() => {})
    },
    [],
  )
  const pair = async () => {
    wait(true)
    try {
      const data = await run('pairBrowser')
      show(data.code)
      left(120)
    } catch {
    } finally {
      wait(false)
    }
  }
  return (
    <>
      <div className="section-title">
        <h2>浏览器</h2>
        {s.browser.paired && <span className="online">已配对</span>}
      </div>
      <section>
        <h3>Chrome / Edge</h3>
        <p>在扩展管理中加载「companion」目录，点开扩展输入配对码。</p>
        <div className="setting-row">
          <button className="plain" onClick={() => run('browserFolder')}>
            <FolderOpen />
            打开扩展目录
          </button>
          <button className="primary" disabled={busy} onClick={pair}>
            {s.browser.paired ? '重新配对' : '获取配对码'}
          </button>
        </div>
        {code && seconds > 0 && (
          <div className="code">
            <b>
              {code.slice(0, 4)} {code.slice(4)}
            </b>
            <span>{seconds} 秒</span>
          </div>
        )}
        {s.browser.paired && (
          <div className="setting-row">
            <span>{syncTime(s.browser.last)}</span>
            <button
              className="quiet alert"
              onClick={() => run('removeBrowser', null, '已断开浏览器')}
            >
              断开
            </button>
          </div>
        )}
        {s.browser.error && <p className="warning">{s.browser.error}</p>}
      </section>
      <small>打开课程、作业或考试列表时，同步可见任务和个人进度。</small>
    </>
  )
}
