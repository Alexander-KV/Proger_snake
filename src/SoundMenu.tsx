import RangeInput from './components/RangeInput'
import { useEffect, useRef, useState } from 'react'
import soundIcon from './assets/sound.png'

type SoundOptionsProps = {
  musicVolume: number
  effectsVolume: number
  changeMusic: (volume: number) => void
  changeEffects: (volume: number) => void
}

export default function SoundMenu({
  musicNeedsGesture,
  ...levels
}: SoundOptionsProps & { musicNeedsGesture: boolean }) {
  const [open, setOpen] = useState(false)
  const menu = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    function dismissOutside(event: PointerEvent) {
      if (event.target instanceof Node && !menu.current?.contains(event.target))
        setOpen(false)
    }
    function dismissOnEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      setOpen(false)
      if (menu.current?.contains(document.activeElement))
        trigger.current?.focus()
    }
    document.addEventListener('pointerdown', dismissOutside)
    document.addEventListener('keydown', dismissOnEscape)
    return () => {
      document.removeEventListener('pointerdown', dismissOutside)
      document.removeEventListener('keydown', dismissOnEscape)
    }
  }, [open])

  return (
    <div
      className="sound-menu"
      ref={menu}
      onPointerEnter={(event) => {
        if (event.pointerType === 'mouse') setOpen(true)
      }}
      onPointerLeave={(event) => {
        if (
          event.pointerType === 'mouse' &&
          !event.currentTarget.contains(document.activeElement)
        )
          setOpen(false)
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false)
      }}
    >
      <button
        ref={trigger}
        type="button"
        className="sound-trigger"
        aria-label={
          musicNeedsGesture
            ? 'Включить музыку и открыть настройки звука'
            : 'Настройки звука'
        }
        title={musicNeedsGesture ? 'Нажмите, чтобы включить музыку' : undefined}
        aria-expanded={open}
        aria-controls="sound-levels"
        onClick={({ nativeEvent }) => {
          if (
            nativeEvent instanceof PointerEvent &&
            nativeEvent.pointerType === 'mouse'
          )
            setOpen(true)
          else setOpen((current) => !current)
        }}
      >
        <img src={soundIcon} alt="" width="22" height="22" />
      </button>
      <div className="sound-dropdown" id="sound-levels" hidden={!open}>
        <SoundOptions {...levels} />
      </div>
    </div>
  )
}

export function SoundOptions({
  musicVolume,
  effectsVolume,
  changeMusic,
  changeEffects,
}: SoundOptionsProps) {
  return (
    <div className="sound-options" role="group" aria-label="Громкость">
      {[
        { label: 'Музыка', volume: musicVolume, change: changeMusic },
        { label: 'Эффекты', volume: effectsVolume, change: changeEffects },
      ].map(({ label, volume, change }) => (
        <label key={label}>
          {label}
          <span aria-hidden="true">{volume}%</span>
          <RangeInput
            min={0}
            max={100}
            value={volume}
            onChange={(event) => change(event.target.valueAsNumber)}
          />
        </label>
      ))}
    </div>
  )
}
