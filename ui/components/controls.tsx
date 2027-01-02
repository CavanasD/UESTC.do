import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ReactNode,
  type CSSProperties,
} from 'react'
import { createPortal } from 'react-dom'
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  LoaderCircle,
  X,
  Plus,
  Search,
  RefreshCw,
} from 'lucide-react'
import { useCampus, shortcut } from '../model'

export function Button({
  label,
  children,
  className = '',
  ...attrs
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      type="button"
      className={'icon ' + className}
      title={label}
      aria-label={label}
      {...attrs}
    >
      {children}
    </button>
  )
}
export function Spinner() {
  return <LoaderCircle className="spin" size={16} />
}
export function Switch({
  value,
  onChange,
  label,
  disabled,
}: {
  value: boolean
  onChange: (v: boolean) => void
  label: string
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      className="switch"
      role="switch"
      aria-label={label}
      aria-checked={value}
      onClick={() => onChange(!value)}
    >
      <i />
    </button>
  )
}
export function Tabs({
  items,
  value,
  onChange,
  label = '',
  className = '',
}: {
  items: string[]
  value: string
  onChange: (value: any) => void
  label?: string
  className?: string
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ width: 0, left: 0 })
  useLayoutEffect(() => {
    const el = ref.current
    const measure = () => {
      const button = el.querySelector<HTMLElement>('[aria-pressed=true]')
      if (button) setPos({ width: button.offsetWidth, left: button.offsetLeft })
    }
    measure()
    const size = new ResizeObserver(measure)
    size.observe(el)
    return () => size.disconnect()
  }, [value, items.join('')])
  return (
    <div ref={ref} className={'tabs ' + className} role="group" aria-label={label}>
      <i style={{ width: pos.width, transform: 'translateX(' + pos.left + 'px)' }} />
      {items.map((n) => (
        <button key={n} type="button" aria-pressed={value === n} onClick={() => onChange(n)}>
          {n}
        </button>
      ))}
    </div>
  )
}
export function Select({
  label,
  value,
  options,
  onChange,
  className = '',
  children,
  disabled,
}: {
  label: string
  value: string
  options?: (string | [string, string])[]
  onChange: (v: string) => void
  className?: string
  children?: ReactNode
  disabled?: boolean
}) {
  return (
    <label className={'select ' + className}>
      <select
        title={label}
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
      >
        {children ||
          options?.map((o) =>
            typeof o === 'string' ? (
              <option key={o}>{o}</option>
            ) : (
              <option key={o[0]} value={o[0]}>
                {o[1]}
              </option>
            ),
          )}
      </select>
      <ChevronDown size={14} />
    </label>
  )
}
export function Arrows({ move, label = '天' }: { move: (n: number) => void; label?: string }) {
  return (
    <div className="arrows">
      <Button label={'上一' + label} onClick={() => move(-1)}>
        <ChevronLeft />
      </Button>
      <Button label={'下一' + label} onClick={() => move(1)}>
        <ChevronRight />
      </Button>
    </div>
  )
}
export function Header({
  title,
  meta,
  children,
  controls = true,
  create = true,
  syncAction,
  filter,
}: {
  title: ReactNode
  meta?: ReactNode
  children?: ReactNode
  controls?: boolean
  create?: boolean
  syncAction?: ReactNode
  filter?: { label: string; query: string; change: (text: string) => void }
}) {
  const { s, edit, search, run, view, day, notify, promptLogin } = useCampus()
  const [busy, wait] = useState(false)
  const mod = shortcut(s.platform === 'darwin')
  const refresh = async () => {
    wait(true)
    try {
      const result = await run('refresh')
      if (result?.logins?.length)
        result.logins.forEach((site: string) =>
          promptLogin(site, false, site === '成电教务' && result.verification),
        )
      else notify('已检查更新')
    } catch {
    } finally {
      wait(false)
    }
  }
  return (
    <header className={view === '日历' ? 'bar calendar-bar' : 'bar'}>
      <h1>{title}</h1>
      {meta && <div className="bar-meta">{meta}</div>}
      {s.demo && <span className="demo-flag">体验</span>}
      <div className="grow" />
      {children}
      {controls && (
        <div className="bar-actions">
          {filter ? (
            <label className="search-box">
              <Search />
              <input
                id="page-filter"
                aria-label={filter.label}
                placeholder={filter.label}
                value={filter.query}
                onChange={(e) => filter.change(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    if (filter.query) filter.change('')
                    else e.currentTarget.blur()
                  }
                }}
              />
              {filter.query && (
                <Button label="清空搜索" onClick={() => filter.change('')}>
                  <X />
                </Button>
              )}
            </label>
          ) : (
            <Button label={'搜索  ' + mod + 'K'} onClick={search}>
              <Search />
            </Button>
          )}
          {!s.demo &&
            (syncAction ?? (
              <Button
                label="同步"
                className="refresh-btn"
                disabled={busy || s.academic.busy}
                onClick={refresh}
              >
                <RefreshCw className={busy || s.academic.busy ? 'spin' : ''} />
              </Button>
            ))}
          {create && (
            <button
              type="button"
              className="primary create"
              aria-label="新建待办"
              title={'新建待办  ' + mod + 'N'}
              onClick={() => edit(view === '日历' ? { due: day } : undefined)}
            >
              <Plus />
              <span>新建</span>
            </button>
          )}
        </div>
      )}
    </header>
  )
}
export function Empty({
  icon,
  children,
  action,
  compact = false,
}: {
  icon?: ReactNode
  children: ReactNode
  action?: ReactNode
  compact?: boolean
}) {
  return (
    <div className={'empty' + (compact ? ' compact' : '')}>
      {icon}
      <span>{children}</span>
      {action}
    </div>
  )
}
export function Modal({
  label,
  onClose,
  children,
  className = '',
  dismiss = true,
}: {
  label: string
  onClose: () => void
  children: ReactNode
  className?: string
  dismiss?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const close = useRef(onClose)
  close.current = onClose
  useLayoutEffect(() => {
    const el = ref.current
    el.showModal()
    const focus = el.querySelector<HTMLElement>('[data-focus]')
    if (focus) focus.focus()
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      el.close()
      document.body.style.overflow = previous
    }
  }, [])
  return createPortal(
    <dialog
      ref={ref}
      aria-label={label}
      className={'modal ' + className}
      onCancel={(e) => {
        e.preventDefault()
        if (dismiss) close.current()
      }}
      onPointerDown={(e) => {
        if (dismiss && e.target === ref.current) {
          const b = ref.current.getBoundingClientRect()
          if (
            e.clientX < b.left ||
            e.clientX > b.right ||
            e.clientY < b.top ||
            e.clientY > b.bottom
          )
            close.current()
        }
      }}
    >
      {children}
    </dialog>,
    document.body,
  )
}
export function Close({ action }: { action: () => void }) {
  return (
    <Button label="关闭" onClick={action}>
      <X />
    </Button>
  )
}
export function MenuItem({
  onClick,
  children,
  selected = false,
  icon,
}: {
  onClick: () => void
  children: ReactNode
  icon?: ReactNode
  selected?: boolean
}) {
  return (
    <button className="menu-item" type="button" onClick={onClick}>
      {icon}
      <span className="grow">{children}</span>
      {selected && <Check size={15} className="accent" />}
    </button>
  )
}
export function Popup({
  anchor,
  onClose,
  children,
  align = 'left',
  width = 220,
}: {
  anchor: HTMLElement
  onClose: () => void
  children: ReactNode
  align?: 'left' | 'right' | 'rail'
  width?: number
}) {
  const ref = useRef<HTMLDivElement>(null)
  const rect = anchor.getBoundingClientRect()
  const left =
    align === 'rail' ? rect.right + 14 : align === 'right' ? rect.right - width : rect.left
  const top = align === 'rail' ? rect.top : rect.bottom + 6
  const pos: CSSProperties = {
    left: Math.max(10, Math.min(left, window.innerWidth - width - 10)),
    width,
    top,
  }
  useLayoutEffect(() => {
    const el = ref.current
    if (el.getBoundingClientRect().bottom > window.innerHeight - 8)
      el.style.top = Math.max(8, rect.top - el.offsetHeight - 6) + 'px'
  }, [])
  useEffect(() => {
    const leave = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node) && !anchor.contains(e.target as Node)) onClose()
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
        anchor.focus()
      }
    }
    document.addEventListener('pointerdown', leave, true)
    document.addEventListener('keydown', key, true)
    window.addEventListener('resize', onClose)
    return () => {
      document.removeEventListener('pointerdown', leave, true)
      document.removeEventListener('keydown', key, true)
      window.removeEventListener('resize', onClose)
    }
  }, [anchor, onClose])
  return createPortal(
    <div className="popup" style={pos} ref={ref}>
      {children}
    </div>,
    anchor.closest('dialog') || document.body,
  )
}
