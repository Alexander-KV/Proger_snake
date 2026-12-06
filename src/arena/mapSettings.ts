export const boardDimensions = { min: 8, max: 32 }
export const tickLimits = { min: 1, max: 1000 }
export const defaultTickLimit = 300
export const maxObjectCount = 1024

export const mapObjects = [
  { key: 'obstacles', label: 'Препятствия', marker: 'obstacle' },
  { key: 'water', label: 'Вода', marker: 'water' },
  {
    key: 'normal',
    label: 'Обычная еда',
    marker: 'normal',
    refill: 'normal_refill_ticks',
  },
  {
    key: 'gold',
    label: 'Золотая еда',
    marker: 'gold',
    refill: 'gold_refill_ticks',
  },
  { key: 'poison', label: 'Яд', marker: 'poison' },
  { key: 'shields', label: 'Щиты', marker: 'shield' },
] as const

export type MapObject = (typeof mapObjects)[number]['key']
export type ObjectCounts = Record<MapObject, number>

export const defaultObjectCounts: ObjectCounts = {
  obstacles: 6,
  water: 12,
  normal: 4,
  gold: 1,
  poison: 2,
  shields: 1,
}
