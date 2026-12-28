import {
  completeFromList,
  ifNotIn,
  snippetCompletion,
  type CompletionContext,
} from '@codemirror/autocomplete'

const fields = [
  [
    'направление_змейки',
    'str',
    'Текущее направление. Верните state["направление_змейки"], чтобы продолжить движение прямо.',
  ],
  [
    'длина_змейки',
    'int',
    'Число сегментов, включая голову. В начале игры длина равна двум.',
  ],
  ['такт', 'int', 'Номер текущего такта. Начинается с нуля.'],
  [
    'осталось_тактов',
    'int',
    'Количество тактов до лимита, включая предстоящий.',
  ],
  [
    'поле_зрения',
    'int',
    'Радиус от головы в клетках. Радиус 2 означает квадрат 5 × 5.',
  ],
  [
    'очки',
    'int',
    'Счёт к началу текущего такта. Обычное яблоко даёт 10 очков, золотое — 30.',
  ],
] as const

const directions = [
  [
    'вверх',
    'Ход вверх по экрану. Соседняя клетка проверяется через get_pos(0, 1).',
  ],
  [
    'вниз',
    'Ход вниз по экрану. Соседняя клетка проверяется через get_pos(0, -1).',
  ],
  [
    'влево',
    'Ход влево по экрану. Соседняя клетка проверяется через get_pos(-1, 0).',
  ],
  [
    'вправо',
    'Ход вправо по экрану. Соседняя клетка проверяется через get_pos(1, 0).',
  ],
] as const
const cellValues = [
  ['пусто', 'В клетке нет видимого тела змейки или объекта.'],
  ['яблоко', 'Обычная еда. Даёт 10 очков и удлиняет змейку.'],
  ['золотое яблоко', 'Золотая еда. Даёт 30 очков и удлиняет змейку.'],
  [
    'препятствие',
    'Без щита столкновение смертельно. Со щитом можно разрушить блок и занять его клетку.',
  ],
  ['вода', 'Без щита вход занимает два такта. Со щитом — один.'],
  [
    'яд',
    'Без щита укорачивает змейку на сегмент. При длине два сегмента змейка погибает.',
  ],
  [
    'щит',
    'Предмет защищает от яда и одного столкновения с препятствием, а также ускоряет проход по воде.',
  ],
  [
    'своя голова',
    'Клетка, из которой отсчитываются координаты. Её проверяет get_pos(0, 0).',
  ],
  ['своё тело', 'Клетка занята сегментом вашей змейки.'],
  ['соперник', 'Клетка занята сегментом другой змейки.'],
  ['за полем', 'Клетка в пределах радиуса обзора, но за краем карты.'],
  [
    'вне поля зрения',
    'Клетка за пределами радиуса обзора. Её содержимое неизвестно.',
  ],
] as const
const codeCompletions = ifNotIn(
  ['String', 'Comment'],
  completeFromList([
    {
      label: 'state',
      type: 'variable',
      detail: 'dict',
      info: 'Словарь с данными о змейке и текущем такте. Например, state["очки"] возвращает текущий счёт.',
    },
    snippetCompletion('get_pos(${x}, ${y})', {
      label: 'get_pos',
      type: 'function',
      detail: '(x, y)',
      info: 'Возвращает строку с содержимым клетки относительно головы. x направлен вправо, y — вверх. Например, get_pos(1, 0) проверяет клетку справа.',
    }),
  ]),
)

export function gameCompletions(context: CompletionContext) {
  const { text, from } = context.state.doc.lineAt(context.pos)
  const before = text.slice(0, context.pos - from)
  const key = /\bstate\s*\[\s*(['"])?([\p{L}_]*)$/u.exec(before)
  if (key) {
    const [, quote, prefix] = key
    const options = fields.map(([label, detail, info]) => ({
      label,
      detail,
      info,
      type: 'property',
      apply: quote ? label : `"${label}"`,
    }))
    return { from: context.pos - prefix.length, options }
  }
  const value =
    /\b(return)\s+['"]([\p{L} ]*)$|(?:==|!=)\s*['"]([\p{L} ]*)$/u.exec(before)
  if (value) {
    const options = (
      value[1] ? directions : [...cellValues, ...directions]
    ).map(([label, info]) => ({ label, type: 'constant', info }))
    return { from: context.pos - (value[2] ?? value[3]).length, options }
  }
  return codeCompletions(context)
}
