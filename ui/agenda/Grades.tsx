import { useState, useEffect, useRef } from 'react'
import {
  GraduationCap,
  RotateCcw,
  SlidersHorizontal,
  List,
  CloudOff,
  ChevronRight,
  ChartSpline,
} from 'lucide-react'
import { useCampus, syncTime, errorText, groupBy } from '../model'
import { Empty, Spinner, Select, Button } from '../components/controls'
import {
  numericGrade,
  factorValue,
  weightedAverage,
  weightedPoints,
} from '../../src/grade-evaluation.mjs'
import { termLabel } from '../../src/terms.mjs'
import { GradeTrend, type Overview } from './GradeTrend'

import {
  GradePart,
  GradeDetail,
  type GradeRow as Row,
  type Rule,
  type Breakdown,
} from './GradeDetail'
type Sheet = { at: number; rows: Row[]; warning?: string; partial?: boolean; overview: Overview }
type Props = {
  evaluate: boolean
  toggle: () => void
  term: string
  scope: 'term' | 'year' | 'all'
  refresh: number
  retry: () => void
  onBusy: (active: boolean) => void
}
const base: Rule = { factor: 1, excluded: false }
const scoreText = (v: number | null) =>
  v == null ? '—' : (Math.round(Number((v * 100).toFixed(8))) / 100).toFixed(2)
const special = (r: Row) => /挑战(?:性)?课|图灵/.test(r.course + ' ' + (r.category || ''))
export function GradeRange({
  value,
  options,
  onChange,
}: {
  value: string
  options: [string, string][]
  onChange: (value: string) => void
}) {
  const { s } = useCampus()
  const known = new Set([
    ...(s.academic.gradeTerms || []),
    s.timetable.current,
    s.timetable.selected,
  ])
  const terms = options.filter(([key]) => known.has(key) || key <= s.timetable.current)
  const years = [...new Set(terms.map(([key]) => key.slice(0, 4)))]
  return (
    <Select label="成绩范围" className="term-select" value={value} onChange={onChange}>
      <option value="all">全部学期</option>
      <optgroup label="学期">
        {terms.map(([key, label]) => (
          <option key={key} value={key}>
            {label}
          </option>
        ))}
      </optgroup>
      <optgroup label="学年">
        {years.map((y) => (
          <option key={y} value={'year:' + y}>
            {y}–{Number(y) + 1} 学年
          </option>
        ))}
      </optgroup>
    </Select>
  )
}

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

function GradeMode({ evaluate, toggle }: Pick<Props, 'evaluate' | 'toggle'>) {
  return (
    <button className={evaluate ? 'tiny selected' : 'plain'} onClick={toggle}>
      {evaluate ? <List /> : <SlidersHorizontal />}
      {evaluate ? '成绩单' : '均分评估'}
    </button>
  )
}

