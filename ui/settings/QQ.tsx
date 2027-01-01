import { useMemo, useRef, useState } from 'react'
import {
  Check,
  ChevronRight,
  Database,
  MessageCircle,
  RefreshCw,
  Search,
  Plus,
  X,
} from 'lucide-react'
import type { Group } from '../types'
import { useCampus, syncTime } from '../model'
import { Button, Select, Spinner } from '../components/controls'

export function QQ() {
  const { s, run, notify } = useCampus()
  const q = s.weq,
    mac = s.platform === 'darwin'
  const credential = useRef<HTMLInputElement>(null)
  const [port, change] = useState('48765')
  const [list, show] = useState<Group[]>(null),
    [groups, pick] = useState(q.groups),
    [query, search] = useState(''),
    [days, range] = useState(30)
  const [busy, wait] = useState(false),
    [ask, confirm] = useState(false)
  const [names, write] = useState(
    q.mode === 'notices'
      ? q.groups.map((g) => ({ name: g.name, course: g.course || '' }))
      : [{ name: '', course: '' }],
  )
  const courses = useMemo(
    () =>
      Array.from(
        new Set([
          ...(s.timetable.courses[s.timetable.current]?.lessons || []).map((t) => t.course),
          ...s.tasks.filter((t) => t.source === '成电教务').map((t) => t.course),
        ]),
      ).filter(Boolean),
    [s],
  )
  const map = (rows: Group[]) => {
    const unify = (v: string) =>
      v
        ?.normalize('NFKC')
        .replace(/[\s()·（）]/g, '')
        .toLowerCase()
    const sorted = [...courses].sort((a, b) => b.length - a.length)
    const mapped = rows.map((g) => {
      const title = unify(g.name)
      const course = sorted.find((c) => {
        const x = unify(c),
          at = title.indexOf(x)
        return x.length >= 2 && at >= 0 && !/^[iv一二三]/.test(title.slice(at + x.length))
      })
      return { ...g, course: course || '' }
    })
    const ids = new Set(groups.map((g) => g.id))
    show(
      mapped.sort(
        (a, b) =>
          Number(ids.has(b.id)) - Number(ids.has(a.id)) || Number(!!b.course) - Number(!!a.course),
      ),
    )
  }
  const submit = async (fn: () => Promise<any>) => {
    if (busy) return
    wait(true)
    try {
      await fn()
    } catch {
    } finally {
      wait(false)
    }
  }
  const pair = () =>
    submit(async () => {
      const key = credential.current.value
      const rows = await run('pairWeQ', { port: Number(port), credential: key })
      if (credential.current) credential.current.value = ''
      map(rows)
    })
  const visible = list?.filter((g) =>
    (g.name + g.id + g.course).toLowerCase().includes(query.toLowerCase().trim()),
  )
  const select = (g: Group) =>
    pick(groups.some((x) => x.id === g.id) ? groups.filter((x) => x.id !== g.id) : [...groups, g])
  const stop = () =>
    submit(async () => {
      await run('disconnect', null, '已断开 WeQ')
      confirm(false)
      show(null)
      pick([])
    })
  const matchAll = () =>
    pick(
      [...groups, ...list.filter((g) => g.course && !groups.some((x) => x.id === g.id))].slice(
        0,
        100,
      ),
    )
  return (
    <>
      <div className="section-title">
        <h2>QQ 群聊</h2>
        {q.unlocking ? (
          <small role="status">{mac ? '等待钥匙串授权' : '等待系统授权'}</small>
        ) : busy ? (
          <Spinner />
        ) : (
          q.connected && (
            <span className="online">
              {q.mode === 'desktop' ? 'WeQ' : q.mode === 'file' ? '本地群消息' : '系统通知'}
            </span>
          )
        )}
      </div>
      {!q.connected && (
        <section>
          <h3>本机 WeQ</h3>
          <div className="connect-fields">
            <label>
              端口
              <input
                aria-label="本机端口"
                inputMode="numeric"
                value={port}
                onChange={(e) => change(e.target.value)}
              />
            </label>
            <label>
              只读令牌
              <input
                type="password"
                ref={credential}
                aria-label="专用只读令牌"
                placeholder="WeQ → 设置 → 服务"
                autoComplete="off"
              />
            </label>
          </div>
          <button className="primary" disabled={busy} onClick={pair}>
            <MessageCircle />
            连接本机 WeQ
          </button>
          {mac && (
            <button
              className="plain"
              disabled={busy || !s.bridge.ready}
              onClick={() => submit(async () => map(await run('localQQ')))}
            >
              <Database />
              选择 nt_msg.db
            </button>
          )}
        </section>
      )}
      {!q.unlocking && q.error && <p className="warning">{q.error}</p>}
      {q.connected && !list && (
        <section>
          <div className="setting-row">
            <div>
              <strong>关注 {q.groups.length} 个群</strong>
              <small>{syncTime(q.last)}</small>
            </div>
            <Button
              label="立即同步"
              disabled={busy || q.unlocking}
              onClick={() =>
                submit(async () => {
                  const n = await run('poll')
                  notify(n ? '新增 ' + n + ' 项' : '已是最新')
                })
              }
            >
              <RefreshCw />
            </Button>
            {q.mode !== 'notices' && (
              <button
                className="plain"
                disabled={busy || q.unlocking}
                onClick={() =>
                  submit(async () => {
                    const rows = await run('directory')
                    pick(q.groups)
                    map(rows)
                  })
                }
              >
                选择群
                <ChevronRight />
              </button>
            )}
          </div>
          {q.groups.map((g) => {
            const progress = q.progress?.[g.id]
            return (
              <div className="group-status" key={g.id}>
                <div>
                  <strong title={g.name}>{g.name}</strong>
                  {g.course && <small>{g.course}</small>}
                </div>
                {progress && (
                  <span className={progress.failed ? 'alert' : ''}>
                    {progress.failed
                      ? '同步失败'
                      : progress.backfilling
                        ? '补读中'
                        : progress.latest
                          ? syncTime(progress.latest * 1000)
                          : '暂无消息'}
                  </span>
                )}
              </div>
            )
          })}
          {q.mode === 'desktop' && q.groups.length > 0 && (
            <button
              disabled={busy || q.unlocking}
              className="quiet recheck"
              onClick={() =>
                submit(async () => {
                  const report = await run('recheck')
                  notify(
                    '复核 ' +
                      report.checked +
                      ' 条 · 更新 ' +
                      report.updated +
                      ' 项 · 新增 ' +
                      report.added +
                      ' 项',
                  )
                })
              }
            >
              重新分析近期消息
            </button>
          )}
          {q.missing.length > 0 && (
            <button className="quiet" onClick={() => run('ack')}>
              确认已核对 {q.missing.length} 个群的消息缺口
            </button>
          )}
        </section>
      )}
      {list && (
        <section>
          <div className="setting-row">
            <label className="search-box">
              <Search />
              <input
                placeholder="搜索群名或群号"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
            </label>
            <button className="quiet" onClick={matchAll}>
              <Check />
              选择课程群
            </button>
          </div>
          <div className="groups">
            {visible.map((g) => {
              const selected = groups.find((x) => x.id === g.id)
              return (
                <div className="group-row" key={g.id}>
                  <label>
                    <input
                      type="checkbox"
                      aria-label={'课程群 ' + g.id}
                      checked={!!selected}
                      onChange={() => select(g)}
                    />
                    <span title={g.name}>
                      {g.name}
                      <small>{g.id}</small>
                    </span>
                  </label>
                  {selected ? (
                    <input
                      list="group-courses"
                      placeholder="关联课程"
                      value={selected.course || ''}
                      onChange={(e) =>
                        pick(
                          groups.map((x) => (x.id === g.id ? { ...x, course: e.target.value } : x)),
                        )
                      }
                    />
                  ) : (
                    <small>{g.course}</small>
                  )}
                </div>
              )
            })}
          </div>
          <datalist id="group-courses">
            {courses.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
          <div className="setting-row">
            {q.mode === 'desktop' && (
              <Select
                label="新选群同步范围"
                options={[
                  ['0', '仅新消息'],
                  ['7', '最近 7 天'],
                  ['30', '最近 30 天'],
                ]}
                value={String(days)}
                onChange={(v) => range(Number(v))}
              />
            )}
            <div className="grow" />
            <button className="quiet" onClick={() => show(null)}>
              取消
            </button>
            <button
              className="primary"
              disabled={busy}
              onClick={() =>
                submit(async () => {
                  await run('select', { groups, days })
                  show(null)
                  notify('关注群已更新')
                })
              }
            >
              保存 {groups.length} 个群
            </button>
          </div>
        </section>
      )}
      {mac && (!q.mode || q.mode === 'notices') && s.bridge.ready && (
        <details>
          <summary>从 QQ 系统通知识别</summary>
          {names.map((r, i) => (
            <div className="setting-row" key={i}>
              <input
                placeholder="群名称"
                value={r.name}
                onChange={(e) =>
                  write(names.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))
                }
              />
              <input
                placeholder="关联课程"
                value={r.course}
                onChange={(e) =>
                  write(names.map((x, j) => (j === i ? { ...x, course: e.target.value } : x)))
                }
              />
              <Button label="移除群" onClick={() => write(names.filter((_, j) => j !== i))}>
                <X />
              </Button>
            </div>
          ))}
          <button className="plain" onClick={() => write([...names, { name: '', course: '' }])}>
            <Plus />
            添加群
          </button>
          <button className="primary" onClick={() => submit(() => run('notices', names, '已关注'))}>
            保存
          </button>
        </details>
      )}
      {q.connected && (
        <div className="setting-row">
          {ask ? (
            <>
              <button className="quiet" onClick={() => confirm(false)}>
                取消
              </button>
              <button className="primary danger" onClick={stop}>
                确认断开
              </button>
            </>
          ) : (
            <button className="quiet alert" onClick={() => confirm(true)}>
              断开连接
            </button>
          )}
        </div>
      )}
    </>
  )
}
