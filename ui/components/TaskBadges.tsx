import { Flag, MapPin } from 'lucide-react'
import { importanceNames, importanceOf, isScheduledExam } from '../../src/attention.mjs'
import type { Task } from '../types'

export function Priority({ task }: { task: Partial<Task> }) {
  const level = importanceOf(task)
  if (!level) return null
  return (
    <span
      className={'chip priority level-' + level}
      title={isScheduledExam(task) ? '考试自动设为最高优先级' : '优先级'}
    >
      <Flag size={11} fill="currentColor" />
      {importanceNames[level]}
    </span>
  )
}

export function Venue({ place }: { place: string }) {
  return (
    <span className="chip venue" title={place}>
      <MapPin size={12} />
      <span>{place}</span>
    </span>
  )
}

export function Seat({ seat }: { seat: string }) {
  return <span className="chip seat">座位 {seat.replace(/^(?:座位号?|座号)\s*[:：]?\s*/, '')}</span>
}
