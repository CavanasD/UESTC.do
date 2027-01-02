import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  ArrowUpRight,
  ChevronLeft,
  Fingerprint,
  GraduationCap,
  ScanFace,
  KeyRound,
  LockKeyhole,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react'
import { schoolSites, vaultSites } from '../../src/vault/sites.mjs'
import { minimumLength, rateMaster } from '../../src/vault/strength.mjs'
import type { VaultState } from '../types'
import { useCampus } from '../model'
import { Button, Select, Switch, Spinner } from '../components/controls'
import '../styles/vault.css'

type Entry = VaultState['sites'][number]
type Change = (op: string, input?: Record<string, unknown>) => Promise<void>
type Rating = Awaited<ReturnType<typeof rateMaster>>

function Strength({ level, message }: Rating) {
  const label = ['', '弱', '中', '强'][level]
  return (
    <span
      className="strength-float"
      data-level={level}
      role="meter"
      aria-label="密码强度"
      aria-valuenow={level}
      aria-valuemin={0}
      aria-valuemax={3}
      aria-valuetext={label + (message ? '，' + message : '')}
    >
      <span className="row">
        密码强度 <b>{label}</b>
        <small>{message}</small>
      </span>
      <span className="strength-bars" aria-hidden="true">
        {[1, 2, 3].map((n) => (
          <i key={n} className={n <= level ? 'lit' : ''} />
        ))}
      </span>
    </span>
  )
}

function DeviceIcon({ label }: { label: string }) {
  return label === 'Touch ID' ? <Fingerprint /> : <ScanFace />
}

function Master({
  mode,
  device,
  submit,
  cancel,
  busy,
  login,
}: {
  mode: 'change' | 'create' | 'unlock'
  device?: VaultState['device']
  submit: Change
  cancel: () => void
  busy: boolean
  login: boolean
}) {
  const repeat = mode !== 'unlock'
  const quick = !repeat && device?.ready
  const [filled, setFilled] = useState(false)
  const [rating, rate] = useState<Rating | null>(null)
  const [checking, check] = useState(false)
  const revision = useRef(0)
  const [issue, tell] = useState('')
  const useDevice = quick && !filled
  const ready = useDevice || (filled && (!repeat || (!checking && (rating?.level ?? 0) >= 2)))
  const review = (value: string) => {
    const current = ++revision.current
    setFilled(!!value)
    tell('')
    check(repeat && !!value)
    if (!repeat || !value) return rate(null)
    void rateMaster(value)
      .then((next) => {
        if (current === revision.current) rate(next)
      })
      .catch(() => {
        if (current === revision.current) rate({ level: 1, message: '强度检查暂不可用' })
      })
      .finally(() => {
        if (current === revision.current) check(false)
      })
  }
  const handle = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (!ready || busy) return
    if (useDevice) return void submit('unlockDevice')
    const form = e.currentTarget
    const data = new FormData(form)
    const master = String(data.get('master'))
    if (repeat && master !== data.get('again')) {
      tell('两次主密码不一致')
      return
    }
    form.reset()
    review('')
    void submit(mode, { master, previous: data.get('previous') })
  }
  return (
    <section className="master-panel">
      <div className="vault-intro">
        <span>{quick ? <DeviceIcon label={device.label} /> : <KeyRound size={20} />}</span>
        <div>
          <strong>
            {mode === 'create'
              ? '创建本机密码库'
              : mode === 'change'
                ? '更改主密码'
                : login
                  ? '解锁后登录教务'
                  : '密码库已锁定'}
          </strong>
          <small>
            {repeat
              ? `至少 ${minimumLength} 个字符`
              : quick
                ? `使用 ${device.label} 或主密码解锁`
                : '解锁后可使用自动填充'}
          </small>
        </div>
      </div>
      <form className="form-area" autoComplete="off" onSubmit={handle}>
        {mode === 'change' && (
          <label>
            当前主密码
            <input
              type="password"
              name="previous"
              autoComplete="off"
              autoFocus
              required
              maxLength={512}
            />
          </label>
        )}
        <label className="master-field">
          <span className="row">
            {mode === 'change' ? '新主密码' : '主密码'}
            {rating?.message && <small className="strength-hint flag">{rating.message}</small>}
          </span>
          <input
            aria-label={mode === 'change' ? '新主密码' : '主密码'}
            autoFocus={mode !== 'change'}
            name="master"
            type="password"
            autoComplete="new-password"
            required
            maxLength={512}
            onInput={(e) => review(e.currentTarget.value)}
          />
          {rating && <Strength {...rating} />}
        </label>
        {repeat && (
          <label>
            确认主密码
            <input
              name="again"
              type="password"
              autoComplete="new-password"
              required
              maxLength={512}
              onInput={() => tell('')}
            />
          </label>
        )}
        {issue && (
          <small className="alert" role="alert">
            {issue}
          </small>
        )}
        <div className="row end">
          {mode === 'change' && device?.enabled && (
            <small className="grow">改密后需重新开启 {device.label}</small>
          )}
          {mode === 'change' && (
            <button type="button" className="quiet" onClick={cancel}>
              取消
            </button>
          )}
          <button
            className="primary"
            type="submit"
            formNoValidate={useDevice}
            disabled={busy || !ready}
          >
            {busy ? <Spinner /> : useDevice && <DeviceIcon label={device.label} />}
            {login && mode === 'unlock'
              ? '解锁并登录'
              : useDevice
                ? device.label + ' 解锁'
                : mode === 'unlock'
                  ? '解锁'
                  : mode === 'change'
                    ? '更改主密码'
                    : '创建密码库'}
          </button>
        </div>
      </form>
    </section>
  )
}

