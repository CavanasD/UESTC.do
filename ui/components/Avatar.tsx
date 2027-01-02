import { useEffect, useState, useSyncExternalStore } from 'react'
import type { Profile } from '../types'
import '../styles/avatar.css'

type Art = { picture: string; pendant: string }
const motion = matchMedia('(prefers-reduced-motion: reduce)')
const subscribe = (refresh: () => void) => {
  motion.addEventListener('change', refresh)
  return () => motion.removeEventListener('change', refresh)
}
const reduced = () => motion.matches
const cache = new Map<string, { key: string; art: Promise<Art> }>()

function read(user: Profile, key: string, still: boolean) {
  const last = cache.get(user.id)
  if (last?.key === key) return last.art
  const art = window.campus.invoke('avatar', { id: user.id, still })
  cache.set(user.id, { key, art })
  return art
}

export function Avatar({
  user,
  frame = user.frame,
  preview = false,
}: {
  user: Profile
  frame?: Profile['frame']
  preview?: boolean
}) {
  const [data, set] = useState<{ key: string; art: Art }>()
  const still = useSyncExternalStore(subscribe, reduced)
  const key = user.id + '/' + user.avatarAt + '/' + still
  useEffect(() => {
    if (!user.avatarAt) {
      cache.delete(user.id)
      return
    }
    let active = true
    read(user, key, still)
      .then((art) => {
        if (active) set({ key, art })
      })
      .catch(() => cache.delete(user.id))
    return () => {
      active = false
    }
  }, [key])
  const art = data?.key === key ? data.art : undefined
  return (
    <span className="avatar" data-frame={frame}>
      {art?.picture ? (
        <img className="portrait-photo" src={art.picture} alt="" draggable={false} />
      ) : user.custom || user.qq ? (
        <span className="letter">{Array.from(user.name)[0]}</span>
      ) : (
        <img src="logo.svg" alt="UESTC.do" />
      )}
      {frame === 'auto' && art?.pendant && (
        <img className="portrait-pendant" src={art.pendant} alt="" draggable={false} />
      )}
      {frame === 'ginkgo' && (
        <svg className="ginkgo-charm" viewBox="0 0 24 24" aria-hidden="true">
          <path
            fill="#ffd262"
            d="M12 18C9 16 6 16 2 15c-1.8-1-.6-4 .5-5 0-2 2-4 4-4 1-2 3-2.5 4.5-2l2 9 1.3-9c2-.8 4 1.3 4.3 2.9 2 0 4.3 2 4 4.1 1.5 2 0 4-1.8 4.2-3.5.5-6.4 1-8.8 2.8Z"
          />
          <path
            fill="none"
            stroke="#de921f"
            strokeWidth="1.4"
            strokeLinecap="round"
            d="M9 22q6-4 2-8L6 9m6 8 7-6"
          />
        </svg>
      )}
      {frame === 'orbit' && (
        <svg className="orbit-charm" viewBox="0 0 20 20" aria-hidden="true">
          <path
            fill="currentColor"
            d="M10 0C11 8 12 9 20 10 12 11 11 12 10 20 9 12 8 11 0 10 8 9 9 8 10 0Z"
          />
        </svg>
      )}
      {user.paired && !preview && <i />}
    </span>
  )
}
