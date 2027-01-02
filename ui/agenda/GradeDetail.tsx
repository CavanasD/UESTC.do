import { useEffect, useState } from 'react'
import { Close, Modal, Spinner } from '../components/controls'
import { useCampus } from '../model'
import { termLabel } from '../../src/terms.mjs'

export type Rule = { factor: number; excluded: boolean }
export type Breakdown = {
  usualWeight?: number
  finalWeight?: number
  items?: { name: string; score: string; weight?: number }[]
}
export type GradeRow = Breakdown & {
  id: string
  term: string
  course: string
  code?: string
  section?: string
  score: string
  credits: string
  points: string
  category?: string
  usual?: string
  final?: string
  makeup?: string
  hasDetails?: boolean
  choice?: Rule
}

export function GradePart({ row, field }: { row: GradeRow; field: 'usual' | 'final' }) {
  const weight = field === 'usual' ? row.usualWeight : row.finalWeight
  const value = row[field]
  return (
    <span className={'grade-part ' + field}>
      <span className={!value ? 'no-mark' : ''}>{value || '—'}</span>
      {weight != null && (
        <span className="grade-ratio" title={'占总评 ' + weight + '%'}>
          {weight}%
        </span>
      )}
    </span>
  )
}

export function GradeDetail({
  row,
  close,
  save,
}: {
  row: GradeRow
  close: () => void
  save: (detail: Breakdown) => void
}) {
  const { run } = useCampus()
  const [status, setStatus] = useState(row.hasDetails ? 'loading' : 'ready')
  const [attempt, retry] = useState(0)
  useEffect(() => {
    if (!row.hasDetails) return
    let active = true
    setStatus('loading')
    run('gradeDetail', { term: row.term, id: row.id })
      .then((detail) => {
        if (!active) return
        if (detail) save(detail)
        setStatus(detail ? 'ready' : 'missing')
      })
      .catch(() => {
        if (active) setStatus('missing')
      })
    return () => {
      active = false
    }
  }, [row.id, row.term, row.hasDetails, run, attempt])
  const meta = [
    termLabel(row.term).replace(' 学年 · ', ' '),
    row.category,
    row.code,
    row.section && '课序号 ' + row.section,
  ]
  return (
    <Modal label="成绩详情" className="grade-dialog" onClose={close}>
      <header>
        <div>
          <h2>{row.course}</h2>
          <small>{meta.filter(Boolean).join(' · ')}</small>
        </div>
        <Close action={close} />
      </header>
      <div className="main-scroll">
        <div className="grade-detail-metrics">
          <div>
            <small>总评</small>
            <strong className="accent">{row.score || '待公布'}</strong>
          </div>
          <div>
            <small>绩点</small>
            <strong>{row.points || '—'}</strong>
          </div>
          <div>
            <small>学分</small>
            <strong>{row.credits || '—'}</strong>
          </div>
        </div>
        <div className="grade-components">
          <div>
            <span>平时成绩</span>
            <GradePart row={row} field="usual" />
          </div>
          <div>
            <span>期末成绩</span>
            <GradePart row={row} field="final" />
          </div>
          {row.makeup && (
            <div>
              <span>补考总评</span>
              <strong>{row.makeup}</strong>
            </div>
          )}
        </div>
        {!!row.items?.length && (
          <section>
            <h3>平时明细</h3>
            {row.items.map((item, i) => (
              <div key={i} className="grade-item">
                <span>{item.name}</span>
                {item.weight != null && (
                  <span className="grade-ratio" title="占平时成绩">
                    {item.weight}%
                  </span>
                )}
                <strong>{item.score}</strong>
              </div>
            ))}
          </section>
        )}
        {status === 'loading' && !row.items?.length && (
          <div className="grade-info" role="status">
            <Spinner />
            读取平时明细
          </div>
        )}
        {status === 'missing' && !row.items?.length && (
          <div className="grade-info">
            明细暂时无法读取
            <button className="link" onClick={() => retry((n) => n + 1)}>
              重试
            </button>
          </div>
        )}
      </div>
    </Modal>
  )
}
