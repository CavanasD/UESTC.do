import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, CircleAlert, Undo2, X } from 'lucide-react'
import type { AppTools } from '../types'
import { Button } from './controls'
import '../styles/messages.css'

type Message = {
  id: number
  text: string
  kind: 'success' | 'error' | 'undo'
  leaving?: boolean
}

// Only the most recent edit has an undo log. A passive message should not
// take its place, but another edit must retire it immediately.
export function useMessages() {
  const [items, set] = useState<Message[]>([])
  const serial = useRef(0)
  const notify: AppTools['notify'] = useCallback((text, kind = 'success') => {
    if (!text?.trim()) return
    const item: Message = { id: ++serial.current, text, kind }
    set((all) => {
      const rest = all.filter((m) => m.kind !== kind || (kind !== 'undo' && m.text !== text))
      const list = [item, ...rest]
      if (list.length > 3) {
        const last = list.findLastIndex((m) => m.leaving || m.kind !== 'undo')
        list.splice(last, 1)
      }
      return list
    })
  }, [])
  const clear = useCallback(() => set([]), [])
  const dismiss = useCallback((id: number | 'undo' | 'error') => {
    set((all) => all.map((m) => (m.id === id || m.kind === id ? { ...m, leaving: true } : m)))
  }, [])
  const remove = useCallback((id: number) => set((all) => all.filter((m) => m.id !== id)), [])
  const canUndo = items.some((m) => m.kind === 'undo' && !m.leaving)
  return { items, notify, clear, dismiss, remove, canUndo }
}

type Messages = ReturnType<typeof useMessages>
function MessageCard({
  item,
  dismiss,
  remove,
  undo,
}: Pick<Messages, 'dismiss' | 'remove'> & {
  item: Message
  undo: () => void
}) {
  const { id, kind, leaving, text } = item
  const [hover, point] = useState(false)
  const [focused, focus] = useState(false)
  const error = kind === 'error'
  const until = useRef(Date.now() + (kind === 'undo' ? 6500 : error ? 5000 : 3000))
  const hardStop = useRef(Date.now() + 25000)
  useEffect(() => {
    if (leaving) {
      const timeout = setTimeout(() => remove(id), 210)
      return () => clearTimeout(timeout)
    }
    const paused = hover || focused
    const delay = Math.min(
      hardStop.current - Date.now(),
      paused ? Infinity : Math.max(until.current - Date.now(), 900),
    )
    const timeout = setTimeout(() => dismiss(id), delay)
    return () => clearTimeout(timeout)
  }, [id, leaving, hover, focused, dismiss, remove])
  return (
    <div
      className="toast-slot"
      data-leaving={leaving || undefined}
      inert={leaving}
      onTransitionEnd={(e) => {
        if (leaving && e.target === e.currentTarget && e.propertyName === 'opacity') remove(id)
      }}
    >
      <div
        className="toast"
        data-kind={kind}
        role={error ? 'alert' : 'status'}
        onPointerEnter={() => point(true)}
        onPointerLeave={() => point(false)}
        onFocus={() => focus(true)}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) focus(false)
        }}
      >
        <span className="toast-mark" aria-hidden="true">
          {error ? <CircleAlert /> : <Check />}
        </span>
        <span className="toast-text">{text}</span>
        {kind === 'undo' && (
          <button className="toast-undo" type="button" onClick={undo}>
            <Undo2 />
            撤销
          </button>
        )}
        <Button label="关闭提示" onClick={() => dismiss(id)}>
          <X />
        </Button>
      </div>
    </div>
  )
}

// A manual popover renders at window coordinates even when its owner is a
// modal dialog. Move the host with the active modal so its controls stay live.
export function MessageStack({
  messages,
  undo,
  overlay,
}: {
  messages: Messages
  undo: () => void
  overlay: unknown
}) {
  const [root] = useState(() => {
    const el = document.createElement('div')
    el.className = 'toast-stack'
    el.popover = 'manual'
    return el
  })
  const visible = messages.items.length > 0
  const previous = useRef(overlay)
  useLayoutEffect(() => {
    if (previous.current && previous.current !== overlay) messages.dismiss('error')
    previous.current = overlay
  }, [overlay, messages.dismiss])
  useLayoutEffect(() => {
    if (!visible) return
    const parent = document.querySelector('dialog[open]') || document.body
    parent.appendChild(root)
    root.showPopover()
    return () => root.remove()
  }, [visible, overlay, root])
  return createPortal(
    messages.items.map((item) => (
      <MessageCard
        key={item.id}
        item={item}
        dismiss={messages.dismiss}
        remove={messages.remove}
        undo={undo}
      />
    )),
    root,
  )
}
