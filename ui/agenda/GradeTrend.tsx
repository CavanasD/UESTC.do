import { useState } from 'react'
import type { gradeTrend } from '../../src/grade-trend.mjs'
import { termLabel } from '../../src/terms.mjs'
import { Close, Modal, Tabs } from '../components/controls'
import '../styles/grade-trend.css'

export type Overview = ReturnType<typeof gradeTrend>
type Point = { term: string; value: number; overall: number; count: number; credits: number }
const display = (n: number) => n.toFixed(2)
function shortTerm(term: string) {
  const n = Number(term.at(-1))
  return String(Number(term.slice(0, 4)) + Number(n !== 1)).slice(-2) + ['', ' 秋', ' 春', ' 夏'][n]
}

function ticks(values: number[], gpa: boolean) {
  const min = Math.min(...values)
  const max = Math.max(...values)
  const step =
    (gpa ? [0.25, 0.5, 1, 2] : [2.5, 5, 10, 20, 25]).find((n) => max - min <= 4 * n) ?? 25
  const ceiling = gpa ? Math.max(4, Math.ceil(max)) : 100
  const low = Math.max(
    0,
    Math.min(ceiling - 4 * step, Math.round((min + max) / 2 / step) * step - 2 * step),
  )
  const start = Math.min(low, Math.floor(min / step) * step)
  const end = Math.max(start + 4 * step, Math.ceil(max / step) * step)
  return Array.from({ length: Math.round((end - start) / step) + 1 }, (_, i) => start + step * i)
}

function Plot({
  points,
  gpa,
  forecast,
  focusTerm,
}: {
  points: Point[]
  gpa: boolean
  forecast: Overview['forecast']
  focusTerm?: string
}) {
  const [selected, select] = useState(focusTerm)
  const index = points.findIndex((p) => p.term === selected)
  const active = index < 0 ? points.length - 1 : index
  const item = points[active]
  const values = points.flatMap((p) => [p.value, p.overall])
  if (forecast) values.push(forecast.mean)
  const marks = ticks(values, gpa)
  const intervals = points.length - 1 + Number(!!forecast)
  const x = (i: number) => (intervals ? 57 + (i * 506) / intervals : 310)
  const y = (n: number) => 146 - ((n - marks[0]) / (marks.at(-1) - marks[0])) * 126
  const line = (field: 'value' | 'overall') =>
    points.map((point, i) => x(i) + ',' + y(point[field])).join(' ')
  const gap = Math.ceil((intervals + 1) / 9)
  return (
    <>
      <div className="trend-readout" aria-live="polite">
        <span>{termLabel(item.term).replace(' 学年 · ', ' ')}</span>
        <small>
          {item.count} 门 · {Number(item.credits.toFixed(3))} 学分
        </small>
        <span className="grow" />
        <span className="trend-key">
          学期 <b>{display(item.value)}</b>
        </span>
        <span className="trend-key overall">
          累计 <b>{display(item.overall)}</b>
        </span>
      </div>
      <div className="trend-plot" role="group" aria-label="选择学期">
        <svg viewBox="0 0 600 178" aria-hidden="true">
          {marks.map((n) => (
            <g key={n}>
              <text x="30" y={y(n) + 4} textAnchor="end">
                {n}
              </text>
              <line className="trend-grid" x1="40" x2="590" y1={y(n)} y2={y(n)} />
            </g>
          ))}
          <line className="trend-guide" x1={x(active)} x2={x(active)} y1="14" y2="147" />
          {points.length > 1 && (
            <>
              <polyline className="trend-path overall" points={line('overall')} />
              <polyline className="trend-path" points={line('value')} />
            </>
          )}
          {forecast && (
            <g className="trend-projection">
              <line
                x1={x(intervals - 1)}
                y1={y(points.at(-1).value)}
                x2={x(intervals)}
                y2={y(forecast.mean)}
              />
              <circle cx={x(intervals)} cy={y(forecast.mean)} r="4.5" />
              <text x={x(intervals)} y="168" textAnchor="middle">
                预测
              </text>
            </g>
          )}
          {points.map((p, i) => (
            <g key={p.term} className={i === active ? 'chosen' : ''}>
              {i === active && <circle className="halo" cx={x(i)} cy={y(p.value)} r="10" />}
              {i > 0 && (
                <circle className="trend-dot overall" cx={x(i)} cy={y(p.overall)} r="3.1" />
              )}
              <circle className="trend-dot" cx={x(i)} cy={y(p.value)} r={i === active ? 5 : 4} />
              {(points.length <= 8 ||
                i === active ||
                (i % gap === 0 && Math.abs(i - active) >= gap)) && (
                <text x={x(i)} y="168" textAnchor="middle">
                  {shortTerm(p.term)}
                </text>
              )}
            </g>
          ))}
        </svg>
        {points.map((p, i) => (
          <button
            key={p.term}
            aria-label={
              termLabel(p.term) +
              '，' +
              (gpa ? '绩点' : '均分') +
              display(p.value) +
              '，累计' +
              display(p.overall)
            }
            aria-pressed={i === active}
            tabIndex={i === active ? 0 : -1}
            style={{ left: x(i) / 6 + '%', width: Math.min(14, 506 / (intervals || 1) / 6) + '%' }}
            onPointerEnter={() => select(p.term)}
            onClick={() => select(p.term)}
            onFocus={() => select(p.term)}
            onKeyDown={(e) => {
              const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
              if (!step || !points[i + step]) return
              e.preventDefault()
              e.currentTarget.parentElement.querySelectorAll('button')[i + step].focus()
            }}
          />
        ))}
      </div>
    </>
  )
}

