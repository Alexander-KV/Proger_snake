export const controllerLabels = {
  python: 'Python-код',
  neural: 'Нейросеть',
} as const

export type ControllerType = keyof typeof controllerLabels

export const defaultControllerTypes: ControllerType[] = ['python', 'neural']
