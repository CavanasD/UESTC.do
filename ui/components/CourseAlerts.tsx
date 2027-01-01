import { Bell } from 'lucide-react'
import { alertMinutes } from '../../src/terms.mjs'
import { useCampus } from '../model'
import { Select } from './controls'

const options: [string, string][] = alertMinutes.map((m: number) => [
  String(m),
  m < 0 ? '关闭' : m === 0 ? '上课时' : '提前 ' + m + ' 分钟',
])

export function CourseAlerts({ term }: { term: string }) {
  const { s, run } = useCampus()
  const entry = s.timetable.courses[term]
  if (s.demo || !entry) return null
  return (
    <div className="term-alert">
      <Bell size={15} />
      学期提醒
      <Select
        label="学期课程提醒"
        disabled={entry.estimated}
        value={String(entry.estimated ? -1 : (entry.lead ?? -1))}
        options={options}
        onChange={(value) =>
          run(
            'useTerm',
            { key: term, lead: Number(value) },
            value === '-1' ? '已关闭该学期课程提醒' : '已更新该学期课程提醒',
          )
        }
      />
    </div>
  )
}
