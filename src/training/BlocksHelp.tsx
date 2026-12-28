import { useState } from 'react'
import { starterScore } from '../blocks/program'
import { MapMarker } from '../maps/MapPreview'
import { arenaColor } from './arenaColors'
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
        <p>
          Блоки видят квадрат 5 × 5 вокруг головы при стартовой длине. С ростом
          змейки обзор расширяется. Еда и свободные клетки за пределами обзора
          не влияют на ход.
        </p>
        <dl className="blocks-help-checks">
          <div>
            <dt>Клетка</dt>
            <dd>Свободна, занята или за краем поля.</dd>
          </div>
          <div>
            <dt>Свободных клеток</dt>
            <dd>Сколько клеток доступно после хода.</dd>
          </div>
          <div>
            <dt>Клеток до еды</dt>
            <dd>Расстояние по сетке без обхода стен.</dd>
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
            <dd>Выбирает ход с наименьшим расстоянием до яблока.</dd>
          </div>
          <div>
            <dt>По баллам</dt>
            <dd>Сравнивает прибавки за место и еду и штрафы за яд и воду.</dd>
          </div>
        </dl>
        <p>
          При ничьей оценок приоритет у движения прямо, затем налево и направо.
        </p>
        <figure className="blocks-help-score">
          <figcaption>Пример оценки хода на воду без щита</figcaption>
          <dl>
            <div>
              <dt>25 клеток, +1 за каждые 10</dt>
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
