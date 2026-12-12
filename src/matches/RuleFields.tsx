import { useState } from 'react'
import NumberField from '../components/NumberField'
import type { MatchRules } from './socket'
const intervals = [1000, 750, 500, 300, 250]
export default function RuleFields({
  rules: r,
  onChange,
  rounds,
}: {
  rules: MatchRules
  onChange: (value: MatchRules) => void
  rounds: number
}) {
  const [period, setPeriod] = useState<number | ''>(r.period)
  function update(next: Partial<MatchRules>) {
    onChange({ ...r, ...next })
  }
  return (
    <>
      <label>
        <span>Формат</span>
        <select
          value={r.championship ? 'cup' : 'match'}
          onChange={(e) => update({ championship: e.target.value === 'cup' })}
        >
          <option value="match">Матч · 1–20 раундов</option>
          <option value="cup" disabled={rounds > 5}>
            Чемпионат · 1–5 раундов
          </option>
        </select>
      </label>
      {rounds > 5 && <p>Для чемпионата оставьте до пяти раундов.</p>}
      {r.championship && (
        <p className="match-muted">
          Победа — 3 очка, участие — 1, пропуск — 0. При равенстве сравниваем
          сумму игровых очков.
        </p>
      )}
      <label>
        <span>Режим</span>
        <select
          value={r.mode}
          onChange={(e) =>
            update({ mode: e.target.value as MatchRules['mode'] })
          }
        >
          <option value="survival">Survival · выживание</option>
          <option value="score_attack">Score Attack · по очкам</option>
        </select>
      </label>
      <p className="match-muted">
        {r.mode === 'survival'
          ? 'Последняя выжившая змейка побеждает. По лимиту сравниваем очки выживших.'
          : 'Игра до лимита тактов или гибели всех. Выбывшие сохраняют очки и могут победить.'}
      </p>
      <label>
        <span>Темп</span>
        <select
          value={r.accelerating ? 'fast' : 'fixed'}
          onChange={(e) =>
            update({
              accelerating: e.target.value === 'fast',
              interval_ms:
                e.target.value === 'fast' && r.interval_ms === 250
                  ? 500
                  : r.interval_ms,
              minimum_ms: 250,
            })
          }
        >
          <option value="fixed">Постоянный</option>
          <option value="fast">С ускорением</option>
        </select>
      </label>
      <label>
        <span>Длительность такта</span>
        <select
          value={r.interval_ms}
          onChange={(e) =>
            update({
              interval_ms: Number(e.target.value),
              minimum_ms:
                r.minimum_ms < Number(e.target.value) ? r.minimum_ms : 250,
            })
          }
        >
          {intervals
            .filter((ms) => !r.accelerating || ms > 250)
            .map((ms) => (
              <option key={ms} value={ms}>
                {ms} мс
              </option>
            ))}
        </select>
      </label>
      {r.accelerating && (
        <>
          <label>
            <span>Минимальный такт</span>
            <select
              value={r.minimum_ms}
              onChange={(e) => update({ minimum_ms: Number(e.target.value) })}
            >
              {intervals
                .filter((ms) => ms < r.interval_ms)
                .map((ms) => (
                  <option key={ms} value={ms}>
                    {ms} мс
                  </option>
                ))}
            </select>
          </label>
          <NumberField
            label="Тактов до ускорения"
            required
            min={1}
            max={1000}
            value={period}
            onValueChange={(value) => {
              setPeriod(value)
              if (
                value !== '' &&
                Number.isInteger(value) &&
                value >= 1 &&
                value <= 1000
              )
                update({ period: value })
            }}
          />
        </>
      )}
    </>
  )
}
