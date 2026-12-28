export const arenaColors = [
  '#377a44',
  '#265e9d',
  '#ae510b',
  '#784594',
  '#9f3053',
  '#20767b',
  '#9c6924',
  '#5844ad',
  '#a93720',
  '#566622',
  '#176884',
  '#832b79',
  '#4f525f',
  '#ac386e',
  '#256355',
  '#635241',
]

export function arenaColor(index: number) {
  return (
    arenaColors[index] ??
    `hsl(${((index - arenaColors.length) * 137.507764) % 360} 70% ${[32, 43, 52][index % 3]}%)`
  )
}
