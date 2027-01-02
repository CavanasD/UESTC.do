import { BellRing, ChevronRight, X } from 'lucide-react'
import { useCampus } from '../model'
import { Button } from './controls'
import { deadlineLabel } from '../../src/attention.mjs'

export function DeadlineIsland({ open }: { open: (ids: string[]) => void }) {
  const { s, byId, run } = useCampus()
  const alerts = s.deadlines?.filter((d) => byId.get(d.id)?.state === 'open') || []
  const first = alerts[0]
  if (!first) return null
  const task = byId.get(first.id)
  const dismiss = () =>
    void run(
      'acknowledge',
      alerts.map((d) => d.key),
    )
  return (
    <div className="deadline-island" role="alert" key={first.key}>
      <button
        className="deadline-main"
        onClick={() => {
          open(alerts.map((d) => d.id))
          dismiss()
        }}
      >
        <span>
          <BellRing size={18} />
        </span>
        <div>
          <strong>
            {first.stage > 30 ? '限时作业' : '作业'} · {deadlineLabel(first)}
          </strong>
          <p>
            {task.title}
            {alerts.length > 1 && ' 等 ' + alerts.length + ' 项'}
          </p>
        </div>
        <ChevronRight size={15} />
      </button>
      <Button label="知道了" onClick={dismiss}>
        <X />
      </Button>
    </div>
  )
}
