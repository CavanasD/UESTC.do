import { useEffect, useRef, useState } from 'react'
import { Check, ChevronDown } from 'lucide-react'
import { Button } from '../components/controls'

export function ModelPicker({
  value,
  models,
  change,
  disabled,
}: {
  value: string
  models: string[]
  change: (model: string, committed: boolean) => void
  disabled: boolean
}) {
  const field = useRef<HTMLInputElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const [expanded, show] = useState(false)
  const [filter, query] = useState('')
  const [index, select] = useState(0)
  const options = models.filter((m) => m.toLowerCase().includes(filter.toLowerCase())).slice(0, 100)
  const visible = expanded && options.length > 0
  const open = () => {
    query('')
    select(Math.max(0, models.slice(0, 100).indexOf(value)))
    show(true)
  }
  const choose = (item: string) => {
    if (!item) return
    show(false)
    change(item, true)
  }
  useEffect(() => {
    if (visible) menu.current?.children[index]?.scrollIntoView({ block: 'nearest' })
  }, [visible, index])
  return (
    <div className="model-picker">
      <input
        ref={field}
        id="model-id"
        aria-label="模型 ID"
        role="combobox"
        aria-expanded={visible}
        aria-controls="model-options"
        aria-autocomplete="list"
        aria-activedescendant={visible ? 'model-option-' + index : undefined}
        placeholder="选择或输入模型 ID"
        value={value}
        disabled={disabled}
        autoComplete="off"
        onFocus={open}
        onBlur={() => show(false)}
        onChange={(e) => {
          query(e.target.value)
          change(e.target.value, false)
          select(0)
          show(true)
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return
          if (e.key === 'Escape' && visible) {
            e.preventDefault()
            e.stopPropagation()
            show(false)
          } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            if (!visible) open()
            else
              select((index + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length)
          } else if (e.key === 'Enter') {
            e.preventDefault()
            choose(visible ? options[index] : value)
          }
        }}
      />
      {!!models.length && (
        <Button
          label="可用模型"
          aria-expanded={visible}
          disabled={disabled}
          onPointerDown={(e) => e.preventDefault()}
          onClick={() => {
            field.current?.focus()
            if (visible) show(false)
            else open()
          }}
        >
          <ChevronDown />
        </Button>
      )}
      {visible && (
        <div role="listbox" aria-label="可用模型" ref={menu} id="model-options">
          {options.map((item, i) => (
            <button
              type="button"
              role="option"
              id={'model-option-' + i}
              key={item}
              aria-selected={value === item}
              className={index === i ? 'focused' : ''}
              tabIndex={-1}
              title={item}
              onPointerDown={(e) => e.preventDefault()}
              onPointerMove={() => select(i)}
              onClick={() => choose(item)}
            >
              <span>{item}</span>
              {item === value && <Check size={14} />}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