export function GradeTrend({
  overview,
  focusTerm,
  close,
}: {
  overview: Overview
  focusTerm?: string
  close: () => void
}) {
  const hasScores = overview.count > 0
  const hasPoints = overview.terms.some((t) => t.pointCount)
  const [metric, switchMetric] = useState(hasScores ? '均分' : '绩点')
  const gpa = metric === '绩点'
  const points = overview.terms
    .map((t) => ({
      term: t.term,
      value: gpa ? t.points : t.mean,
      overall: gpa ? t.cumulativePoints : t.cumulative,
      credits: gpa ? t.pointCredits : t.credits,
      count: gpa ? t.pointCount : t.count,
    }))
    .filter((p) => p.value != null)
  const { forecast, bands } = overview
  return (
    <Modal label="成绩趋势" className="grade-trend" onClose={close}>
      <header>
        <h2>成绩趋势</h2>
        <span className="grow" />
        {hasScores && hasPoints && (
          <Tabs items={['均分', '绩点']} label="趋势指标" value={metric} onChange={switchMetric} />
        )}
        <Close action={close} />
      </header>
      <div className="main-scroll">
        <Plot
          key={metric}
          points={points}
          gpa={gpa}
          forecast={gpa ? null : forecast}
          focusTerm={focusTerm}
        />
        {hasScores && (
          <div className="trend-bottom">
            <section>
              <h3>
                总评分布 <small>{overview.count} 门</small>
              </h3>
              <div className="grade-bands">
                {['< 60', '60–69', '70–79', '80–89', '90–100'].map((label, i) => (
                  <div key={label}>
                    <b>{bands[i]}</b>
                    <i style={{ height: (46 * bands[i]) / Math.max(...bands) + 'px' }} />
                    <span>{label}</span>
                  </div>
                ))}
              </div>
            </section>
            <section className="trend-forecast">
              <h3>下学期均分预测 {forecast && <small>{shortTerm(forecast.term)}</small>}</h3>
              {forecast && <b>{forecast.mean.toFixed(1)}</b>}
              <p
                title={
                  forecast ? '使用已公布的百分制总评，按各学期计入的学分做线性拟合' : undefined
                }
              >
                {forecast
                  ? '近 ' + forecast.samples + ' 个常规学期 · 学分加权拟合'
                  : overview.complete
                    ? '至少需要 3 个常规学期的百分制总评。'
                    : '同步历年成绩后可预测。'}
              </p>
            </section>
          </div>
        )}
      </div>
    </Modal>
  )
}
