import { useRef, useState } from 'react'
import { Bell, Database, MessageCircle, Plus, RefreshCw, Trash2 } from 'lucide-react'
import type { AppState, Group, Run } from './types'
import { when } from '../src/dates.mjs'
export function QQ({
  s,
  run,
  job,
  busy,
  message,
}: {
  s: AppState
  run: Run
  job: (fn: () => Promise<any>) => void
  busy: boolean
  message: (m: string) => void
}) {
  const q = s.weq
  const credential = useRef<HTMLInputElement>(null)
  const [days, setDays] = useState(30),
    [port, setPort] = useState('48765')
  const mac = s.platform === 'darwin'
  const desktop = q.mode === 'desktop'
  const courses = [
    ...new Set(s.tasks.filter((t) => t.source === '成电教务' && t.course).map((t) => t.course)),
  ]
  const normalized = (s: string) =>
    s
      .normalize('NFKC')
      .replace(/[\s·（）()]/g, '')
      .toLowerCase()
      .replace(/(?:iii|ii|i|[一二三])$/, '')
  const courseOf = (name: string) =>
    courses.find((c) => normalized(c).length >= 2 && normalized(name).includes(normalized(c))) || ''
  const suggestions = (data: Group[]) =>
    data
      .map((g) => ({ ...g, course: courseOf(g.name) }))
      .sort((a, b) => Number(!!b.course) - Number(!!a.course))

  const [groups, choose] = useState(q.groups),
    [rows, put] = useState<Group[]>(),
    [search, find] = useState('')
  const [names, write] = useState(
    q.mode === 'notices'
      ? q.groups.map(({ name, course }) => ({ name, course: course || '' }))
      : [{ name: '', course: '' }],
  )
  return (
    <>
      <div className="panel">
        <h2>
          <MessageCircle />
          QQ 群消息
          <i />
          {mac && !desktop && (
            <span className={'badge ' + (s.bridge.ready ? 'green' : 'red')}>
              {s.bridge.ready ? '原生组件就绪' : '组件不可用'}
            </span>
          )}
        </h2>
        <p>只同步勾选的群，识别出的作业、考试和改期通知先进入收件箱。</p>
        {q.connected && (
          <>
            <div className="sub">
              {desktop ? '本机 WeQ' : q.mode === 'file' ? '本地消息库' : 'QQ 通知'} · 已关注{' '}
              {q.groups.length} 个群
              <i />
              <button
                className="plain"
                disabled={busy || !q.groups.length}
                onClick={() => job(async () => message('新增 ' + (await run('poll')) + ' 条候选'))}
              >
                <RefreshCw />
                立即检查
              </button>
              <button
                className="danger"
                onClick={() =>
                  job(async () => {
                    await run('disconnect')
                    put(undefined)
                    choose([])
                    write([{ name: '', course: '' }])
                  })
                }
              >
                停止并断开
              </button>
            </div>
            <p>
              {!q.groups.length
                ? '请先选择课程群'
                : q.last
                  ? '最近检查　' + when(q.last).replace('T', ' ')
                  : '等待首次检查'}
            </p>
          </>
        )}
        {q.error && <p className="error">{q.error}</p>}
        {q.missing.length > 0 && (
          <p className="tip">
            部分消息可能未同步，请在 QQ 中核对。
            <button className="link" onClick={() => run('ack')}>
              已核对
            </button>
          </p>
        )}
      </div>
      {!q.mode && (
        <div className="panel">
          <h2>
            <MessageCircle />
            本机 WeQ
          </h2>
          <p>
            在 WeQ 的「设置 → 服务 → MCP 服务器」创建 UESTC.do
            专用令牌，仅为当前账号选择「只读」。授权按账号生效，本应用只查询群列表和所选群的本地消息。
          </p>
          <div className="line">
            <label className="port">
              本机端口
              <input inputMode="numeric" value={port} onChange={(e) => setPort(e.target.value)} />
            </label>
            <label>
              专用只读令牌
              <input
                ref={credential}
                type="password"
                autoComplete="off"
                spellCheck={false}
                placeholder="仅在本机保存，使用系统密钥存储加密"
              />
            </label>
            <button
              className="primary"
              disabled={busy}
              onClick={() =>
                job(async () => {
                  const input = credential.current
                  if (!input?.value.trim()) return message('请粘贴 WeQ 专用只读令牌')
                  const list = await run('pairWeQ', { port: Number(port), credential: input.value })
                  input.value = ''
                  choose([])
                  put(suggestions(list))
                  find('')
                })
              }
            >
              {busy ? '连接中…' : '连接本机 WeQ'}
            </button>
          </div>
        </div>
      )}
      {(desktop || (mac && (!q.mode || q.mode === 'file'))) && (
        <div className="panel">
          <h2>
            <Database />
            {desktop ? '关注课程群' : '本地群消息库'}
            <i />
            {!rows && (
              <button
                className="plain"
                disabled={busy || (!desktop && !s.bridge.ready)}
                onClick={() =>
                  job(async () => {
                    const list = await run(q.connected ? 'directory' : 'localQQ')
                    if (list) {
                      put(desktop ? suggestions(list) : list)
                      choose(q.connected ? q.groups : [])
                      find('')
                    }
                  })
                }
              >
                {q.connected ? '管理关注群' : '选择 nt_msg.db'}
              </button>
            )}
          </h2>
          {desktop ? (
            <p>
              匹配教务课程的群优先显示，需手动勾选。保持 WeQ 账号打开，每 45
              秒检查一次。停止并断开会清除本机连接，彻底撤销请到 WeQ 删除该令牌。
            </p>
          ) : (
            <p>
              内置 WeQ Native 只读模块。支持本人可读的明文库，自动跟踪文件增量。原版 QQ
              加密库可用系统通知模式。
            </p>
          )}
          {!rows &&
            q.groups.map((g) => {
              const entry = q.progress?.[g.id]
              return (
                <div className="group-status" key={g.id}>
                  <b>{g.name}</b>
                  <small>{g.course || '未关联课程'}</small>
                  <i />
                  {desktop && (
                    <small>
                      {entry?.failed
                        ? '同步失败，稍后重试'
                        : entry?.backfilling
                          ? '正在补读'
                          : !entry?.checked
                            ? '尚未同步'
                            : entry.latest
                              ? '最近消息 ' + when(entry.latest * 1000).replace('T', ' ')
                              : '范围内暂无消息'}
                      {entry?.skipped ? ' · 已跳过无时间或编号的记录' : ''}
                    </small>
                  )}
                </div>
              )
            })}
          {rows && (
            <>
              <input
                value={search}
                onChange={(e) => find(e.target.value)}
                placeholder="搜索群名称或群号"
              />
              <div className="grouplist">
                {rows
                  .filter((g) =>
                    (g.name + g.id + (g.course || ''))
                      .toLowerCase()
                      .includes(search.trim().toLowerCase()),
                  )
                  .map((g) => {
                    const active = groups.find((s) => s.id === g.id)
                    return (
                      <div className="group" key={g.id}>
                        <label>
                          <input
                            type="checkbox"
                            checked={!!active}
                            onChange={() =>
                              choose(active ? groups.filter((s) => s.id !== g.id) : [...groups, g])
                            }
                          />
                          {g.name} <small>{g.id}</small>
                        </label>
                        {!active && g.course && <small>{g.course}</small>}
                        {active && (
                          <input
                            placeholder="关联课程"
                            value={active.course || ''}
                            onChange={(e) =>
                              choose(
                                groups.map((r) =>
                                  g.id === r.id ? { ...r, course: e.target.value } : r,
                                ),
                              )
                            }
                          />
                        )}
                      </div>
                    )
                  })}
              </div>
              <footer>
                {desktop && (
                  <div className="backfill">
                    新选群同步范围
                    <select
                      aria-label="新选群同步范围"
                      value={days}
                      onChange={(e) => setDays(Number(e.target.value))}
                    >
                      <option value={0}>仅新消息</option>
                      <option value={7}>最近 7 天</option>
                      <option value={30}>最近 30 天</option>
                    </select>
                  </div>
                )}
                <i />
                <button className="plain" onClick={() => put(undefined)}>
                  取消
                </button>
                <button
                  className="primary"
                  disabled={busy}
                  onClick={() =>
                    job(async () => {
                      await run(
                        'select',
                        { groups, days: desktop ? days : 0 },
                        groups.length ? '已保存选群，正在检查' : '已停止关注群消息',
                      )
                      put(undefined)
                    })
                  }
                >
                  保存 {groups.length} 个群
                </button>
              </footer>
            </>
          )}
        </div>
      )}
      {mac && (!q.mode || q.mode === 'notices') && (
        <div className="panel">
          <h2>
            <Bell />
            QQ 通知
          </h2>
          <p>
            填写 QQ 通知中显示的完整群名。授权 macOS 辅助功能后，匹配新出现的 QQ
            横幅。请打开消息预览，静音、折叠或未显示的消息可能遗漏。同名会话无法区分。
          </p>
          {names.map((g, i) => (
            <div className="line" key={i}>
              <label>
                群名
                <input
                  value={g.name}
                  placeholder="例如 数据结构教学群"
                  onChange={(e) =>
                    write(names.map((v, j) => (i === j ? { ...v, name: e.target.value } : v)))
                  }
                />
              </label>
              <label>
                关联课程
                <input
                  placeholder="可选"
                  value={g.course}
                  onChange={(e) =>
                    write(names.map((v, j) => (i === j ? { ...v, course: e.target.value } : v)))
                  }
                />
              </label>
              <button
                className="icon"
                disabled={names.length < 2}
                onClick={() => write(names.filter((_, j) => i !== j))}
              >
                <Trash2 />
              </button>
            </div>
          ))}
          <footer>
            <button className="link" onClick={() => write([...names, { name: '', course: '' }])}>
              <Plus />
              添加群
            </button>
            <i />
            <button
              className="primary"
              disabled={busy || !s.bridge.ready || names.some((g) => !g.name.trim())}
              onClick={() => job(() => run('notices', names, '已保存关注群'))}
            >
              {q.connected ? '保存关注群' : '授权并开启'}
            </button>
          </footer>
        </div>
      )}
    </>
  )
}
