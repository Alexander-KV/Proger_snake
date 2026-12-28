import { useState } from 'react'
import { starterScore } from '../blocks/program'
import { MapMarker } from '../maps/MapPreview'
import { arenaColor } from './arenaColors'
import ArenaVisionMask from './ArenaVisionMask'
import '../maps/maps.css'
import './blocksHelp.css'

const situations = [
  {
    label: 'Стена и золото',
    wall: true,
    gold: true,
    rule: 0,
    cell: 7,
    arrow: '↑',
    move: 'Налево',
    description: 'Впереди стена, справа золото. Срабатывает первое правило.',
  },
  {
    label: 'Золото справа',
    wall: false,
    gold: true,
    rule: 1,
    cell: 17,
    arrow: '↓',
    move: 'Направо',
    description: 'Справа золото. Срабатывает второе правило.',
  },
  {
    label: 'Свободный путь',
    wall: false,
    gold: false,
    rule: 2,
    cell: 13,
    arrow: '→',
    move: 'Прямо',
    description: 'Ни одно правило не подошло. Срабатывает «Иначе».',
  },
] as const

const exampleRules = [
  {
    name: 'Если',
    checks: ['Впереди занято', 'Слева свободно'],
    action: 'Повернуть налево',
  },
  {
    name: 'Если',
    checks: ['Справа золотая еда', 'Справа свободно'],
    action: 'Повернуть направо',
  },
  { name: 'Иначе', checks: [], action: 'Ползти прямо' },
] as const

const directions = [
  { cell: 7, arrow: '↑', label: 'Налево' },
  { cell: 13, arrow: '→', label: 'Прямо' },
  { cell: 17, arrow: '↓', label: 'Направо' },
] as const

const arenaCells = Array.from({ length: 25 }, (_, index) => index)
const visionBoardSize = 7
const visionCells = Array.from(
  { length: visionBoardSize ** 2 },
  (_, index) => index,
)

function BlockVisionExample() {
  const [length, setLength] = useState<2 | 3>(2)

  return (
    <section>
      <h3>Поле зрения змейки</h3>
      <p>
        Как и в Python, змейка из двух сегментов видит квадрат{' '}
        <strong>5 × 5 клеток</strong> вокруг головы, включая диагонали.
      </p>
      <div
        className="blocks-help-situations"
        role="group"
        aria-label="Длина змейки в примере"
      >
        {([2, 3] as const).map((value) => (
          <button
            key={value}
            type="button"
            className={'match-button' + (length === value ? ' is-primary' : '')}
            aria-pressed={length === value}
            onClick={() => setLength(value)}
          >
            {value} сегмента
          </button>
        ))}
      </div>
      <div className="blocks-help-example">
        <div>
          <p>
            Каждый новый сегмент добавляет по клетке обзора с каждой стороны.
            При длине три обзор уже <strong>7 × 7</strong>. У края карты квадрат
            обрезается.
          </p>
          <ul>
            <li>«К ближайшей еде» учитывает только видимые яблоки.</li>
            <li>«Больше места» считает доступные клетки внутри обзора.</li>
            <li>
              В «Тестовом матче» затемнено всё, чего змейка пока не видит.
            </li>
          </ul>
        </div>
        <figure className="blocks-help-figure">
          <div
            className="blocks-help-board blocks-help-vision-board"
            aria-hidden="true"
          >
            {visionCells.map((cell) => {
              const kind =
                cell === 24
                  ? 'head'
                  : cell === 23 || (cell === 22 && length === 3)
                    ? 'body'
                    : cell === 19
                      ? 'normal'
                      : cell === 27
                        ? 'gold'
                        : undefined
              return (
                <span key={cell} className="blocks-help-cell">
                  {kind && (
                    <MapMarker
                      kind={kind}
                      color={
                        kind === 'head' || kind === 'body'
                          ? arenaColor(0)
                          : undefined
                      }
                    />
                  )}
                </span>
              )
            })}
            <ArenaVisionMask
              origin={[3, 3]}
              radius={length}
              width={visionBoardSize}
              height={visionBoardSize}
              tick={0}
              duration={0}
            />
          </div>
          <figcaption className="blocks-help-vision-caption" aria-live="polite">
            {length === 2
              ? '5 × 5. Золотое яблоко пока вне обзора.'
              : '7 × 7. Теперь видно и золотое яблоко.'}
          </figcaption>
        </figure>
      </div>
    </section>
  )
}

