// Pure reader for the literal schedule records used by the EAMS weekly grid.
// Never execute script fragments or return student or teacher identifiers.
export function activityRows(sources) {
  const grid = [['课程名称', '上课时间', '上课地点', '周次']]
  const groups = new Map()
  for (const source of sources) {
    for (const block of source.split(/\bnew\s+TaskActivity\s*\(/).slice(1, 400)) {
      const first = block.split('\n', 1)[0].slice(0, 2800)
      const args = Array.from(
        first.matchAll(/"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'/g),
        (m) => m[1] ?? m[2],
      )
      if (args.length < 7 || !/^[01]{8,80}$/.test(args[6])) continue
      const name = args[3].replace(/[（(][^()（）]*\d[^()（）]*[)）]\s*$/, '').trim()
      const place = args[5].trim()
      if (!name || name.length > 96 || place.length > 100) continue
      const weeks = Array.from(args[6].slice(1, 27), (bit, i) => (bit === '1' ? i + 1 : 0)).filter(
        Boolean,
      )
      if (!weeks.length) continue
      for (const slot of block.matchAll(
        /\bindex\s*=\s*([0-6])\s*\*\s*unitCount\s*\+\s*(\d{1,2})\s*;/g,
      )) {
        const weekday = '一二三四五六日'[Number(slot[1])],
          period = Number(slot[2]) + 1
        if (period > 11) continue
        const key = JSON.stringify([name, place, weekday, weeks])
        if (!groups.has(key)) groups.set(key, { name, place, weekday, weeks, slots: new Set() })
        groups.get(key).slots.add(period)
      }
    }
  }
  for (const { name, place, weekday, weeks, slots } of groups.values()) {
    for (const period of [...slots].sort((a, b) => a - b)) {
      if (slots.has(period - 1)) continue
      let end = period
      while (slots.has(end + 1)) end++
      grid.push([
        name,
        '星期' + weekday + ' 第' + period + (period === end ? '' : '-' + end) + '节',
        place,
        weeks.join(',') + '周',
      ])
    }
  }
  return grid
}
