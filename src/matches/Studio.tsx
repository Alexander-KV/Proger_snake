import ModalDialog from '../components/ModalDialog'
import { useRef, useState, type CSSProperties } from 'react'

const objects = {
  normal: [
    'Еда',
    '#ff5069',
    'M16 10C2 2 1 25 12 28L16 27L20 28C31 25 30 2 16 10',
    'M16 9Q16 2 24 3Q23 9 16 9M9 18Q9 13 13 13',
  ],
  gold: [
    'Золотая еда',
    '#ffba21',
    'M16 2L20 11L30 12L22 19L25 29L16 24L7 29L10 19L2 12L12 11Z',
    'M16 8L16 17L9 14L14 14Z',
  ],
  poison: [
    'Яд',
    '#bf65ff',
    'M9 27V22C-2 15 6 4 16 4S34 15 23 22V27Z',
    'M9 14L14 17L10 18ZM23 14L18 17L22 18ZM14 27V24M18 27V24',
  ],
  water: [
    'Вода',
    '#139fea',
    'M1 5Q8 0 16 5T31 5V27Q24 32 16 27T1 27Z',
    'M5 12Q10 9 16 12T27 12M5 20Q10 17 16 20T27 20',
  ],
  shield: [
    'Щит',
    '#19d7ab',
    'M16 2L28 7Q28 23 16 30Q4 23 4 7Z',
    'M10 15L15 20L22 11',
  ],
  obstacle: [
    'Преграда',
    '#8393ad',
    'M3 9L9 3H23L29 9V23L23 29H9L3 23Z',
    'M7 11L11 7H21M11 21L21 11M17 23L23 17',
  ],
} as const
type Kind = keyof typeof objects
const kinds = Object.keys(objects) as Kind[]
const packs = ['Объём', 'Неон', 'Кристалл', 'Классика']
function icon(kind: Kind, index: number) {
  const [, color, path, detail] = objects[kind]
  if (index === 3) return ''
  const neon = index === 1
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><linearGradient id="g" x2=".35" y2="1"><stop stop-color="white"/><stop offset=".35" stop-color="${color}"/><stop offset=".8" stop-color="${color}"/><stop offset="1" stop-color="#171535"/></linearGradient><clipPath id="c"><path d="${path}"/></clipPath><path d="${path}" stroke="${neon ? color : 'white'}" stroke-width="${neon ? 2.4 : 1}" fill="${neon ? '#100f23' : 'url(#g)'}"/>${index === 2 ? '<g clip-path="url(#c)"><path fill="#fff" opacity=".46" d="M0 0L16 16L32 0ZM16 16L0 32V0Z"/><path fill="#151039" opacity=".45" d="M16 16L32 32V0ZM16 16V32H0Z"/></g>' : ''}<path d="${detail}" stroke="${kind === 'poison' && !neon ? '#291344' : 'white'}" stroke-width="2.5" stroke-linecap="round" fill="none"/></svg>`
  return 'url("data:image/svg+xml,' + encodeURIComponent(svg) + '")'
}
const images = kinds.map((kind) => packs.map((_, i) => icon(kind, i)))
const themes = ['Полярная ночь', 'Закат', 'Изумруд', 'Светлая арена']
const patterns = [
  'Командные',
  'Однотонные',
  'Полосы',
  'Точки',
  'Шахматы',
  'Кольца',
  'Чешуя',
  'Кресты',
  'Ромбы',
  'Шеврон',
  'Волны',
  'Лучи',
]
const accents = ['Цвет темы', 'Лазурь', 'Роза', 'Янтарь']
const switches = {
  grid: 'Сетка',
  glow: 'Свечение',
  fx: 'Анимации',
  legend: 'Легенда',
  particles: 'Частицы',
  points: 'Очки на поле',
  scenery: 'Живой фон',
  ceremony: 'Церемония',
}
const flags = Object.keys(switches) as (keyof typeof switches)[]
const initial = {
  theme: 0,
  skin: 0,
  grid: true,
  fx: true,
  glow: true,
  legend: true,
  particles: true,
  points: true,
  scenery: true,
  ceremony: true,
  accent: 0,
  normal: 0,
  gold: 0,
  poison: 0,
  shield: 0,
  water: 0,
  obstacle: 0,
}
type Settings = typeof initial
const storage = 'snake.broadcast.v1'
function restore() {
  const next = { ...initial }
  try {
    const saved = JSON.parse(localStorage.getItem(storage) ?? '{}')
    for (const key of ['theme', 'accent', 'skin', ...kinds] as const) {
      const value = saved[key]
      if (
        Number.isInteger(value) &&
        value >= 0 &&
        value <
          (key === 'accent'
            ? accents
            : key === 'theme'
              ? themes
              : key === 'skin'
                ? patterns
                : packs
          ).length
      )
        next[key] = value
    }
    for (const key of flags)
      if (typeof saved[key] === 'boolean') next[key] = saved[key]
  } catch {
    return next
  }
  return next
}
export function useStudio() {
  const [settings, set] = useState(restore)
  const [temporary, warn] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  function update(change: Partial<Settings>) {
    const next = { ...settings, ...change }
    set(next)
    try {
      localStorage.setItem(storage, JSON.stringify(next))
      warn(false)
    } catch {
      warn(true)
    }
  }
  const style: Record<string, string> = {}
  kinds.forEach((kind, i) => {
    const image = images[i][settings[kind]]
    if (image) style['--item-' + kind] = image
  })
  function select(
    key: Kind | 'skin' | 'theme' | 'accent',
    name: string,
    options: string[],
  ) {
    return (
      <label key={key}>
        {key !== 'theme' && key !== 'skin' && key !== 'accent' && (
          <span aria-hidden className={'arena-' + key} />
        )}
        {name}
        <select
          value={settings[key]}
          onChange={(e) => update({ [key]: Number(e.target.value) })}
        >
          {options.map((o, i) => (
            <option key={o} value={i}>
              {o}
            </option>
          ))}
        </select>
      </label>
    )
  }
  return {
    settings,
    props: {
      style: style as CSSProperties,
      'data-theme': settings.theme,
      'data-accent': settings.accent,
      'data-scenery': settings.scenery,
      'data-fx': settings.fx,
      'data-glow': settings.glow,
      'data-grid': settings.grid,
      'data-legend': settings.legend,
      className:
        'arena-broadcast ' +
        kinds
          .filter((k) => settings[k] !== 3)
          .map((k) => 'art-' + k)
          .join(' '),
    },
    button: (
      <button
        onClick={() => {
          dialog.current?.showModal()
          dialog.current?.querySelector('.modal-body')?.scrollTo(0, 0)
        }}
      >
        Оформление
      </button>
    ),
    drawer: (
      <ModalDialog
        ref={dialog}
        heading="Оформление трансляции"
        footer={
          <button type="button" onClick={() => update(initial)}>
            Сбросить настройки
          </button>
        }
      >
        <form method="dialog">
          <small>
            {temporary
              ? 'Настройки действуют до перезагрузки'
              : 'Сохраняется в этом браузере'}
          </small>
          {select('theme', 'Фон', themes)}
          {select('accent', 'Акцент', accents)}
          {select('skin', 'Змейки', patterns)}
          {settings.skin > 0 && (
            <div
              aria-hidden
              className="studio-sample"
              data-skin={settings.skin > 1 ? settings.skin - 1 : undefined}
            >
              {[1, 2, 3, 4].map((i) => (
                <span key={i} className="arena-body" />
              ))}
              <span className="arena-head" />
            </div>
          )}
          <h3>Все предметы</h3>
          <div className="studio-packs">
            {packs.map((pack, i) => (
              <button
                key={pack}
                type="button"
                aria-pressed={kinds.every((k) => settings[k] === i)}
                onClick={() =>
                  update(Object.fromEntries(kinds.map((k) => [k, i])))
                }
              >
                {pack}
              </button>
            ))}
          </div>
          {kinds.map((k) => select(k, objects[k][0], packs))}
          <h3>Поле и эффекты</h3>
          <div className="studio-packs">
            {flags.map((key) => (
              <label key={key}>
                <input
                  type="checkbox"
                  disabled={
                    !settings.fx &&
                    ['particles', 'points', 'scenery', 'ceremony'].includes(key)
                  }
                  checked={settings[key]}
                  onChange={() => update({ [key]: !settings[key] })}
                />
                {switches[key]}
              </label>
            ))}
          </div>
        </form>
      </ModalDialog>
    ),
  }
}
