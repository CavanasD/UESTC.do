import { useState, useEffect } from 'react'
import { GraduationCap } from 'lucide-react'
import { useCampus, syncTime, errorText } from '../model'
import { Empty, Spinner } from '../components/controls'

type Sheet = {
  at: number
  rows: { course: string; credits: string; points: string; score: string }[]
}

export function Grades({ term }: { term: string }) {
  const { s, run } = useCampus()
  const [sheet, set] = useState<Sheet | null>()
  const [problem, tell] = useState('')
  const { enabled, expired, last, busy } = s.academic
  const login = !s.demo && (!enabled || expired)
  useEffect(() => {
    let active = true
    tell('')
    run('grades', term)
      .then((result) => {
        if (active) set(result)
      })
      .catch((e) => {
        if (!active) return
        tell(errorText(e))
        set(null)
      })
    return () => {
      active = false
    }
  }, [term, enabled, last, run])
  if (!sheet) {
    if (sheet === undefined || busy) return <Empty icon={<Spinner />}>读取成绩</Empty>
    return (
      <Empty
        icon={<GraduationCap />}
        action={
          login && (
            <button className="primary" onClick={() => run('portal', '成电教务')}>
              登录教务
            </button>
          )
        }
      >
        {problem || '暂无本学期成绩'}
      </Empty>
    )
  }
  return (
    <div className="main-scroll grade-view">
      <table>
        <caption>
          <strong>{sheet.rows.length} 门课程</strong>
          <small>{syncTime(sheet.at)} 更新</small>
        </caption>
        <thead>
          <tr>
            <th>课程</th>
            <th>学分</th>
            <th>绩点</th>
            <th>成绩</th>
          </tr>
        </thead>
        <tbody>
          {sheet.rows.map((r, i) => (
            <tr key={r.course + i}>
              <th scope="row">{r.course}</th>
              <td>{r.credits || '—'}</td>
              <td>{r.points || '—'}</td>
              <td>{r.score}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
