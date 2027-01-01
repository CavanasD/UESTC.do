// Comparison only. Always display the platform's original course name.
// Preserve the level: Ⅰ and Ⅱ may share a quiz title and deadline.
export function courseNameKey(course) {
  if (!course) return ''
  return course
    .normalize('NFKC')
    .replace(/\s/g, '')
    .toLowerCase()
    .replace(/\(?20\d\d(?:年)?[春秋夏冬]?(?:季|学期)?\)?$/, '')
    .replace(/\((i{1,3}|iv|v|[一二三四五1-5])\)$/, '$1')
    .replace(/^(.{3,}?)学(?=(?:i{1,3}|iv|v|[一二三四五1-5])$)/u, '$1')
}
