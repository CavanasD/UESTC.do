import { useEffect, useState } from 'react'
import {
  UserRound,
  MessageCircle,
  GraduationCap,
  BookOpen,
  Monitor,
  Globe2,
  Bell,
  Sparkles,
  Check,
  Plus,
  Settings2,
  RefreshCw,
  ChevronRight,
  ArrowUpRight,
  FolderOpen,
  CalendarArrowDown,
  NotebookTabs,
  CloudDownload,
} from 'lucide-react'
import type { Setting } from '../types'
import { useCampus, syncTime, pad, duration } from '../model'
import { Modal, Close, Switch, Tabs, Spinner, Select } from '../components/controls'
import { AI } from './AI'
import { QQ } from './QQ'
const tabs: [Setting, typeof Monitor][] = [
  ['通用', Settings2],
  ['账户', UserRound],
  ['成电教务', GraduationCap],
  ['QQ 群聊', MessageCircle],
  ['学习平台', BookOpen],
  ['校园公告', Bell],
  ['浏览器', Globe2],
  ['智能整理', Sparkles],
]
export function Settings({
  initial,
  onClose,
  create = false,
}: {
  initial: Setting
  onClose: () => void
  create?: boolean
}) {
  const { s } = useCampus()
  const [tab, choose] = useState<Setting>(initial)
  return (
    <Modal label="设置" className="settings" onClose={onClose}>
      <div className="setting-nav">
        <h2>设置</h2>
        {tabs.map(([item, Icon], i) => (
          <button
            key={item}
            className={(tab === item ? 'active ' : '') + (i === 2 || i === 7 ? 'separate' : '')}
            disabled={s.demo && i > 0}
            onClick={() => choose(item)}
          >
            <Icon />
            {item}
          </button>
        ))}
        <div className="grow" />
        <small>UESTC.do · {s.version}</small>
      </div>
      <div className="setting-pane main-scroll" key={tab}>
        {tab === '通用' ? (
          <Preferences />
        ) : tab === '账户' ? (
          <Account initial={create} />
        ) : tab === 'QQ 群聊' ? (
          <QQ />
        ) : tab === '成电教务' ? (
          <Academic />
        ) : tab === '学习平台' ? (
          <Platforms browser={() => choose('浏览器')} />
        ) : tab === '校园公告' ? (
          <Feeds />
        ) : tab === '浏览器' ? (
          <Browser />
        ) : (
          <AI />
        )}
      </div>
      <div className="modal-close">
        <Close action={onClose} />
      </div>
    </Modal>
  )
}
function Routine() {
  const { s, run } = useCampus()
  const prefs = s.preferences.routine
  const minutes = (n: number) => pad(Math.floor(n / 60)) + ':' + pad(n % 60)
  const set = (key: string, n: string) => run('preferences', { routine: { [key]: Number(n) } })
  const choice = (key: keyof typeof prefs, label: string, values: number[], time = false) => (
    <Select
      label={label}
      value={String(prefs[key])}
      options={values.map(
        (n) => [String(n), time ? minutes(n) : n === 0 ? '无' : duration(n)] as [string, string],
      )}
      onChange={(v) => set(key, v)}
    />
  )
  return (
    <div className="routine">
      <div className="setting-row">
        <span>可用时间</span>
        <div className="grow" />
        {choice(
          'start',
          '最早开始',
          Array.from({ length: 15 }, (_, i) => 330 + i * 30),
          true,
        )}
        <span className="minor">至</span>
        {choice(
          'end',
          '最晚结束',
          Array.from({ length: 13 }, (_, i) => 1080 + i * 30),
          true,
        )}
      </div>
      <div className="setting-row">
        <span>每天目标</span>
        {choice('target', '每天目标', [60, 90, 120, 150, 180, 240, 300, 360])}
        <div className="grow" />
        <span>单段上限</span>
        {choice('session', '单段上限', [25, 30, 45, 60, 75, 90, 120])}
      </div>
      <div className="setting-row">
        <span>上下课预留</span>
        <div className="grow" />
        {choice('transit', '上下课预留', [0, 5, 10, 15, 20, 30])}
      </div>
    </div>
  )
}
function Preferences() {
  const { s, run, notify } = useCampus()
  const prefs = s.preferences,
    theme = { system: '跟随系统', light: '浅色', dark: '深色' }
  const [url, edit] = useState(s.updateUrl),
    [busy, wait] = useState(false)
  const update = async () => {
    wait(true)
    try {
      const data = await run('update', url)
      notify(data.error || '已检查更新')
    } catch {
    } finally {
      wait(false)
    }
  }
  return (
    <>
      <div className="section-title">
        <h2>通用</h2>
      </div>
      <section>
        <div className="setting-row">
          <strong>外观</strong>
          <div className="grow" />
          <Tabs
            items={Object.values(theme)}
            value={theme[prefs.theme]}
            onChange={(v) =>
              run('preferences', { theme: Object.keys(theme).find((k) => theme[k] === v) })
            }
          />
        </div>
        {(
          [
            ['notifications', '系统通知'],
            ['weekends', '显示周末'],
            ['focus', '专注时段建议'],
          ] as const
        ).map(([key, title]) => (
          <div className="setting-row" key={key}>
            <div>
              <strong>{title}</strong>
              {key === 'focus' && <small>根据课程和截止时间安排空档</small>}
            </div>
            <Switch
              value={prefs[key]}
              label={title}
              onChange={(value) => run('preferences', { [key]: value })}
            />
          </div>
        ))}
        {prefs.focus && <Routine />}
      </section>
      {!s.demo && (
        <section>
          <div className="setting-row">
            <span>提醒</span>
            <div className="grow" />
            <button className="plain" onClick={() => run('test')}>
              <Bell />
              发送测试通知
            </button>
          </div>
          <div className="setting-row">
            <span>日历文件</span>
            <div className="grow" />
            <button
              className="plain"
              onClick={async () => {
                const n = await run('ics')
                if (n != null) notify('导入 ' + n + ' 项')
              }}
            >
              <CalendarArrowDown />
              导入 .ics
            </button>
          </div>
        </section>
      )}
      {s.platform === 'darwin' && !s.demo && (
        <details>
          <summary>
            WeQ 本机组件 ·{' '}
            {s.bridge.ready
              ? '有效至 ' + syncTime(s.bridge.expires * 1000).split(' ')[0]
              : '未就绪'}
          </summary>
          <div className="form-area">
            <label>
              更新目录
              <input value={url} placeholder="https://" onChange={(e) => edit(e.target.value)} />
            </label>
            <div className="setting-row">
              <button className="plain" onClick={() => run('updatesFolder')}>
                <FolderOpen />
                组件目录
              </button>
              <button className="primary" disabled={busy} onClick={update}>
                {busy ? <Spinner /> : <CloudDownload />}检查更新
              </button>
            </div>
            {s.bridge.error && <p className="warning">{s.bridge.error}</p>}
          </div>
        </details>
      )}
    </>
  )
}
function Account({ initial }: { initial: boolean }) {
  const { s, run } = useCampus()
  const user = s.profiles.find((x) => x.id === s.profile)
  const [adding, create] = useState(initial),
    [name, write] = useState(initial ? '' : user.custom),
    [qq, number] = useState(initial ? '' : user.qq)
  const edit = (next: boolean) => {
    create(next)
    write(next ? '' : user.custom)
    number(next ? '' : user.qq)
  }
  const save = async () => {
    try {
      await run(
        adding ? 'newProfile' : 'editProfile',
        { name, qq },
        adding ? '已添加用户' : '已保存',
      )
    } catch {}
  }
  return (
    <>
      <div className="section-title">
        <h2>账户</h2>
      </div>
      <section className="account-list">
        {s.profiles.map((p) => (
          <button
            key={p.id}
            className="setting-row"
            onClick={() => (p.id === s.profile ? edit(false) : run('switchProfile', p.id))}
          >
            <span className="letter">{p.name[0]}</span>
            <div>
              <strong>{p.name}</strong>
              <small>
                {p.qq ? 'QQ ' + p.qq : '本机用户'}
                {p.paired ? ' · WeQ' : ''}
              </small>
            </div>
            {p.id === s.profile && <Check className="accent" />}
          </button>
        ))}
        {!adding && (
          <button className="line-add" onClick={() => edit(true)}>
            <Plus />
            添加用户
          </button>
        )}
      </section>
      <section className="form-area">
        <h3>{adding ? '新用户' : '个人资料'}</h3>
        <label>
          QQ 号
          <input
            inputMode="numeric"
            disabled={!adding && user.paired && !!user.qq}
            value={qq}
            maxLength={12}
            placeholder="关联 QQ"
            onChange={(e) => number(e.target.value)}
          />
        </label>
        <label>
          昵称
          <input
            maxLength={32}
            placeholder={adding ? '昵称' : user.name}
            value={name}
            onChange={(e) => write(e.target.value)}
          />
        </label>
        <div className="row end">
          {adding && (
            <button className="quiet" onClick={() => edit(false)}>
              取消
            </button>
          )}
          <button className="primary" disabled={adding && !name && !qq} onClick={save}>
            {adding ? '添加并切换' : '保存'}
          </button>
        </div>
      </section>
    </>
  )
}
function Academic() {
  const { s, run, goto } = useCampus()
  const ac = s.academic,
    connected = ac.enabled && !ac.expired
  const [ask, confirm] = useState(false)
  return (
    <>
      <div className="section-title">
        <h2>成电教务</h2>
        {connected && <span className="online">已连接</span>}
      </div>
      <section>
        <div className="setting-row">
          <div>
            <strong>本科教学管理系统</strong>
            <small>{connected ? syncTime(ac.last) : 'eams.uestc.edu.cn'}</small>
          </div>
          {connected ? (
            <button className="primary" disabled={ac.busy} onClick={() => run('syncAcademic')}>
              {ac.busy ? <Spinner /> : <RefreshCw />}同步
            </button>
          ) : (
            <button className="primary" onClick={() => run('portal', '成电教务')}>
              {ac.expired ? '重新认证' : '统一身份认证'}
              <ArrowUpRight />
            </button>
          )}
        </div>
        {['课表', '考试', '选课', '成绩'].map((k) => (
          <div key={k} className="setting-row">
            <div>
              <strong>{k}</strong>
              {k === '成绩' && <small>发布和变更会进入收件箱</small>}
            </div>
            {ac.busy ? (
              <Spinner />
            ) : ac.found?.includes(k) ? (
              <Check size={16} className="online" />
            ) : (
              <span className="minor">待同步</span>
            )}
          </div>
        ))}
        {ac.problem && <p className="warning">{ac.problem}</p>}
        {ac.event === 'authentication' && !connected && <p className="minor">等待统一认证</p>}
      </section>
      <div className="setting-row">
        <button className="plain" onClick={() => goto('课表')}>
          <NotebookTabs />
          查看课表
        </button>
        <div className="grow" />
        <button className="quiet" onClick={() => run('portal', '成电教务')}>
          进入教务
          <ArrowUpRight />
        </button>
      </div>
      {(ac.enabled || ac.expired) && (
        <div className="setting-row">
          {ask ? (
            <>
              <button className="quiet" onClick={() => confirm(false)}>
                取消
              </button>
              <button
                className="primary danger"
                onClick={() => run('clear', '成电教务', '已退出教务')}
              >
                确认退出
              </button>
            </>
          ) : (
            <button className="quiet alert" onClick={() => confirm(true)}>
              退出登录
            </button>
          )}
        </div>
      )}
    </>
  )
}
function Platforms({ browser }: { browser: () => void }) {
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
        return (
          <section key={site}>
            <div className="setting-row">
              <div>
                <strong>{site}</strong>
                <small>
                  {[
                    info.last ? syncTime(info.last) : '待连接',
                    info.via === 'browser' ? '浏览器' : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
              </div>
              <button className="plain" onClick={() => run('portal', site)}>
                {info.last ? '应用内打开' : '登录'}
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
            {info.via === 'app' &&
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
function Browser() {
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
function Feeds() {
  const { s, run } = useCampus()
  const [url, edit] = useState(s.feeds['学院']?.url || ''),
    [words, change] = useState(s.feeds['学院']?.keywords || ''),
    [busy, wait] = useState('')
  const update = async (name: string, remove = false) => {
    wait(name)
    try {
      await run(
        'feed',
        { name, url, keywords: name === '学院' ? words : '', remove },
        remove ? '已取消订阅' : '已同步公告',
      )
    } catch {
    } finally {
      wait('')
    }
  }
  return (
    <>
      <div className="section-title">
        <h2>校园公告</h2>
      </div>
      {['教务处', '学院'].map((name) => (
        <section className="form-area" key={name}>
          <div className="setting-row">
            <div>
              <strong>{name}</strong>
              <small>
                {s.feeds[name]
                  ? syncTime(s.checked[name])
                  : name === '教务处'
                    ? '学生事务公告'
                    : '本科生通知'}
              </small>
            </div>
            {s.feeds[name] && (
              <button className="quiet" onClick={() => update(name, true)}>
                取消订阅
              </button>
            )}
          </div>
          {name === '学院' && (
            <>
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
            </>
          )}
          <div className="row end">
            <button
              disabled={!!busy || (name === '学院' && !url)}
              className="plain"
              onClick={() => update(name)}
            >
              {busy === name ? <Spinner /> : <RefreshCw />}
              {s.feeds[name] ? '更新并同步' : '订阅并同步'}
            </button>
          </div>
          {s.feedErrors[name] && <p className="warning">{s.feedErrors[name]}</p>}
        </section>
      ))}
    </>
  )
}