export default function BlocksHelp() {
  const [situation, setSituation] = useState<(typeof situations)[number]>(
    situations[0],
  )
  const score = starterScore.space * 2 + starterScore.food - starterScore.water

  return (
    <div className="algorithm-documentation blocks-help">
      <section>
        <h3>Как написать алгоритм из блоков</h3>
        <ol>
          <li>
            <strong>Добавьте правило.</strong> В редакторе выберите «Блоки» и
            нажмите «Добавить правило».
          </li>
          <li>
            <strong>Заполните «Если».</strong> Выберите, что проверить и где.
            «Впереди», «слева» и «справа» считаются по направлению змейки. Чтобы
            проверить несколько условий, выберите «И» для всех или «ИЛИ», если
            достаточно одного.
          </li>
          <li>
            <strong>Выберите действие после стрелки.</strong> Например, если
            впереди занято и слева свободно, поверните налево.
          </li>
          <li>
            <strong>Расставьте правила по порядку.</strong> Змейка читает их
            сверху вниз и выполняет первое подходящее. Если ни одно правило не
            сработало, выполняется «Иначе».
          </li>
        </ol>
        <p>
          Можно добавить до 12 правил и до трёх условий в каждом. Проверьте
          схему через <strong>«Тестовый матч» → «Запустить тест»</strong>.
        </p>
      </section>
      <BlockVisionExample />
      <section>
        <h3>От условия к ходу</h3>
        <p>Выберите ситуацию и посмотрите, какой блок сработает.</p>
        <div
          className="blocks-help-situations"
          role="group"
          aria-label="Ситуации на поле"
        >
          {situations.map((example) => (
            <button
              key={example.label}
              type="button"
              className={
                'match-button' + (situation === example ? ' is-primary' : '')
              }
              aria-pressed={situation === example}
              onClick={() => setSituation(example)}
            >
              {example.label}
            </button>
          ))}
        </div>
        <p className="blocks-help-result" aria-live="polite">
          <strong>
            {situation.arrow} {situation.move}.
          </strong>{' '}
          {situation.description}
        </p>
        <div className="blocks-help-example">
          <ol
            className="blocks-help-rules"
            aria-label="Порядок правил в примере"
          >
            {exampleRules.map(({ name, checks, action }, index) => (
              <li
                key={action}
                aria-current={index === situation.rule || undefined}
              >
                <span className="blocks-help-rule-type">{name}</span>
                {checks.length > 0 && <span>{checks.join(' И ')}</span>}
                <strong>
                  <span aria-hidden="true">→ </span>
                  {action}
                </strong>
              </li>
            ))}
          </ol>
          <figure className="blocks-help-figure">
            <div className="blocks-help-board" aria-hidden="true">
              {arenaCells.map((cell) => {
                const direction = directions.find((item) => item.cell === cell)
                const kind =
                  cell === 12
                    ? 'head'
                    : cell === 11 || cell === 10
                      ? 'body'
                      : cell === 13 && situation.wall
                        ? 'obstacle'
                        : cell === 17 && situation.gold
                          ? 'gold'
                          : undefined
                return (
                  <span
                    key={cell}
                    className="blocks-help-cell"
                    data-destination={cell === situation.cell || undefined}
                  >
                    {kind && (
                      <MapMarker
                        kind={kind}
                        color={
                          kind === 'head' || kind === 'body'
                            ? arenaColor(0)
                            : undefined
                        }
                      />
                    )}
                    {direction && kind !== 'obstacle' && (
                      <span className="blocks-help-arrow">
                        {direction.arrow}
                      </span>
                    )}
                  </span>
                )
              })}
            </div>
            <figcaption className="blocks-help-directions">
              {directions.map(({ label, arrow }) => (
                <span key={label}>
                  {arrow} {label}
                </span>
              ))}
            </figcaption>
          </figure>
        </div>
      </section>
      <section>
        <h3>Что можно проверить</h3>
        <dl className="blocks-help-checks">
          <div>
            <dt>Клетка</dt>
            <dd>
              Заняты тела змеек, препятствия и клетки, в которые соперники уже
              начали входить по воде. За край поля тоже нельзя.
            </dd>
          </div>
          <div>
            <dt>Свободных клеток</dt>
            <dd>Сколько клеток в пределах обзора доступно после хода.</dd>
          </div>
          <div>
            <dt>Клеток до еды</dt>
            <dd>Расстояние до ближайшей видимой еды без обхода стен.</dd>
          </div>
          <div>
            <dt className="blocks-help-objects">
              <span className="blocks-help-markers" aria-hidden="true">
                {['poison', 'water', 'gold', 'shield'].map((kind) => (
                  <MapMarker key={kind} kind={kind} />
                ))}
              </span>
              Предметы
            </dt>
            <dd>Есть ли в клетке яд, вода, золото или щит.</dd>
          </div>
        </dl>
        <p>Числа можно сравнить с порогом или с другим направлением.</p>
      </section>
      <section>
        <h3>Как выбирается ход</h3>
        <dl className="blocks-help-checks">
          <div>
            <dt>Прямо или повернуть</dt>
            <dd>
              Выполняет заданный ход. Свободную клетку проверяйте в условии.
            </dd>
          </div>
          <div>
            <dt>Больше места</dt>
            <dd>Ведёт туда, где больше доступных клеток.</dd>
          </div>
          <div>
            <dt>К ближайшей еде</dt>
            <dd>Выбирает ход с наименьшим расстоянием до видимого яблока.</dd>
          </div>
          <div>
            <dt>По баллам</dt>
            <dd>Сравнивает прибавки за место и еду и штрафы за яд и воду.</dd>
          </div>
        </dl>
        <p>
          Если еды в обзоре нет, действие «К ближайшей еде» выбирает первый
          свободный ход. При равной оценке порядок тот же: прямо, налево,
          направо.
        </p>
        <figure className="blocks-help-score">
          <figcaption>Пример оценки хода на воду без щита</figcaption>
          <dl>
            <div>
              <dt>22 доступные клетки, +1 за каждые 10</dt>
              <dd>+{starterScore.space * 2}</dd>
            </div>
            <div>
              <dt>На шаг ближе к еде</dt>
              <dd>+{starterScore.food}</dd>
            </div>
            <div>
              <dt>Вода</dt>
              <dd>−{starterScore.water}</dd>
            </div>
            <div>
              <dt>Итого</dt>
              <dd>{score}</dd>
            </div>
          </dl>
        </figure>
        <p>
          Чем выше вес, тем важнее критерий. Ноль его выключает. Щит снимает
          штрафы за яд и воду.
        </p>
      </section>
    </div>
  )
}
