import type { CSSProperties } from 'react'
import NumberField from '../components/NumberField'
import {
  actions,
  comparisons,
  conditionModes,
  metrics,
  starterCondition,
  starterScore,
  scoreLabels,
  positions,
  ruleHue,
  type Action,
  type BlockProgram,
  type MoveScore,
  type Condition,
} from './program'
import './blocks.css'

function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
  descriptions,
}: {
  label: string
  value: T
  options: Record<T, string>
  descriptions?: Record<T, string>
  onChange: (value: T) => void
}) {
  return (
    <select
      className={
        descriptions ? 'block-choice block-choice-described' : 'block-choice'
      }
      aria-label={label}
      value={value}
      onChange={(event) => onChange(event.target.value as T)}
    >
      {(Object.keys(options) as T[]).map((option) => (
        <option key={option} value={option} title={descriptions?.[option]}>
          {options[option]}
        </option>
      ))}
    </select>
  )
}

const moveOptions = { ...actions, score: 'выбрать ход по баллам' }

const moveDescriptions = {
  straight: 'Змейка ползёт прямо, даже если впереди стена.',
  left: 'Змейка поворачивает влево от того, куда сейчас смотрит.',
  right: 'Змейка поворачивает вправо от того, куда сейчас смотрит.',
  space:
    'Змейка ищет, куда шагнуть, чтобы после хода у неё было больше места для движения.',
  food: 'Змейка делает свободный шаг к ближайшей еде, которую видит. Обход стены она не ищет.',
  score:
    'Змейка начисляет баллы каждому свободному ходу по твоим настройкам и выбирает ход с самым большим баллом.',
}

function ActionBlock({
  prefix,
  value,
  onChange,
}: {
  prefix: string
  value: Action
  onChange: (value: Action) => void
}) {
  return (
    <>
      <div className="block-sentence">
        {prefix === '→' ? (
          <span className="block-arrow" aria-hidden="true" />
        ) : (
          <strong>{prefix}</strong>
        )}
        <Choice
          label="Действие"
          value={typeof value === 'string' ? value : 'score'}
          options={moveOptions}
          descriptions={moveDescriptions}
          onChange={(move) => onChange(move === 'score' ? starterScore : move)}
        />
      </div>
      {typeof value !== 'string' && (
        <fieldset className="block-weights">
          <legend>Баллы за ход</legend>
          <p>
            Змейка сравнит свободные ходы и выберет тот, у которого больше
            баллов. Ноль отключает проверку.
          </p>
          {(Object.keys(scoreLabels) as (keyof MoveScore)[]).map((field) => (
            <NumberField
              key={field}
              label={scoreLabels[field]}
              min={0}
              max={20}
              value={value[field]}
              onValueChange={(next) =>
                onChange({
                  ...value,
                  [field]: Math.max(
                    0,
                    Math.min(20, Math.trunc(next === '' ? 0 : next)),
                  ),
                })
              }
            />
          ))}
        </fieldset>
      )}
    </>
  )
}

const conditionOptions = {
  ...metrics,
  poison: 'есть яд',
  water: 'есть вода',
  gold: 'есть золотая еда',
  shield: 'есть щит',
  noPoison: 'нет яда',
  noWater: 'нет воды',
  noGold: 'нет золотой еды',
  noShield: 'нет щита',
}

const absentMetrics = {
  noPoison: 'poison',
  noWater: 'water',
  noGold: 'gold',
  noShield: 'shield',
} as const

function isAbsence(
  option: keyof typeof conditionOptions,
): option is keyof typeof absentMetrics {
  return Object.hasOwn(absentMetrics, option)
}

function ConditionBlock({
  prefix,
  value,
  onChange,
}: {
  prefix: string
  value: Condition
  onChange: (value: Condition) => void
}) {
  const update = (patch: Partial<Condition>) => onChange({ ...value, ...patch })
  const absence = Object.entries(absentMetrics).find(
    ([, metric]) => metric === value.metric,
  )
  const quantity = value.metric === 'space' || value.metric === 'food'
  const selected =
    absence && value.target === 0
      ? (absence[0] as keyof typeof absentMetrics)
      : value.metric

  function changeCheck(option: keyof typeof conditionOptions) {
    if (isAbsence(option)) {
      update({ metric: absentMetrics[option], comparison: 'eq', target: 0 })
    } else if (option === 'space' || option === 'food') {
      update({
        metric: option,
        comparison: 'gt',
        target: value.turn === 'left' ? 'right' : 'left',
      })
    } else {
      update({ metric: option, comparison: 'eq', target: 1 })
    }
  }

  const connector = value.comparison === 'eq' ? 'как' : 'чем'
  const targets = {
    straight: `${connector} впереди`,
    left: `${connector} слева`,
    right: `${connector} справа`,
    number: value.comparison === 'eq' ? 'числу' : 'чем',
  }

  return (
    <div className="block-sentence">
      <strong>{prefix}</strong>
      <Choice
        label="Что проверить"
        value={selected}
        options={conditionOptions}
        onChange={changeCheck}
      />
      <Choice
        label="Где проверить"
        value={value.turn}
        options={positions}
        onChange={(turn) => update({ turn })}
      />
      {value.metric === 'free' ? (
        <Choice
          label="Состояние клетки"
          value={value.target === 0 ? 'busy' : 'free'}
          options={{ free: 'свободна', busy: 'занята или за краем поля' }}
          onChange={(target) => update({ target: target === 'free' ? 1 : 0 })}
        />
      ) : quantity ? (
        <>
          <Choice
            label="Сравнение"
            value={value.comparison}
            options={
              typeof value.target === 'number'
                ? { ...comparisons, eq: 'равно' }
                : comparisons
            }
            onChange={(comparison) => update({ comparison })}
          />
          <Choice
            label="Сравнить с"
            value={typeof value.target === 'number' ? 'number' : value.target}
            options={targets}
            onChange={(target) =>
              update({ target: target === 'number' ? 0 : target })
            }
          />
          {typeof value.target === 'number' && (
            <input
              className="block-count"
              aria-label="Число клеток"
              type="number"
              min={0}
              max={4096}
              value={value.target}
              onChange={(event) =>
                update({
                  target: Math.max(
                    0,
                    Math.min(4096, Math.trunc(Number(event.target.value))),
                  ),
                })
              }
            />
          )}
        </>
      ) : null}
    </div>
  )
}