function GradeTable({
  sheet,
  evaluate,
  scope,
  toggle,
  loading,
}: {
  sheet: Sheet
  evaluate: boolean
  scope: string
  toggle: () => void
  loading: boolean
}) {
  const { run } = useCampus()
  const [open, select] = useState<string | null>(null)
  const [trend, setTrend] = useState(false)
  const [details, remember] = useState<Record<string, Breakdown>>({})
  const rows = sheet.rows.map((row) => (details[row.id] ? { ...row, ...details[row.id] } : row))
  const current = rows.find((row) => row.id === open)
  const gpa = weightedPoints(rows)
  const weighted =
    rows.filter((row) => row.usualWeight != null || row.finalWeight != null).length > 0
  const [choices, change] = useState<Record<string, Rule>>(() =>
    Object.fromEntries(rows.filter((r) => r.choice).map((r) => [r.id, r.choice])),
  )
  const original = weightedAverage(rows)
  const result = weightedAverage(rows, choices)
  const { overview } = sheet
  const rangeLabel = scope === 'all' ? '累计均分' : scope === 'year' ? '学年均分' : '学期均分'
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
      {!sheet.partial && (
        <div className={'grade-summary' + (evaluate ? ' evaluating' : '')}>
          <div>
            <small>{evaluate ? '评估均分' : rangeLabel}</small>
            <b
              aria-live="polite"
              title={
                evaluate
                  ? '成绩 × 系数 × 学分之和，除以计入学分'
                  : '按学分加权，计入已公布的百分制总评'
              }
            >
              {scoreText(evaluate ? result.mean : original.mean)}
            </b>
          </div>
          {!evaluate && scope !== 'all' && (
            <div
              title={
                '全部已同步学期 · ' +
                overview.count +
                ' 门 · ' +
                Number(overview.credits.toFixed(3)) +
                ' 学分'
              }
            >
              <small>{overview.complete ? '累计均分' : '已同步均分'}</small>
              <strong>{scoreText(overview.mean)}</strong>
            </div>
          )}
          {!evaluate && gpa.count > 0 && (
            <div title={'按学分加权 · ' + gpa.count + ' 门已公布绩点的课程'}>
              <small>加权绩点</small>
              <strong>{scoreText(gpa.mean)}</strong>
            </div>
          )}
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
          <div
            className="grade-actions"
            title={sheet.at ? syncTime(sheet.at) + ' 更新' : undefined}
          >
            {loading && <Spinner />}
            {!evaluate && overview.terms.length > 0 && (
              <button
                className="plain show-trend"
                aria-haspopup="dialog"
                aria-label="成绩趋势"
                onClick={() => setTrend(true)}
              >
                <ChartSpline />
                趋势
              </button>
            )}
            <GradeMode evaluate={evaluate} toggle={toggle} />
          </div>
        </div>
      )}
      {trend && (
        <GradeTrend overview={overview} focusTerm={rows[0]?.term} close={() => setTrend(false)} />
      )}
      {evaluate && (
        <div className="grade-tools">
          {!!bonus.length && (
            <button
              className="tiny"
              onClick={() => update(bonus.map((r) => ({ id: r.id, excluded: false, factor: 1.1 })))}
            >
              挑战课、图灵课 ×1.1
            </button>
          )}
          <div className="grow" />
          <Button
            label="重置当前评估"
            disabled={!adjusted.length}
            onClick={() => update(adjusted.map((r) => ({ id: r.id, ...base })))}
          >
            <RotateCcw />
          </Button>
        </div>
      )}
      {!rows.length ? (
        <div className="grade-blank">{scope === 'year' ? '该学年暂无成绩' : '该学期暂无成绩'}</div>
      ) : (
        <table
          className={
            evaluate ? 'assessment-table' : 'transcript-table' + (weighted ? ' weighted' : '')
          }
        >
          <thead>
            <tr>
              <th scope="col">课程</th>
              <th scope="col">学分</th>
              {!evaluate && (
                <>
                  <th scope="col">平时</th>
                  <th scope="col">期末</th>
                  <th scope="col">绩点</th>
                </>
              )}
              <th scope="col">总评</th>
              {!evaluate && <th scope="col" aria-label="详情" />}
              {evaluate && (
                <>
                  <th scope="col">成绩系数</th>
                  <th scope="col">调整后</th>
                </>
              )}
            </tr>
          </thead>
          {groupBy(rows, (r) => r.term).map(([term, records]) => (
            <tbody key={term}>
              {scope !== 'term' && (
                <tr className="grade-term">
                  <th scope="rowgroup" colSpan={evaluate ? 5 : 7}>
                    {termLabel(term).replace(' 学年 · ', ' ')}
                    <span>{records.length} 门</span>
                  </th>
                </tr>
              )}
              {records.map((r) => {
                const value = numericGrade(r)
                const rule = choices[r.id] || base
                const save = (v: Rule) => update([{ id: r.id, ...v }])
                const excluded = !value || rule.excluded
                return (
                  <tr
                    key={r.id}
                    className={evaluate ? (excluded ? 'omitted' : '') : 'grade-course'}
                    onClick={evaluate ? undefined : () => select(r.id)}
                  >
                    <th scope="row">
                      {evaluate ? (
                        <label>
                          <input
                            type="checkbox"
                            aria-label={'计入 ' + r.course}
                            checked={!excluded}
                            disabled={!value}
                            onChange={(e) => save({ ...rule, excluded: !e.target.checked })}
                          />
                          <span>
                            {r.course}
                            {r.category && special(r) && !r.course.includes(r.category) && (
                              <small className="accent">{r.category}</small>
                            )}
                          </span>
                        </label>
                      ) : (
                        <button
                          className="grade-name"
                          aria-haspopup="dialog"
                          aria-label={r.course + ' 成绩详情'}
                        >
                          {r.course}
                        </button>
                      )}
                    </th>
                    <td>{r.credits || '—'}</td>
                    {!evaluate && (
                      <>
                        <td>
                          <GradePart field="usual" row={r} />
                        </td>
                        <td>
                          <GradePart field="final" row={r} />
                        </td>
                        <td className={!r.points ? 'no-mark' : ''}>{r.points || '—'}</td>
                      </>
                    )}
                    <td className="grade-result">{r.score || <small>待公布</small>}</td>
                    {!evaluate && (
                      <td>
                        <ChevronRight size={14} />
                      </td>
                    )}
                    {evaluate && (
                      <>
                        <td>
                          {value ? (
                            <Factor row={r} rule={rule} save={save} />
                          ) : (
                            <small>
                              {!r.score ? '待公布' : Number(r.credits) > 0 ? '等级制' : '无学分'}
                            </small>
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
          ))}
        </table>
      )}
      {current && !evaluate && (
        <GradeDetail
          row={current}
          close={() => select(null)}
          save={(detail) => remember((prev) => ({ ...prev, [current.id]: detail }))}
        />
      )}
    </>
  )
}

export function Grades({ term, scope, refresh, onBusy, retry, evaluate, toggle }: Props) {
  const { s, run } = useCampus()
  const [answer, show] = useState<{ key: string; data: Sheet | null; error?: string }>()
  const [loading, wait] = useState(false)
  const lastRequest = useRef(refresh)
  const { enabled, expired, verification, last, busy } = s.academic
  const login = !s.demo && (!enabled || expired || verification)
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
  }, [key, enabled, expired, verification, last, run, refresh])
  return (
    <div className="grade-panel">
      {current?.data ? (
        <div className="main-scroll grade-view" key={key}>
          {current.error && (
            <div className="grade-warning" role="status">
              {loading ? <Spinner /> : <CloudOff size={16} />}
              {current.error}
              <button className="link" onClick={retry} disabled={loading || busy}>
                {verification ? '继续验证' : login ? '登录教务' : '重新同步'}
              </button>
              {current.data.partial && <GradeMode evaluate={evaluate} toggle={toggle} />}
            </div>
          )}
          <GradeTable
            sheet={current.data}
            scope={scope}
            evaluate={evaluate && !current.data.partial}
            toggle={toggle}
            loading={loading}
            key={current.data.at}
          />
        </div>
      ) : loading || !current || busy ? (
        <Empty icon={<Spinner />}>读取成绩</Empty>
      ) : (
        <Empty
          icon={<GraduationCap />}
          action={
            <div className="row">
              {(evaluate || scope !== 'all') && (evaluate || s.demo || enabled) && (
                <GradeMode evaluate={evaluate} toggle={toggle} />
              )}
              {!s.demo && (
                <button className="primary" onClick={retry}>
                  {verification ? '继续验证' : login ? '登录教务' : '重新同步'}
                </button>
              )}
            </div>
          }
        >
          {current.error ||
            (login ? '登录后同步成绩' : scope === 'term' ? '暂无本学期成绩' : '暂无成绩')}
        </Empty>
      )}
    </div>
  )
}
