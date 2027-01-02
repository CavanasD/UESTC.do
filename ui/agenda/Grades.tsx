import { useState, useEffect, useRef } from 'react'
import { GraduationCap, RotateCcw } from 'lucide-react'
import { useCampus, syncTime, errorText } from '../model'
import { Empty, Spinner, Tabs, Select, Button } from '../components/controls'
import { numericGrade, factorValue, weightedAverage } from '../../src/grade-evaluation.mjs'
import { termLabel } from '../../src/terms.mjs'

type Rule = { factor: number; excluded: boolean }
type Row = {
  id: string
  term: string
  course: string
  score: string
  credits: string
  points: string
  category?: string
  choice?: Rule
}
type Sheet = { at: number; rows: Row[]; warning?: string }
type Props = { term: string; refresh: number; onBusy: (active: boolean) => void }
const base: Rule = { factor: 1, excluded: false }
const scoreText = (v: number | null) =>
  v == null ? '—' : (Math.round(Number((v * 100).toFixed(8))) / 100).toFixed(2)
const special = (r: Row) => /挑战(?:性)?课|图灵/.test(r.course + ' ' + (r.category || ''))
const scopeOptions: [string, string][] = [
  ['term', '本学期'],
  ['year', '本学年'],
  ['all', '全部学期'],
]

function Factor({ row, rule, save }: { row: Row; rule: Rule; save: (rule: Rule) => void }) {
  const [draft, set] = useState<string | null>(null)
  const commit = (value: string) => {
    set(null)
    const factor = factorValue(value)
    if (factor && factor !== rule.factor) save({ ...rule, factor })
  }
  return (
    <div className="grade-factor">
      <label>
        ×
        <input
          aria-label={row.course + ' 成绩系数'}
          aria-invalid={draft != null && factorValue(draft) === null}
          inputMode="decimal"
          disabled={rule.excluded}
          value={draft ?? String(rule.factor)}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => set(e.target.value)}
          onBlur={(e) => commit(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur()
            if (e.key === 'Escape') {
              e.stopPropagation()
              e.currentTarget.value = String(rule.factor)
              e.currentTarget.blur()
            }
          }}
        />
      </label>
      <button
        type="button"
        disabled={rule.excluded}
        aria-label={row.course + ' 乘以 1.1'}
        aria-pressed={rule.factor === 1.1}
        onClick={() => save({ ...rule, factor: rule.factor === 1.1 ? 1 : 1.1 })}
      >
        +10%
      </button>
    </div>
  )
}

