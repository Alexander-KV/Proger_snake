export const controllerLabels = {
  python: 'Python-код',
  neural: 'Нейросеть',
  blocks: 'Блоки',
} as const

export type ControllerType = keyof typeof controllerLabels

export const defaultControllerTypes: ControllerType[] = ['python', 'neural']

export const availableControllerTypes = [
  ...defaultControllerTypes,
  'blocks',
] satisfies ControllerType[]
