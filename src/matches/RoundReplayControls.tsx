import RangeInput from '../components/RangeInput'
import type { Arena } from '../training/api'
import type useMatchPlayback from './useMatchPlayback'

const iconPaths = {
  play: 'm9 6 10 6-10 6z',
  pause: 'M9 5v14m6-14v14',
  settings:
    'M10 3h4l.7 2.5 2 .9L19 5l2 3.5-1.8 1.8v3.4l1.8 1.8-2 3.5-2.3-1.4-2 .9L14 21h-4l-.7-2.5-2-.9L5 19l-2-3.5 1.8-1.8v-3.4L3 8.5 5 5l2.3 1.4 2-.9L10 3Z',
  restart: 'M4 10a8 8 0 1 1 1 7M4 4v6h6',
  previous: 'm15 5-7 7 7 7',
  next: 'm9 5 7 7-7 7',
  live: 'M6 4v16m4-8h10m-4-4 4 4-4 4',
}

type ReplayIconName = keyof typeof iconPaths | 'stop'

function ReplayIcon({ name }: { name: ReplayIconName }) {
  const size = name === 'stop' || name === 'settings' ? 20 : 16
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {name === 'stop' ? (
        <>
          <circle cx="12" cy="12" r="9" />
          <rect
            x="8"
            y="8"
            width="8"
            height="8"
            rx="1"
            fill="currentColor"
            stroke="none"
          />
        </>
      ) : (
        <>
          <path d={iconPaths[name]} />
          {name === 'settings' && <circle cx="12" cy="12" r="3" />}
        </>
      )}
    </svg>
  )
}

export default function RoundReplayControls({
  firstTick,
  finalArena,
  playback,
}: {
  firstTick: number
  finalArena: Arena
  playback: ReturnType<typeof useMatchPlayback>
}) {
  const position = playback.position ?? finalArena.tick
  const live = !finalArena.finished
  const playing =
    (live && !playback.paused) ||
    playback.playing ||
    playback.starting ||
    playback.catchingUp
  const toggleLabel = playing
    ? 'Пауза'
    : live
      ? 'Продолжить просмотр'
      : 'Воспроизвести повтор раунда'
  const stepping = playback.stepping || playback.catchingUp

  function toggle() {
    if (playing) playback.pause()
    else if (live && position === finalArena.tick) playback.resume()
    else if (!playback.paused || (!live && position === finalArena.tick))
      playback.restart()
    else playback.play()
  }

  return (
    <RoundPlaybackControls
      label={live ? 'Управление просмотром матча' : 'Управление повтором'}
      firstTick={firstTick}
      lastTick={finalArena.tick}
      position={position}
      playing={playing}
      toggleLabel={toggleLabel}
      toggleDisabled={playback.stepping && !playback.starting}
      seekDisabled={playback.catchingUp}
      canGoBack={!stepping && position > firstTick}
      canGoForward={!stepping && position < finalArena.tick}
      speed={playback.speed}
      onSpeed={playback.setSpeed}
      onToggle={toggle}
      onRestart={playback.restart}
      onSeek={playback.seek}
      onBack={() => playback.seek(position - 1)}
      onForward={() => playback.seek(position + 1)}
      onLive={live ? playback.resume : undefined}
      liveDisabled={!playback.paused || stepping}
      catchingUp={playback.catchingUp}
      error={playback.error}
    />
  )
}

export function RoundPlaybackControls({
  label,
  firstTick,
  lastTick,
  position,
  playing,
  toggleLabel,
  toggleDisabled,
  toggleDescriptionId,
  seekDisabled,
  canGoBack,
  canGoForward,
  speed,
  onSpeed,
  onToggle,
  onRestart,
  restartLabel = 'Запустить повтор с начала',
  restartDisabled,
  onSeek,
  onBack,
  onForward,
  stop,
  onLive,
  liveDisabled,
  catchingUp,
  error,
}: {
  label: string
  firstTick: number
  lastTick: number
  position: number
  playing: boolean
  toggleLabel: string
  toggleDisabled?: boolean
  toggleDescriptionId?: string
  seekDisabled?: boolean
  canGoBack: boolean
  canGoForward: boolean
  speed: number
  onSpeed: (speed: number) => void
  onToggle: () => void
  onRestart: () => void
  restartLabel?: string
  restartDisabled?: boolean
  onSeek: (tick: number) => void
  onBack: () => void
  onForward: () => void
  stop?: {
    icon: 'stop' | 'settings'
    label: string
    disabled: boolean
    onClick: () => void
  }
  onLive?: () => void
  liveDisabled?: boolean
  catchingUp?: boolean
  error?: string | null
}) {
  return (
    <div className="round-replay-controls" role="group" aria-label={label}>
      <RangeInput
        min={firstTick}
        max={lastTick}
        aria-label="Такт повтора"
        value={position}
        disabled={seekDisabled || firstTick === lastTick}
        onChange={(event) => onSeek(event.currentTarget.valueAsNumber)}
      />
      <div className="round-replay-toolbar">
        <button
          type="button"
          className="match-button round-replay-toggle"
          aria-label={toggleLabel}
          title={toggleLabel}
          aria-describedby={toggleDescriptionId}
          disabled={toggleDisabled}
          onClick={onToggle}
        >
          <ReplayIcon name={playing ? 'pause' : 'play'} />
        </button>
        <button
          type="button"
          className="match-button"
          aria-label={restartLabel}
          title={restartLabel}
          disabled={restartDisabled}
          onClick={onRestart}
        >
          <ReplayIcon name="restart" />
        </button>
        <button
          type="button"
          className="match-button"
          aria-label="На такт назад"
          title="На такт назад"
          disabled={!canGoBack}
          onClick={onBack}
        >
          <ReplayIcon name="previous" />
        </button>
        <button
          type="button"
          className="match-button"
          aria-label="На такт вперёд"
          title="На такт вперёд"
          disabled={!canGoForward}
          onClick={onForward}
        >
          <ReplayIcon name="next" />
        </button>
        {stop && (
          <button
            type="button"
            className="match-button"
            aria-label={stop.label}
            title={stop.label}
            disabled={stop.disabled}
            onClick={stop.onClick}
          >
            <ReplayIcon name={stop.icon} />
          </button>
        )}
        <span
          className="round-replay-position"
          aria-label={`Такт ${position} из ${lastTick}`}
        >
          {position} / {lastTick}
        </span>
        <select
          className="round-replay-speed"
          aria-label="Скорость повтора"
          value={speed}
          disabled={catchingUp}
          onChange={(event) => onSpeed(Number(event.currentTarget.value))}
        >
          {[0.5, 1, 2, 4].map((rate) => (
            <option key={rate} value={rate}>
              {rate.toLocaleString('ru-RU')}×
            </option>
          ))}
        </select>
        {onLive && (
          <button
            type="button"
            className="match-button"
            aria-label="К прямому эфиру"
            title="К прямому эфиру"
            disabled={liveDisabled}
            onClick={onLive}
          >
            <ReplayIcon name="live" />
          </button>
        )}
      </div>
      {catchingUp && (
        <p className="sr-only" role="status">
          Возвращаемся к прямому эфиру
        </p>
      )}
      {error && (
        <p className="match-error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
