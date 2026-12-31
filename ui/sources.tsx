import { QQ } from './qq'
import { useState } from 'react'
import { Bell, ChevronRight, CloudDownload, GraduationCap, Layers3, University } from 'lucide-react'
import type { AppState, Run } from './types'
import { when, dow } from '../src/dates.mjs'
const fmt = (n: number) => (n ? when(n).replace('T', ' ') : '尚未同步')
export function Sources({
  s,
  run,
  message,
  initial,
}: {
  s: AppState
  run: Run
  message: (s: string) => void
  initial: string
}) {
  const b = s.bridge,
    ac = s.academic
  const [tab, set] = useState(initial),
    [url, u] = useState(s.updateUrl),
    [school, a] = useState(s.feeds['学院']?.url || ''),
    [words, w] = useState(s.feeds['学院']?.keywords || ''),
    [busy, wait] = useState(false),
    [clear, ask] = useState('')
  async function job(fn: () => Promise<any>) {
    wait(true)
    try {
      await fn()
    } catch {
    } finally {
      wait(false)
    }
  }
  const titles = ['QQ 群聊', '教务系统', '校园公告', '学习平台', '提醒与更新']
  return (
    <div className="sources">
      <div className="segments">
        {titles.map((key) => (
          <button key={key} className={key === tab ? 'active' : ''} onClick={() => set(key)}>
            {key}
          </button>
        ))}
      </div>
      {s.demo ? (
        <p className="tip">示例空间不会连接真实账号，请先返回个人空间。</p>
      ) : (
        <>
          {tab === titles[0] && <QQ s={s} run={run} job={job} busy={busy} message={message} />}
          {tab === titles[1] && (
            <>
              <div className="panel">
                <h2>
                  <GraduationCap />
                  本科教务系统 · EAMS
                  <i />
                  {ac.enabled && !ac.expired ? (
                    <button
                      className="primary"
                      disabled={ac.busy}
                      onClick={() => job(() => run('syncAcademic'))}
                    >
                      {ac.busy ? '同步中…' : '立即同步'}
                    </button>
                  ) : (
                    <button className="primary" onClick={() => run('portal', '成电教务')}>
                      {ac.expired ? '重新认证' : '统一身份认证'} <ChevronRight />
                    </button>
                  )}
                </h2>
                <p>
                  在 eams.uestc.edu.cn/eams
                  的独立窗口完成学校统一身份认证。登录有效期间，启动、唤醒及每 15
                  分钟自动检查。时间明确的安排直接加入日历，信息不全的事项进入收件箱。
                </p>
                <div className="syncrow">
                  {['课表', '选课', '考试', '成绩'].map((k) => (
                    <span
                      className={
                        'badge ' + (!ac.expired && ac.found?.includes(k) ? 'green' : 'gray')
                      }
                      key={k}
                    >
                      {k} ·{' '}
                      {ac.expired
                        ? '需认证'
                        : k === '选课' && ac.selectionClosed
                          ? '未开放'
                          : ac.found?.includes(k)
                            ? '已识别'
                            : ac.busy
                              ? '读取中'
                              : ac.attempt
                                ? '未识别'
                                : '未连接'}
                    </span>
                  ))}
                </div>
                {ac.enabled && (
                  <div className="sub">
                    上次读取　{ac.last ? fmt(ac.last) : '尚无记录'}
                    <i />
                    <button className="link" onClick={() => run('portal', '成电教务')}>
                      打开教务系统 <ChevronRight />
                    </button>
                  </div>
                )}
                {ac.event === 'returning' && <p>学校认证已完成，正在进入本科教务系统…</p>}
                {ac.event === 'dashboard' && (
                  <p className="error">
                    学校已完成认证。请在「最近访问应用」里打开「教务处-本科教务系统」。
                  </p>
                )}
                {ac.event === 'unavailable' && (
                  <p className="error">暂时无法打开学校页面，请检查网络后重试。</p>
                )}
                {ac.problem && <p className="error">{ac.problem}</p>}
                <div className="line">
                  <label>
                    学期第一周的周一
                    <input
                      type="date"
                      value={s.semester}
                      onChange={(e) => {
                        if (e.target.value && dow(e.target.value) !== 1)
                          return message('请选择周一')
                        run('semester', e.target.value)
                      }}
                    />
                  </label>
                  <i />
                  <button className="plain" onClick={() => ask('成电教务')}>
                    清除登录状态
                  </button>
                </div>
              </div>
            </>
          )}
          {tab === titles[2] && (
            <>
              {['教务处', '学院'].map((name) => (
                <div className="panel" key={name}>
                  <h2>
                    <University />
                    {name}通知
                    <i />
                    <span className="badge gray">{s.feeds[name] ? '每小时检查' : '未订阅'}</span>
                  </h2>
                  {name === '学院' ? (
                    <>
                      <label>
                        学院官网通知列表地址
                        <input
                          type="url"
                          placeholder="https://…uestc.edu.cn/…"
                          value={school}
                          onChange={(e) => a(e.target.value)}
                        />
                      </label>
                      <label>
                        只关注这些关键词，留空接收全部
                        <input
                          value={words}
                          onChange={(e) => w(e.target.value)}
                          placeholder="例如：本科生 奖学金 综测"
                        />
                      </label>
                    </>
                  ) : (
                    <p>
                      订阅教务处「学生事务公告」。首次仅导入最新 5 条，之后新增的公告进入收件箱。
                    </p>
                  )}
                  {s.feedErrors[name] && <p className="error">{s.feedErrors[name]}</p>}
                  <footer>
                    <small>{fmt(s.checked[name])}</small>
                    <i />
                    {s.feeds[name] && (
                      <button className="plain" onClick={() => run('feed', { name, remove: true })}>
                        停止订阅
                      </button>
                    )}
                    <button
                      disabled={busy}
                      className="primary"
                      onClick={() =>
                        job(async () => {
                          const n = await run('feed', {
                            name,
                            url: school.trim(),
                            keywords: name === '学院' ? words : '',
                          })
                          message('已同步，新增 ' + n + ' 条通知')
                        })
                      }
                    >
                      {busy ? '同步中…' : s.feeds[name] ? '保存并同步' : '订阅并同步'}
                    </button>
                  </footer>
                </div>
              ))}
            </>
          )}
          {tab === titles[3] && (
            <>
              <p className="tip">
                各平台独立登录。打开作业或测验列表，导入当前页或选中文字。当前为手动导入，提交后请自行勾选完成。
              </p>
              {Object.keys(s.sites)
                .filter((n) => n !== '成电教务')
                .map((n) => (
                  <div className="panel" key={n}>
                    <h2>
                      <Layers3 />
                      {n}
                    </h2>
                    <footer>
                      <small>{s.sites[n] ? '上次导入 ' + fmt(s.sites[n]) : '尚未导入'}</small>
                      <i />
                      <button className="plain" onClick={() => ask(n)}>
                        清除登录状态
                      </button>
                      <button className="primary" onClick={() => run('portal', n)}>
                        登录与导入 <ChevronRight />
                      </button>
                    </footer>
                  </div>
                ))}
            </>
          )}
          {clear && (
            <div className="panel">
              <p>清除 {clear} 在本应用内的登录与对比记录？已有待办会保留。</p>
              <button
                className="danger"
                onClick={() =>
                  job(async () => {
                    await run('clear', clear, '已清除')
                    ask('')
                  })
                }
              >
                确认清除
              </button>
              <button className="plain" onClick={() => ask('')}>
                取消
              </button>
            </div>
          )}
          {tab === titles[4] && (
            <>
              <div className="panel">
                <h2>
                  <Bell />
                  系统提醒
                  <i />
                  <button
                    className="plain"
                    onClick={() => run('test', null, '已请求系统通知，请检查通知权限')}
                  >
                    发送测试通知
                  </button>
                </h2>
                <p>
                  编辑事项时可多选提前时间。关闭窗口后保持后台运行，完全退出或关机期间暂停通知。下次启动时会合并补发仍有效的提醒。
                </p>
              </div>
              {s.platform === 'darwin' && (
                <div className="panel">
                  <h2>
                    <CloudDownload />
                    WeQ 原生组件
                    <i />
                    <span className={'badge ' + (b.ready ? 'green' : 'red')}>
                      {b.ready ? '有效' : b.expires ? '已过期' : '未安装'}
                    </span>
                  </h2>
                  <p>
                    每版自构建起有效 30 天。启动及每 6
                    小时检查一次，验证签名后自动安装新版。组件到期将暂停读取 QQ
                    通知和本地消息库。本机 WeQ 连接可独立运行。
                  </p>
                  <div className="sub">
                    到期时间　{b.expires ? fmt(b.expires * 1000) : '—'}
                    <i />
                    最近检查　{fmt(b.checked)}
                  </div>
                  <label>
                    私有更新目录
                    <input
                      type="url"
                      value={url}
                      onChange={(e) => u(e.target.value)}
                      placeholder="https://…/releases/"
                    />
                  </label>
                  <p>
                    {s.updateUrl
                      ? '已启用远程和本地更新'
                      : '当前仅检查本地签名包，未配置远程发布地址。'}
                  </p>
                  {b.error && <p className="error">{b.error}</p>}
                  <footer>
                    <button className="plain" onClick={() => run('updatesFolder')}>
                      打开本地更新目录
                    </button>
                    <i />
                    <button
                      className="primary"
                      disabled={busy}
                      onClick={() =>
                        job(async () => {
                          const status = await run('update', url.trim())
                          if (!status.error) message('检查完成')
                        })
                      }
                    >
                      {busy ? '正在检查…' : '保存并检查更新'}
                    </button>
                  </footer>
                </div>
              )}
            </>
          )}
        </>
      )}
    </div>
  )
}
