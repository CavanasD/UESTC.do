import { useEffect, useState } from 'react'
import {
  UserRound,
  KeyRound,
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
  ArrowUpRight,
  FolderOpen,
  CalendarArrowDown,
  NotebookTabs,
  CloudDownload,
} from 'lucide-react'
import type { Setting, VaultState } from '../types'
import { useCampus, syncTime, pad, duration } from '../model'
import { Modal, Close, Switch, Tabs, Spinner, Select } from '../components/controls'
import { Avatar } from '../components/Avatar'
import { Platforms, Browser } from './Learning'
import { AI } from './AI'
import { Vault } from './Vault'
import { QQ } from './QQ'
import { Feeds } from './Feeds'
import { palettes } from '../../src/palettes.mjs'
const tabs: [Setting, typeof Monitor][] = [
  ['通用', Settings2],
  ['账户', UserRound],
  ['密码库', KeyRound],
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
  const [schoolLogin, setSchoolLogin] = useState(false)
  return (
    <Modal label="设置" className="settings" onClose={onClose}>
      <div className="setting-nav">
        <h2>设置</h2>
        {tabs.map(([item, Icon], i) => (
          <button
            key={item}
            className={
              (tab === item ? 'active ' : '') +
              (item === '成电教务' || item === '智能整理' ? 'separate' : '')
            }
            disabled={s.demo && i > 0}
            onClick={() => {
              setSchoolLogin(false)
              choose(item)
            }}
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
        ) : tab === '密码库' ? (
          <Vault login={schoolLogin ? () => choose('成电教务') : undefined} />
        ) : tab === 'QQ 群聊' ? (
          <QQ />
        ) : tab === '成电教务' ? (
          <Academic
            vault={(login) => {
              setSchoolLogin(login)
              choose('密码库')
            }}
          />
        ) : tab === '学习平台' ? (
          <Platforms browser={() => choose('浏览器')} />
        ) : tab === '校园公告' ? (
          <Feeds pair={() => choose('浏览器')} />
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
  const checkUpdates = async () => {
    const result = await run('checkUpdates').catch(() => null)
    if (!result) return
    if (result.problem) notify(result.problem, 'error')
    else if (result.pending) notify('界面更新已就绪', 'success')
    else notify(result.engine !== s.updates.engine ? 'Lithium 已更新' : '已是最新版本', 'success')
  }
  const prefs = s.preferences,
    theme = { system: '跟随系统', light: '浅色', dark: '深色' }
  const [url, edit] = useState(s.updateUrl),
    [busy, wait] = useState(false)
  const update = async () => {
    wait(true)
    try {
      const data = await run('update', url)
      notify(data.error || '已检查更新', data.error ? 'error' : 'success')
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
        <div className="palette-choices" role="radiogroup" aria-label="主题配色">
          {Object.entries(palettes).map(([id, label]) => (
            <label key={id}>
              <input
                type="radio"
                name="palette"
                value={id}
                checked={id === prefs.palette}
                onChange={() => run('preferences', { palette: id })}
              />
              <span data-palette={id} className="palette-sample" aria-hidden="true">
                <i />
                <span />
                <Check strokeWidth={3} />
              </span>
              {label}
            </label>
          ))}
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
      {s.updates && (
        <section>
          <div className="setting-row">
            <div>
              <strong>应用更新</strong>
              <small>
                {s.updates.pending
                  ? '界面 ' + s.updates.pending + ' 已就绪'
                  : '界面 ' + s.updates.ui + ' · Lithium ' + s.updates.engine}
              </small>
            </div>
            <div className="grow" />
            {s.updates.pending ? (
              <button
                className="primary"
                disabled={s.updates.checking}
                onClick={() => run('applyUpdate')}
              >
                重新载入
              </button>
            ) : (
              <button className="plain" disabled={s.updates.checking} onClick={checkUpdates}>
                {s.updates.checking ? <Spinner /> : <CloudDownload />}检查更新
              </button>
            )}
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
  const { s, run, notify } = useCampus()
  const [updating, setUpdating] = useState(false)
  const refresh = async () => {
    setUpdating(true)
    try {
      if (!(await run('refreshAvatar'))) notify('暂时无法刷新头像', 'error')
    } finally {
      setUpdating(false)
    }
  }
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
            <Avatar user={p} />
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
      <section className="form-area profile-form">
        <div className="row">
          <h3>{adding ? '新用户' : '个人资料'}</h3>
          <div className="grow" />
          {!adding && user.qq && (
            <button className="link" onClick={refresh} disabled={updating}>
              {updating && <Spinner />}
              {user.paired ? '刷新装扮' : '刷新头像'}
            </button>
          )}
        </div>
        {!adding && (
          <div className="frame-choices" aria-label="头像装扮" role="group">
            {(
              [
                ['auto', '跟随 QQ'],
                ['none', '原图'],
                ['ginkgo', '银杏'],
                ['orbit', '星轨'],
                ['aurora', '极光'],
              ] as const
            )
              .filter(([key]) => key !== 'auto' || user.paired || user.framed)
              .map(([key, name]) => (
                <button
                  key={key}
                  aria-pressed={
                    key ===
                    (user.frame === 'auto' && !user.framed && !user.paired ? 'none' : user.frame)
                  }
                  onClick={() => run('frame', key)}
                >
                  <Avatar user={user} frame={key} preview />
                  {name}
                </button>
              ))}
          </div>
        )}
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
function Academic({ vault }: { vault: (login: boolean) => void }) {
  const { s, run, goto } = useCampus()
  const ac = s.academic,
    connected = ac.enabled && !ac.expired && !ac.verification
  const [ask, confirm] = useState(false)
  const [access, setAccess] = useState<VaultState>()
  useEffect(() => {
    let version = 0
    const read = () => {
      const id = ++version
      void window.campus.vault('status').then(
        (reply) => {
          if (id === version) setAccess(reply.status)
        },
        () => {},
      )
    }
    const off = window.campus.onLock(read)
    read()
    return () => {
      version++
      off()
    }
  }, [])
  const ready = access?.idasReady
  const locked = access?.created && !access.unlocked && !ready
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
            <button className="primary" onClick={() => run('loginAcademic')}>
              {ac.verification
                ? '继续验证'
                : ready
                  ? '用已存账号登录'
                  : ac.expired
                    ? '重新认证'
                    : '统一身份认证'}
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
        {ac.event === 'verifying' && <p className="minor">学校正在验证浏览器</p>}
      </section>
      {access && (
        <section>
          <div className="setting-row">
            <div>
              <strong>IDAS 自动登录</strong>
              <small>
                {ready ? '教务和成电慕课共用' : locked ? '密码库已锁定' : '使用密码库中的学校账号'}
              </small>
            </div>
            <button
              className="quiet"
              onClick={() => vault(!!locked && !connected && !ac.verification)}
            >
              <KeyRound />
              {ready
                ? '管理账号'
                : locked && !connected && !ac.verification
                  ? '解锁并登录'
                  : '设置账号'}
            </button>
          </div>
        </section>
      )}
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
                onClick={() => run('clear', '成电教务', '已退出统一认证')}
              >
                退出教务和成电慕课
              </button>
            </>
          ) : (
            <button className="quiet alert" onClick={() => confirm(true)}>
              退出统一认证
            </button>
          )}
        </div>
      )}
    </>
  )
}
