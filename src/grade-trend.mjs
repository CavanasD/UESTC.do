import { numericGrade, weightedAverage, weightedPoints } from './grade-evaluation.mjs'

const cutoffs = [60, 70, 80, 90, 101]

// Short terms count toward the transcript but do not predict a regular term.
// Keep actual semester spacing when a term has no posted marks.
function forecast(terms, latest) {
  const sample = terms.filter((t) => !t.term.endsWith('-3') && t.mean != null).slice(-6)
  if (sample.length < 3) return null
  const ordinal = (term) => Number(term.slice(0, 4)) * 2 + Number(term.at(-1)) - 1
  // A term with only coursework or letter grades is still an observed term.
  // The next regular term after summer is the same as after spring.
  const next = ordinal(latest) + (latest.endsWith('-3') ? 0 : 1)
  const weight = sample.reduce((n, t) => n + t.credits, 0)
  const average = (value) => sample.reduce((n, t) => n + t.credits * value(t), 0) / weight
  const x = average((t) => ordinal(t.term))
  const y = average((t) => t.mean)
  const variance = average((t) => (ordinal(t.term) - x) ** 2)
  const slope = average((t) => (ordinal(t.term) - x) * (t.mean - y)) / variance
  return {
    term: Math.floor(next / 2) + '-' + ((next % 2) + 1),
    mean: Math.max(0, Math.min(100, y + (next - x) * slope)),
    samples: sample.length,
  }
}

export function gradeTrend(sheets, complete) {
  const bands = [0, 0, 0, 0, 0]
  let credits = 0,
    total = 0,
    gpaCredits = 0,
    gpaTotal = 0,
    count = 0
  const terms = []
  const semesters = [...sheets.keys()].sort()
  for (const term of semesters) {
    const rows = sheets.get(term)
    const marks = weightedAverage(rows)
    const points = weightedPoints(rows)
    if (!marks.count && !points.count) continue
    for (const row of rows) {
      const value = numericGrade(row)
      if (value) bands[cutoffs.findIndex((upper) => value.score < upper)]++
    }
    // Carry the unrounded contributions forward, never the mean of term means.
    count += marks.count
    credits += marks.credits
    total += (marks.mean ?? 0) * marks.credits
    gpaCredits += points.credits
    gpaTotal += (points.mean ?? 0) * points.credits
    terms.push({
      term,
      count: marks.count,
      credits: marks.credits,
      mean: marks.mean,
      points: points.mean,
      pointCount: points.count,
      pointCredits: points.credits,
      cumulative: credits ? total / credits : null,
      cumulativePoints: gpaCredits ? gpaTotal / gpaCredits : null,
    })
  }
  return {
    terms,
    complete,
    bands,
    count,
    credits,
    mean: credits ? total / credits : null,
    forecast: complete ? forecast(terms, semesters.at(-1)) : null,
  }
}