function GradeTable({
  sheet,
  evaluate,
  scope,
}: {
  sheet: Sheet
  evaluate: boolean
  scope: string
}) {
  const { run } = useCampus()
  const { rows } = sheet
  const [choices, change] = useState<Record<string, Rule>>(() =>
    Object.fromEntries(rows.filter((r) => r.choice).map((r) => [r.id, r.choice])),
  )
  const original = weightedAverage(rows)
  const result = weightedAverage(rows, choices)
  const update = (items: (Rule & { id: string })[]) => {
    const next = { ...choices }
    for (const { id, ...rule } of items) next[id] = rule
    change(next)
    void run('gradeWeights', items).catch(() =>
      change((current) => (current === next ? choices : current)),
    )
  }
  const adjusted = rows.filter(
    (r) =>
      choices[r.id]?.excluded ||
      (choices[r.id]?.factor !== undefined && choices[r.id].factor !== 1),
  )
  const bonus = rows.filter(
    (r) =>
      special(r) &&
      numericGrade(r) &&
      !choices[r.id]?.excluded &&
      (choices[r.id]?.factor ?? 1) === 1,
  )
  return (
    <>
      <div className={'grade-summary' + (evaluate ? ' evaluating' : '')}>
        <div>
          <small>{evaluate ? '评估均分' : '学分加权均分'}</small>
          <b aria-live="polite" title="成绩 × 系数 × 学分之和，除以计入学分">
            {scoreText(evaluate ? result.mean : original.mean)}
          </b>
        </div>
        {evaluate && (
          <div>
            <small>原始均分</small>
            <strong>{scoreText(original.mean)}</strong>
          </div>
        )}
        <div>
          <small>计入学分</small>
          <strong>{Number((evaluate ? result : original).credits.toFixed(3))}</strong>
        </div>
        <div>
          <small>计入课程</small>
          <strong>
            {(evaluate ? result : original).count} <em>/ {rows.length}</em>
          </strong>
        </div>
        <div className="grow" />
        {evaluate ? (
          <>
            {!!bonus.length && (
              <button
                className="plain"
                onClick={() =>
                  update(bonus.map((r) => ({ id: r.id, excluded: false, factor: 1.1 })))
                }
              >
                挑战课、图灵课 ×1.1
              </button>
            )}
            <Button
              label="重置当前评估"
              disabled={!adjusted.length}
              onClick={() => update(adjusted.map((r) => ({ id: r.id, ...base })))}
            >
              <RotateCcw />
            </Button>
          </>
        ) : (
          <small>{syncTime(sheet.at)} 更新</small>
        )}
      </div>
      <table className={evaluate ? 'assessment-table' : ''}>
        <thead>
          <tr>
            <th scope="col">课程</th>
            <th scope="col">学分</th>
            {!evaluate && <th scope="col">绩点</th>}
            <th scope="col">成绩</th>
            {evaluate && (
              <>
                <th scope="col">成绩系数</th>
                <th scope="col">调整后</th>
              </>
            )}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const value = numericGrade(r)
            const rule = choices[r.id] || base
            const save = (v: Rule) => update([{ id: r.id, ...v }])
            const excluded = !value || rule.excluded
            return (
              <tr key={r.id} className={evaluate && excluded ? 'omitted' : ''}>
                <th scope="row">
                  <label>
                    {evaluate && (
                      <input
                        type="checkbox"
                        aria-label={'计入 ' + r.course}
                        checked={!excluded}
                        disabled={!value}
                        onChange={(e) => save({ ...rule, excluded: !e.target.checked })}
                      />
                    )}
                    <span>
                      {r.course}
                      {evaluate && r.category && special(r) && !r.course.includes(r.category) && (
                        <small className="accent">{r.category}</small>
                      )}
                      {scope !== 'term' && (
                        <small>{termLabel(r.term).replace(' 学年 · ', ' ')}</small>
                      )}
                    </span>
                  </label>
                </th>
                <td>{r.credits || '—'}</td>
                {!evaluate && <td>{r.points || '—'}</td>}
                <td>{r.score}</td>
                {evaluate && (
                  <>
                    <td>
                      {value ? (
                        <Factor row={r} rule={rule} save={save} />
                      ) : (
                        <small>{Number(r.credits) > 0 ? '等级制' : '无学分'}</small>
                      )}
                    </td>
                    <td className={!excluded && rule.factor !== 1 ? 'accent' : ''}>
                      {excluded ? '—' : scoreText(value.score * rule.factor)}
                    </td>
                  </>
                )}
              </tr>
            )
          })}
        </tbody>
      </table>
    </>
  )
}

export function Grades({ term, refresh, onBusy }: Props) {
  const { s, run } = useCampus()
  const [mode, select] = useState('成绩单')
  const [scope, range] = useState('term')
  const [answer, show] = useState<{ key: string; data: Sheet | null; error?: string }>()
  const [loading, wait] = useState(false)
  const lastRequest = useRef(refresh)
  const { enabled, expired, last, busy } = s.academic
  const login = !s.demo && (!enabled || expired)
  const key = term + '/' + scope
  const current = answer?.key === key ? answer : undefined
  useEffect(() => {
    let active = true
    const force = lastRequest.current !== refresh
    lastRequest.current = refresh
    wait(true)
    onBusy(true)
    run('grades', { term, scope, force })
      .then((data) => {
        if (active) show({ key, data, error: data?.warning })
      })
      .catch((e) => {
        if (active) show({ key, data: null, error: errorText(e) })
      })
      .finally(() => {
        if (active) {
          wait(false)
          onBusy(false)
        }
      })
    return () => {
      active = false
      onBusy(false)
    }
  }, [key, enabled, expired, last, run, refresh])
  return (
    <div className="grade-panel">
      <div className="grade-bar">
        <Tabs label="成绩视图" items={['成绩单', '均分评估']} value={mode} onChange={select} />
        <div className="grow" />
        {loading && current?.data && <Spinner />}
        <Select label="成绩范围" value={scope} options={scopeOptions} onChange={range} />
      </div>
      {current?.data ? (
        <div className="main-scroll grade-view" key={key}>
          {(current.error || (login && scope !== 'term')) && (
            <small className="grade-warning">{current.error || '显示已缓存的学期'}</small>
          )}
          <GradeTable
            sheet={current.data}
            scope={scope}
            evaluate={mode === '均分评估'}
            key={current.data.at}
          />
        </div>
      ) : loading || !current || busy ? (
        <Empty icon={<Spinner />}>读取成绩</Empty>
      ) : (
        <Empty
          icon={<GraduationCap />}
          action={
            login && (
              <button className="primary" onClick={() => run('loginAcademic')}>
                登录教务
              </button>
            )
          }
        >
          {current.error ||
            (login ? '登录后同步成绩' : scope === 'term' ? '暂无本学期成绩' : '暂无成绩')}
        </Empty>
      )}
    </div>
  )
}