function Site({
  site,
  entry,
  busy,
  submit,
  cancel,
}: {
  site: string
  entry?: Entry
  busy: boolean
  submit: Change
  cancel: () => void
}) {
  const [auto, enable] = useState(entry?.auto ?? false)
  const [deleting, confirm] = useState(false)
  const handle = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const form = e.currentTarget
    const data = new FormData(form)
    form.reset()
    void submit('save', {
      site,
      username: data.get('username'),
      password: data.get('password'),
      auto,
    })
  }
  return (
    <section>
      <div className="vault-edit-title row">
        <Button label="返回密码库" onClick={cancel}>
          <ChevronLeft />
        </Button>
        <strong>{site}</strong>
      </div>
      <form className="form-area" onSubmit={handle} autoComplete="off">
        <label>
          平台账号
          <input
            name="username"
            spellCheck={false}
            autoComplete="off"
            required
            maxLength={256}
            autoFocus
          />
        </label>
        <label>
          平台密码
          <input
            name="password"
            type="password"
            autoComplete="new-password"
            required
            maxLength={2048}
          />
        </label>
        <div className="setting-row">
          <div>
            <strong>自动填充</strong>
            <small>点空白账号或密码框填入</small>
          </div>
          <Switch label="自动填充" value={auto} onChange={enable} />
        </div>
        <div className="row end">
          {entry && (
            <Button label="删除凭据" onClick={() => confirm(true)}>
              <Trash2 />
            </Button>
          )}
          <div className="grow" />
          <button type="button" className="quiet" onClick={cancel}>
            取消
          </button>
          <button type="submit" className="primary" disabled={busy}>
            {entry ? '替换登录信息' : '保存'}
          </button>
        </div>
      </form>
      {deleting && (
        <div className="setting-row">
          <div>删除已保存的{site}登录信息？</div>
          <button className="quiet" onClick={() => confirm(false)}>
            取消
          </button>
          <button
            className="primary danger"
            onClick={() => submit('remove', { site })}
            disabled={busy}
          >
            确认删除
          </button>
        </div>
      )}
    </section>
  )
}

