import type { MatchLobbyData } from './socket'
import type useMatchPlayback from './useMatchPlayback'

export default function MatchPlaybackControls({
  data,
  playback,
  replay = false,
  archived = false,
}: {
  data: Pick<MatchLobbyData, 'status' | 'arena' | 'first_replay_tick'>
  playback: ReturnType<typeof useMatchPlayback>
  replay?: boolean
  archived?: boolean
}) {
  const reviewing = playback.paused && !playback.catchingUp && !playback.playing
  const restart = replay && reviewing
  const startArchived = archived && !playback.paused
  return (
    <>
      {playback.available && (
        <div
          className="match-actions match-playback"
          role="group"
          aria-label="Просмотр матча"
        >
          <button
            type="button"
            className="match-button"
            onClick={
              restart || startArchived
                ? playback.restart
                : reviewing
                  ? playback.resume
                  : playback.pause
            }
            disabled={playback.stepping}
          >
            {startArchived ? (
              <>
                <span aria-hidden="true">▶</span> Повтор раунда
              </>
            ) : restart ? (
              'С начала'
            ) : reviewing ? (
              data.status === 'finished' ? (
                'К итогу'
              ) : (
                'К прямому эфиру'
              )
            ) : data.status === 'finished' && !playback.paused ? (
              'Повтор матча'
            ) : (
              'Пауза'
            )}
          </button>
          {playback.paused && (
            <>
              <button
                type="button"
                className="match-button"
                disabled={!playback.canBack}
                onClick={() => playback.step(-1)}
              >
                Назад
              </button>
              <button
                type="button"
                className="match-button"
                disabled={!playback.canForward}
                onClick={() => playback.step(1)}
              >
                Вперёд
              </button>
              {reviewing && (
                <button
                  type="button"
                  className="match-button"
                  disabled={!playback.canForward}
                  onClick={playback.play}
                >
                  Воспроизвести
                </button>
              )}
              {data.first_replay_tick !== null && data.arena && (
                <div className="match-timeline">
                  <label>
                    Такт {playback.position} из {data.arena.tick}
                    <input
                      type="range"
                      min={data.first_replay_tick}
                      max={data.arena.tick}
                      aria-label="Такт повтора"
                      value={playback.position}
                      onChange={(event) =>
                        playback.seek(event.currentTarget.valueAsNumber)
                      }
                    />
                  </label>
                  <label className="arena-speed">
                    Скорость
                    <select
                      value={playback.speed}
                      disabled={playback.catchingUp}
                      onChange={(event) =>
                        playback.setSpeed(Number(event.target.value))
                      }
                    >
                      {[0.5, 1, 2, 4].map((rate) => (
                        <option key={rate} value={rate}>
                          {rate.toLocaleString('ru-RU')}×
                        </option>
                      ))}
                    </select>
                  </label>
                  <span className="match-muted" role="status">
                    {playback.catchingUp
                      ? 'Ускоренный просмотр'
                      : playback.playing
                        ? 'Просмотр повтора'
                        : playback.stepping
                          ? 'Загрузка…'
                          : replay &&
                              !playback.error &&
                              playback.arena?.finished
                            ? 'Повтор завершён'
                            : 'На паузе'}
                  </span>
                </div>
              )}
            </>
          )}
        </div>
      )}
      {playback.error && (
        <p className="match-error" role="alert">
          {playback.error}
        </p>
      )}
    </>
  )
}
