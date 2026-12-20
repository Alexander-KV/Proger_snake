export const positions = {
  straight: 'впереди',
  left: 'слева',
  right: 'справа',
} as const

export const actions = {
  straight: 'ползти прямо',
  left: 'повернуть налево',
  right: 'повернуть направо',
  space: 'двигаться туда, где больше места',
  food: 'двигаться к ближайшей еде',
} as const

export const metrics = {
  free: 'клетка',
  space: 'свободных клеток',
  food: 'клеток до еды',
  poison: 'яд',
  water: 'вода',
  gold: 'золотая еда',
  shield: 'щит',
} as const

export const comparisons = {
  lt: 'меньше',
  eq: 'столько же',
  gt: 'больше',
} as const

export type Turn = keyof typeof positions
export const scoreLabels = {
  space: 'Добавить за каждые 10 свободных клеток',
  food: 'Добавить за шаг ближе к еде',
  poison: 'Вычесть за клетку с ядом',
  water: 'Вычесть за клетку с водой',
} as const

export type MoveScore = Record<keyof typeof scoreLabels, number>
export const starterScore: MoveScore = {
  space: 1,
  food: 3,
  poison: 15,
  water: 2,
}

export type Action = keyof typeof actions | MoveScore
export type ConditionMode = 'all' | 'any'
export const conditionModes = {
  all: 'Все условия (И)',
  any: 'Любое условие (ИЛИ)',
} satisfies Record<ConditionMode, string>

export type Condition = {
  turn: Turn
  metric: keyof typeof metrics
  comparison: keyof typeof comparisons
  target: number | Turn
}

export type BlockProgram = {
  rules: {
    conditions: Condition[]
    action: Action
    match?: ConditionMode
    color?: number
  }[]
  fallback: Action
}

export const starterCondition: Condition = {
  turn: 'straight',
  metric: 'free',
  comparison: 'eq',
  target: 0,
}

export const starterProgram: BlockProgram = {
  rules: [{ conditions: [starterCondition], action: 'space' }],
  fallback: 'straight',
}

const ruleHues = [35, 205, 145, 275, 5, 175, 320, 70, 235, 115, 300, 55]

export function ruleHue(color = 0) {
  return ruleHues[color] ?? ruleHues[0]
}

function validColor(color: number | undefined): color is number {
  return (
    color !== undefined &&
    Number.isInteger(color) &&
    color >= 0 &&
    color < ruleHues.length
  )
}

export function assignRuleColors(program: BlockProgram): BlockProgram {
  const reserved = new Set(
    program.rules.map((rule) => rule.color).filter(validColor),
  )
  const assigned = new Set<number>()
  let next = 0

  const rules = program.rules.map((rule) => {
    let color = rule.color
    if (!validColor(color) || assigned.has(color)) {
      while (reserved.has(next) || assigned.has(next)) next++
      color = next++
    }
    assigned.add(color)
    return { ...rule, color }
  })

  return { ...program, rules }
}

export function loadProgram(key: string): BlockProgram {
  try {
    const draft: BlockProgram = JSON.parse(localStorage.getItem(key) ?? 'null')
    if (draft) return assignRuleColors(draft)
  } catch {
    // Если браузер не сохранил черновик, открываем пример.
  }
  return assignRuleColors(starterProgram)
}
