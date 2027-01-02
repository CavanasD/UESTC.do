import { useEffect, useState } from 'react'
import { Globe2, ArrowUpRight, ChevronRight, FolderOpen, RefreshCw } from 'lucide-react'
import { useCampus, syncTime } from '../model'
import { campusMooc } from '../../src/learning/campus-links.mjs'
import { termLabel } from '../../src/terms.mjs'
import { Switch, Spinner } from '../components/controls'

export function Platforms({ browser }: { browser: () => void }) {
  const { s, run, notify, promptLogin } = useCampus()
  const [ask, confirm] = useState('')
  return (
    <>
      <div className="section-title">
        <h2>学习平台</h2>
      </div>
      {Object.entries(s.learning).map(([site, info]) => {
        const follow = info.follow
        const term = follow?.term
        const courses = info.courses.filter((c) => !term || c.term === term)
        const list = s.tasks.filter(
          (t) => t.learning?.site === site && (!term || t.learning.term === term),
        )
        const done = list.filter((t) => t.state === 'done').length
        const appLogin = follow?.login || info.appLogin
        const progress =
          follow?.busy && follow.scanned !== undefined && follow.count
            ? '同步中 ' + follow.scanned + '/' + follow.count
            : '同步中'
        const issues = Object.keys(follow?.issues ?? {})
        const syncIssue = follow?.mismatch
          ? '平台学期与当前学期不符'
          : issues.some((s) => s.startsWith('catalog.'))
            ? '课程列表未同步'
            : follow?.missed?.length
              ? '已同步 ' + follow.loaded + '/' + follow.count + ' 门课'
              : issues.some((s) => s.startsWith('home.'))
                ? '首页通知未同步'
                : '部分列表未同步'
        const sync = async () => {
          try {
            const result = await run('moocSync', { site })
            if (!result) return
            if (result.login) promptLogin(site)
            else if (result.mismatch) notify('慕课学期与当前学期不符', 'error')
            else if (result.failed) notify(site + ' · 同步未完成', 'error')
            else notify(site + '已同步')
          } catch {}
        }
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
                          term && (info.connected || info.last)
                            ? termLabel(term).replace(' 学年 · ', ' ')
                            : '',
                          follow?.busy
                            ? progress
                            : info.last
                              ? syncTime(info.last)
                              : info.connected
                                ? '已连接'
                                : '待连接',
                          info.via === 'browser' ? '浏览器' : '',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                </small>
              </div>
              {follow?.connected && !appLogin && (
                <button className="quiet" disabled={follow.busy} onClick={sync}>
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
            {courses.length > 0 && (
              <details>
                <summary>
                  {term ? '本学期课程' : '课程进度'} · {courses.length}
                </summary>
                {courses.map((c) => (
                  <div className="course-progress" key={c.term + (c.list || c.name)}>
                    <span>{c.name}</span>
                    {c.list && !follow?.busy && follow?.missed?.includes(c.list) ? (
                      <small className="alert">未同步</small>
                    ) : c.total ? (
                      <>
                        <progress value={c.done} max={c.total} />
                        <small>
                          {c.done}/{c.total}
                        </small>
                      </>
                    ) : (
                      <small>{c.closed ? '已结课' : c.ends ? c.ends + ' 结课' : ''}</small>
                    )}
                  </div>
                ))}
              </details>
            )}
            {follow?.connected && (
              <div className="setting-row">
                <div>
                  <strong>
                    每小时同步{!term && follow.count > 0 ? ' · ' + follow.count + ' 门课' : ''}
                  </strong>
                  {!!follow.failed && !follow.login && !follow.busy && (
                    <small className="alert">{syncIssue}</small>
                  )}
                </div>
                <Switch
                  label={site + '自动更新'}
                  value={!!follow.enabled}
                  onChange={(on) => run('moocFollow', { site, enabled: on })}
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
                      run('clear', site, site === campusMooc ? '已退出统一认证' : '已退出')
                      confirm('')
                    }}
                  >
                    {site === campusMooc ? '退出教务和成电慕课' : '确认退出'}
                  </button>
                </div>
              ) : (
                <button className="quiet" onClick={() => confirm(site)}>
                  {site === campusMooc ? '退出统一认证' : '退出登录'}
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
      <small>打开课程、作业、考试或已订阅的学院栏目时同步。</small>
    </>
  )
}
