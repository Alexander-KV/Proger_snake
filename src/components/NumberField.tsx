import { useId, type ReactNode } from 'react'
import './numberField.css'

export default function NumberField({
  label,
  icon,
  min,
  max,
  value,
  required,
  onValueChange,
}: {
  label: string
  icon?: ReactNode
  min: number
  max: number
  value: number | ''
  required?: boolean
  onValueChange: (value: number | '') => void
}) {
  const id = useId()

  function changeBy(direction: -1 | 1) {
    const next =
      value === ''
        ? min
        : direction === 1
          ? Math.floor(value) + 1
          : Math.ceil(value) - 1
    onValueChange(Math.min(max, Math.max(min, next)))
  }

  return (
    <div className="number-field">
      <label htmlFor={id} className="number-field-label">
        {label}
        {icon}
      </label>
      <div className="number-field-control">
        <input
          id={id}
          type="number"
          min={min}
          max={max}
          step={1}
          required={required}
          value={value}
          onChange={(event) => {
            const number = event.currentTarget.valueAsNumber
            onValueChange(Number.isNaN(number) ? '' : number)
          }}
        />
        <div className="number-field-buttons">
          <button
            type="button"
            aria-label={`Увеличить значение: ${label}`}
            disabled={value !== '' && value >= max}
            onClick={() => changeBy(1)}
          >
            <span aria-hidden="true" className="number-field-chevron is-up" />
          </button>
          <button
            type="button"
            aria-label={`Уменьшить значение: ${label}`}
            disabled={value !== '' && value <= min}
            onClick={() => changeBy(-1)}
          >
            <span aria-hidden="true" className="number-field-chevron" />
          </button>
        </div>
      </div>
    </div>
  )
}
