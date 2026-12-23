import type { ComponentPropsWithoutRef, CSSProperties } from 'react'

type RangeInputProps = Omit<
  ComponentPropsWithoutRef<'input'>,
  'type' | 'min' | 'max' | 'value' | 'defaultValue' | 'style' | 'className'
> & {
  min: number
  max: number
  value: number
}

export default function RangeInput({
  min,
  max,
  value,
  ...props
}: RangeInputProps) {
  const progress =
    max > min ? Math.min(1, Math.max(0, (value - min) / (max - min))) : 0
  return (
    <input
      {...props}
      className="range-input"
      type="range"
      min={min}
      max={max}
      value={value}
      style={{ '--range-progress': `${progress * 100}%` } as CSSProperties}
    />
  )
}
