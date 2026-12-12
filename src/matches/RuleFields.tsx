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
  function update(next: Partial<MatchRules>) {
    onChange({ ...r, ...next })
  }
  return (
    <>
      <label>
        Формат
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
        Режим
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
        Темп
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
        Длительность такта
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
            Минимальный такт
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
          <label>
            Тактов до ускорения
            <input
              type="number"
              required
              min={1}
              max={1000}
              defaultValue={r.period}
              onChange={(e) => {
                if (e.target.validity.valid)
                  update({ period: e.target.valueAsNumber })
              }}
            />
          </label>
        </>
      )}
    </>
  )
}