function ruleColor(color?: number): CSSProperties {
  return { '--rule-hue': ruleHue(color) } as CSSProperties
}

export default function BlockEditor({
  program,
  onChange,
}: {
  program: BlockProgram
  onChange: (program: BlockProgram) => void
}) {
  function updateRule(index: number, rule: BlockProgram['rules'][number]) {
    onChange({
      ...program,
      rules: program.rules.map((item, i) => (i === index ? rule : item)),
    })
  }

  function moveRule(index: number, offset: number) {
    const rules = [...program.rules]
    const [rule] = rules.splice(index, 1)
    rules.splice(index + offset, 0, rule)
    onChange({ ...program, rules })
  }

  return (
    <div className="block-editor">
      <p className="match-muted">
        Змейка проверяет правила сверху вниз и выполняет первое подходящее.
      </p>
      {program.rules.map((rule, index) => (
        <fieldset
          className="block-rule"
          key={rule.color ?? index}
          style={ruleColor(rule.color)}
        >
          <legend>Правило {index + 1}</legend>
          <div className="block-flow">
            <div className="block-conditions">
              {rule.conditions.map((condition, conditionIndex) => (
                <div
                  className="block-clause block-clause-condition"
                  key={conditionIndex}
                >
                  <ConditionBlock
                    prefix={
                      conditionIndex === 0
                        ? 'Если'
                        : rule.match === 'any'
                          ? 'или'
                          : 'и'
                    }
                    value={condition}
                    onChange={(next) =>
                      updateRule(index, {
                        ...rule,
                        conditions: rule.conditions.map((item, i) =>
                          i === conditionIndex ? next : item,
                        ),
                      })
                    }
                  />
                  {rule.conditions.length > 1 && (
                    <button
                      type="button"
                      className="match-link"
                      onClick={() =>
                        updateRule(index, {
                          ...rule,
                          conditions: rule.conditions.filter(
                            (_, i) => i !== conditionIndex,
                          ),
                        })
                      }
                    >
                      Убрать условие {conditionIndex + 1}
                    </button>
                  )}
                </div>
              ))}
            </div>
            <div className="block-clause block-action">
              <ActionBlock
                prefix="→"
                value={rule.action}
                onChange={(action) => updateRule(index, { ...rule, action })}
              />
            </div>
          </div>
          <div className="match-actions">
            <button
              type="button"
              className="match-link"
              disabled={rule.conditions.length >= 3}
              onClick={() =>
                updateRule(index, {
                  ...rule,
                  conditions: [...rule.conditions, starterCondition],
                })
              }
            >
              Добавить условие
            </button>
            {rule.conditions.length > 1 && (
              <Choice
                label="Как объединить условия"
                options={conditionModes}
                value={rule.match ?? 'all'}
                onChange={(match) => updateRule(index, { ...rule, match })}
              />
            )}
          </div>
          <div className="match-actions">
            <button
              type="button"
              className="match-link"
              disabled={index === 0}
              onClick={() => moveRule(index, -1)}
            >
              Выше
            </button>
            <button
              type="button"
              className="match-link"
              disabled={index === program.rules.length - 1}
              onClick={() => moveRule(index, 1)}
            >
              Ниже
            </button>
            <button
              type="button"
              className="match-link"
              onClick={() =>
                onChange({
                  ...program,
                  rules: program.rules.filter((_, i) => i !== index),
                })
              }
            >
              Удалить правило
            </button>
          </div>
        </fieldset>
      ))}
      <button
        type="button"
        className="match-button"
        disabled={program.rules.length >= 12}
        onClick={() =>
          onChange({
            ...program,
            rules: [
              ...program.rules,
              { conditions: [starterCondition], action: 'space' },
            ],
          })
        }
      >
        Добавить правило
      </button>
      <div className="block-clause block-action">
        <ActionBlock
          prefix="Иначе"
          value={program.fallback}
          onChange={(fallback) => onChange({ ...program, fallback })}
        />
      </div>
    </div>
  )
}
