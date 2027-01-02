// Only percentages and positive credit hours have a defined weighted mean.
// A multiplier changes the score, never the share of credits in the denominator.
export function numericGrade(row) {
  const read = (raw) => {
    const value = String(raw ?? '')
      .normalize('NFKC')
      .trim()
    return /^\d+(?:\.\d+)?$/.test(value) ? Number(value) : NaN
  }
  const credits = read(row.credits)
  const score = read(row.score)
  if (!Number.isFinite(credits) || credits <= 0 || !(score >= 0 && score <= 100)) return null
  return { credits, score }
}

export function factorValue(raw) {
  if (typeof raw !== 'string' && typeof raw !== 'number') return null
  const text = String(raw).trim().normalize('NFKC')
  if (!/^(?:\d{1,3}(?:\.\d{0,4})?|\.\d{1,4})$/.test(text)) return null
  const value = Number(text)
  return value > 0 ? value : null
}

export function weightedAverage(rows, choices = {}) {
  let credits = 0,
    total = 0,
    count = 0,
    unavailable = 0
  for (const row of rows) {
    const value = numericGrade(row)
    if (!value) {
      unavailable++
      continue
    }
    const rule = choices[row.id]
    if (rule?.excluded) continue
    credits += value.credits
    total += value.credits * value.score * (factorValue(rule?.factor) ?? 1)
    count++
  }
  return { mean: credits ? total / credits : null, credits, count, unavailable }
}