export function Vault({ login }: { login?: () => void }) {
  const { run, notify } = useCampus()
  const [state, update] = useState<VaultState>()
  const [busy, wait] = useState(false)
  const [page, go] = useState('')
  const [version, refresh] = useState(0)
  const number = useRef(0)
  const pending = useRef(false)
  const signIn = () => {
    void run('loginAcademic')
    login?.()
  }
  const reset = () => {
    go('')
    refresh((n) => n + 1)
  }
  const submit: Change = async (op, input) => {
    const request = ++number.current
    pending.current = ['unlock', 'unlockDevice', 'enableDevice', 'change', 'create'].includes(op)
    wait(true)
    try {
      const reply = await window.campus.vault(op, input)
      if (number.current !== request) return
      if (reply.error) {
        if (reply.error !== '已取消验证') notify(reply.error, 'error')
        return
      }
      update(reply.status)
      reset()
      if (login && (op === 'unlock' || op === 'unlockDevice')) {
        if (reply.status?.idasReady) signIn()
        else if (!reply.status?.sites.some((entry) => schoolSites.includes(entry.site)))
          go('成电教务')
      }
    } catch {
      if (number.current === request) notify('密码库暂时不可用', 'error')
    } finally {
      if (number.current === request) {
        pending.current = false
        wait(false)
      }
    }
  }
  useEffect(() => {
    let mounted = true
    const off = window.campus.onLock(() => {
      reset()
      update((s) => s && { ...s, unlocked: false, sites: [] })
      void submit('status')
    })
    // Hardware discovery can take longer than opening the settings sheet.
    // Never replace a newer lock state when it finishes.
    void submit('status').then(async () => {
      if (!mounted) return
      const reply = await window.campus.vault('deviceStatus').catch(() => null)
      if (mounted && reply?.status) {
        update((s) => s && { ...s, device: reply.status.device })
      }
    })
    return () => {
      mounted = false
      number.current++
      off()
      if (pending.current) void window.campus.vault('lock')
    }
  }, [])
  const accounts = state?.sites.filter((entry) => schoolSites.includes(entry.site)) || []
  const selected = accounts.find((a) => a.idas)?.site || ''
  const showDevice = state?.device && (state.device.available || state.device.enabled)
  return (
    <>
      <div className="section-title">
        <h2>密码库</h2>
        {state?.unlocked && (
          <button className="plain" onClick={() => submit('lock')}>
            <LockKeyhole />
            锁定
          </button>
        )}
      </div>
      {!state ? (
        busy && <Spinner />
      ) : !state.unlocked || page === 'change' ? (
        <Master
          key={version}
          login={!!login}
          device={state.device}
          mode={!state.created ? 'create' : state.unlocked ? 'change' : 'unlock'}
          busy={busy}
          submit={submit}
          cancel={reset}
        />
      ) : page ? (
        <Site
          site={page}
          entry={state.sites.find((e) => e.site === page)}
          busy={busy}
          submit={submit}
          cancel={reset}
        />
      ) : (
        <>
          {(showDevice || accounts.length > 0) && (
            <section className="device-setting">
              {state.device && showDevice && (
                <div className="setting-row">
                  <div className="row">
                    <DeviceIcon label={state.device.label} />
                    <div>
                      <strong>使用 {state.device.label} 解锁</strong>
                      {!state.device.available ? (
                        <small>设备验证暂不可用</small>
                      ) : (
                        <small>
                          {state.device.sessionOnly
                            ? '支持登录填充，重启后先用主密码解锁'
                            : '密码库锁定时也可验证填充'}
                        </small>
                      )}
                    </div>
                  </div>
                  <Switch
                    label={state.device.label}
                    value={state.device.enabled}
                    disabled={busy}
                    onChange={(on) => submit(on ? 'enableDevice' : 'disableDevice')}
                  />
                </div>
              )}
              {accounts.length > 0 && (
                <div className="setting-row">
                  <div className="row">
                    <GraduationCap />
                    <div>
                      <strong>IDAS 自动登录</strong>
                      <small>教务和成电慕课共用</small>
                    </div>
                  </div>
                  {selected && (
                    <button className="quiet" disabled={busy} onClick={signIn}>
                      登录教务
                    </button>
                  )}
                  {accounts.length === 1 ? (
                    <Switch
                      label="IDAS 自动登录"
                      value={!!selected}
                      disabled={busy}
                      onChange={(enabled) => submit('idas', { site: accounts[0].site, enabled })}
                    />
                  ) : (
                    <Select
                      label="IDAS 自动登录账号"
                      value={selected}
                      disabled={busy}
                      onChange={(site) =>
                        submit('idas', { site: site || selected, enabled: !!site })
                      }
                    >
                      <option value="">关闭</option>
                      {accounts.map(({ site }) => (
                        <option key={site} value={site}>
                          {site}账号
                        </option>
                      ))}
                    </Select>
                  )}
                </div>
              )}
            </section>
          )}
          <section className="vault-list">
            <h3>自动填充</h3>
            {vaultSites.map((site) => {
              const entry = state.sites.find((e) => e.site === site)
              return (
                <div className="setting-row" key={site}>
                  <div>
                    <strong>{site}</strong>
                  </div>
                  {entry && (
                    <>
                      <Switch
                        label={site + '自动填充'}
                        value={entry.auto}
                        onChange={(auto) => submit('auto', { site, auto })}
                        disabled={busy}
                      />
                      <Button
                        label={'打开' + site}
                        onClick={() => run(site === '成电教务' ? 'loginAcademic' : 'portal', site)}
                      >
                        <ArrowUpRight />
                      </Button>
                    </>
                  )}
                  <Button
                    disabled={busy}
                    label={(entry ? '编辑' : '添加') + site}
                    onClick={() => go(site)}
                  >
                    {entry ? <Pencil /> : <Plus />}
                  </Button>
                </div>
              )
            })}
          </section>
          <div className="vault-bottom row">
            <small>10 分钟后自动锁定</small>
            <div className="grow" />
            <button className="link" disabled={busy} onClick={() => go('change')}>
              更改主密码
            </button>
          </div>
        </>
      )}
    </>
  )
}
