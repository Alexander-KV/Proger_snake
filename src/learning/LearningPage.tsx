import { useState } from 'react'
import { MatchBackButton } from '../matches/MatchPageHeader'
import { blocksChapters, neuralChapters } from './controllerGuides'
import { TrainingIntro } from './TrainingIntro'
import './learning.css'

const guides = [
  ['python', 'Python'],
  ['blocks', 'Блоки'],
  ['neural', 'Нейросеть'],
] as const

const chapters = [
  ['start', 'Первый алгоритм'],
  ['turn', 'Что такое такт'],
  ['vision', 'Координаты и обзор'],
  ['state', 'Данные о змейке'],
  ['strategy', 'Как выбирать ход'],
  ['arena', 'Очки и правила поля'],
  ['errors', 'Как читать ошибки'],
  ['reference', 'Шпаргалка'],
] as const

const cells = [
  ['Пусто', 'Клетка свободна.'],
  ['Своя голова, своё тело', 'Клетку занимает ваша змейка.'],
  ['Соперник', 'Клетку занимает сегмент другой змейки.'],
  ['Яблоко, золотое яблоко', 'Еда увеличивает длину и счёт.'],
  [
    'Препятствие',
    'Без щита смертельно. Со щитом змейка разрушает блок и занимает его клетку.',
  ],
  ['Вода', 'Вход в клетку без щита занимает два такта.'],
  [
    'Яд',
    'Укорачивает змейку. Для змейки длиной два сегмента смертелен без щита.',
  ],
  ['Щит', 'Даёт защиту на 10 тактов.'],
  [
    'За полем',
    'Координаты попадают в радиус обзора, но там уже нет клеток арены.',
  ],
  ['Вне поля зрения', 'Координаты выходят за радиус обзора.'],
] as const

const stateFields = [
  ['направление_змейки', 'Строка. Куда змейка сейчас движется.'],
  ['длина_змейки', 'Целое число. Количество сегментов, включая голову.'],
  ['такт', 'Целое число. Номер текущего такта, начиная с нуля.'],
  [
    'осталось_тактов',
    'Целое число. Сколько тактов осталось до лимита, включая предстоящий.',
  ],
  ['поле_зрения', 'Целое число. Радиус обзора от головы в клетках.'],
  ['очки', 'Целое число. Уже начисленные очки.'],
] as const

const directionRule =
  'Верните одну из четырёх строк: «вверх», «вниз», «влево» или «вправо».'

export default function LearningPage({
  onMenu,
  headingRef,
}: {
  onMenu: () => void
  headingRef: React.Ref<HTMLHeadingElement>
}) {
  const [guide, setGuide] = useState<(typeof guides)[number][0]>('python')
  const otherChapters = guide === 'blocks' ? blocksChapters : neuralChapters
  const contents =
    guide === 'python'
      ? chapters
      : otherChapters.map(({ id, title }) => [id, title] as const)

  return (
    <main id="main" className="learning-page">
      <MatchBackButton onBack={onMenu} />
      <header className="learning-intro">
        <h1 ref={headingRef} tabIndex={-1}>
          Обучение
        </h1>
        <p>
          Как змейка видит арену, принимает решения и набирает очки. Выберите
          способ управления змейкой, чтобы открыть его руководство.
        </p>
      </header>
      <div className="learning-layout">
        <aside className="learning-contents">
          <fieldset className="learning-guide-picker">
            <legend>Способ управления</legend>
            <div className="learning-guide-options">
              {guides.map(([id, label]) => (
                <label key={id}>
                  <input
                    type="radio"
                    name="learning-guide"
                    checked={guide === id}
                    onChange={() => setGuide(id)}
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <nav aria-label="Главы обучения">
            <h2>Содержание</h2>
            <ol>
              {contents.map(([id, title]) => (
                <li key={id}>
                  <a href={`#learning-${id}`}>{title}</a>
                </li>
              ))}
            </ol>
          </nav>
        </aside>
        {guide === 'python' ? (
          <article
            className="learning-article"
            aria-label="Руководство по Python-алгоритму"
          >
            <section id="learning-start">
              <h2>{chapters[0][1]}</h2>
              <TrainingIntro />
              <p>
                В Snake Arena змейкой управляет ваша функция. Перед ходом игра
                вызывает её и ждёт одно направление. Код находится во вкладке
                «Алгоритм». Кнопка «Проверить код» делает один контрольный
                вызов, а «Запустить тест» показывает целый прогон на
                тренировочной карте.
              </p>
              <pre>
                <code>{`def decide(state, get_pos):
    return state["направление_змейки"]`}</code>
              </pre>
              <p>
                Первая строка задаёт имя функции и два её параметра.{' '}
                <code>state</code> содержит данные о змейке и такте.{' '}
                <code>get_pos</code> помогает узнать, что находится в клетке.
                Вторая строка через <code>return</code> возвращает текущее
                направление. Поэтому змейка едет прямо, даже когда перед ней
                стена.
              </p>
            </section>
            <section id="learning-turn">
              <h2>{chapters[1][1]}</h2>
              <ol>
                <li>Игра передаёт функции снимок перед ходом.</li>
                <li>Функция выбирает направление. {directionRule}</li>
                <li>
                  Движок применяет решения всех змеек одновременно и проверяет
                  столкновения.
                </li>
              </ol>
              <p>
                Если змейка движется вправо, на следующем ходу можно продолжить
                вправо, повернуть вверх или вниз. Повернуть сразу влево нельзя.
                Вход в воду без щита занимает два такта. На втором такте движок
                сам завершает шаг, а функция пропускает вызов.
              </p>
            </section>
            <section id="learning-vision">
              <h2>{chapters[2][1]}</h2>
              <p>
                Голова вашей змейки всегда в <code>(0, 0)</code>. Первый
                аргумент <code>get_pos</code> — смещение по горизонтали: вправо
                положительное, влево отрицательное. Второй — по вертикали: вверх
                положительное, вниз отрицательное. Оси привязаны к арене и
                сохраняются при поворотах.
              </p>
              <figure className="learning-figure">
                <table
                  className="learning-grid"
                  aria-label="Клетки вокруг головы змейки"
                >
                  <tbody>
                    <tr>
                      <td>−1, 1</td>
                      <td>0, 1</td>
                      <td className="learning-example-cell">1, 1</td>
                    </tr>
                    <tr>
                      <td>−1, 0</td>
                      <td className="learning-head">0, 0</td>
                      <td className="learning-example-cell">1, 0</td>
                    </tr>
                    <tr>
                      <td>−1, −1</td>
                      <td className="learning-example-cell">0, −1</td>
                      <td>1, −1</td>
                    </tr>
                  </tbody>
                </table>
                <figcaption>
                  Выделены клетка справа <code>get_pos(1, 0)</code>, клетка
                  снизу <code>get_pos(0, -1)</code> и клетка справа сверху{' '}
                  <code>get_pos(1, 1)</code>.
                </figcaption>
              </figure>
              <p>
                Стартовый радиус 2 даёт квадрат 5 × 5 вместе с головой, включая
                диагонали. Каждый сегмент сверх стартовой длины добавляет одну
                клетку к радиусу. В тренировке клетки за границей обзора
                затемнены.
              </p>
              <p>
                Ответ <code>"пусто"</code> означает свободную видимую клетку.{' '}
                <code>"за полем"</code> означает край арены в пределах обзора.{' '}
                <code>"вне поля зрения"</code> означает, что о клетке ничего не
                известно.
              </p>
            </section>
            <section id="learning-state">
              <h2>{chapters[3][1]}</h2>
              <p>
                <code>state</code> — словарь. Значение читается по имени ключа в
                квадратных скобках. Например, <code>state["очки"]</code> в этом
                снимке равно 10.
              </p>
              <pre>
                <code>{`{
    "направление_змейки": "вправо",
    "длина_змейки": 3,
    "такт": 12,
    "осталось_тактов": 88,
    "поле_зрения": 3,
    "очки": 10,
}`}</code>
              </pre>
              <dl className="learning-glossary">
                {stateFields.map(([key, description]) => (
                  <div key={key}>
                    <dt>
                      <code>{key}</code>
                    </dt>
                    <dd>{description}</dd>
                  </div>
                ))}
              </dl>
            </section>
            <section id="learning-strategy">
              <h2>{chapters[4][1]}</h2>
              <ol>
                <li>
                  <strong>Определите возможные повороты.</strong> От текущего
                  направления зависит, какой ход будет разворотом. Исключите
                  его.
                </li>
                <li>
                  <strong>Посмотрите на соседние клетки.</strong> Представьте,
                  что змейка смотрит вправо. Тогда впереди <code>(1, 0)</code>,
                  сверху <code>(0, 1)</code>, снизу <code>(0, -1)</code>. Если
                  справа препятствие, а сверху пусто, можно вернуть{' '}
                  <code>"вверх"</code>.
                </li>
                <li>
                  <strong>Сравните оставшиеся варианты.</strong> Среди свободных
                  ходов можно предпочесть яблоко. Если за ним узкий карман и нет
                  выхода, более просторная клетка может быть лучшим выбором.
                </li>
              </ol>
              <p>
                Снимок показывает положение соперников до хода. Две змейки могут
                одновременно выбрать одну и ту же свободную клетку. Алгоритм
                видит текущую карту, а решения соперников узнаёт только по
                следующему снимку.
              </p>
            </section>
            <section id="learning-arena">
              <h2>{chapters[5][1]}</h2>
              <p>
                Змейка начинает с нуля очков. Когда она завершает шаг на клетку
                с едой, обычное яблоко приносит <strong>10 очков</strong>,
                золотое — <strong>30</strong>. Оба добавляют один сегмент. Так,
                после обычного и золотого яблока счёт будет 40.
              </p>
              <dl className="learning-glossary">
                <div>
                  <dt>Столкновения</dt>
                  <dd>
                    Выход за край или столкновение с занятым сегментом губит
                    змейку даже со щитом. Если головы идут в одну клетку или
                    меняются клетками, погибают обе змейки. На полном шаге без
                    роста хвост освобождает клетку.
                  </dd>
                </div>
                <div>
                  <dt>Вода</dt>
                  <dd>
                    Первый такт начинает вход в водную клетку, второй его
                    завершает. Шаг из воды на сухую клетку занимает один такт.
                  </dd>
                </div>
                <div>
                  <dt>Яд и щит</dt>
                  <dd>
                    Яд сокращает тело на сегмент. При длине два сегмента змейка
                    погибает. Щит действует 10 тактов, снимает замедление в воде
                    и расходуется на один яд или один блок препятствия.
                  </dd>
                </div>
              </dl>
            </section>
            <section id="learning-errors">
              <h2>{chapters[6][1]}</h2>
              <dl className="learning-glossary">
                <div>
                  <dt>Проверка пройдена, змейка погибла</dt>
                  <dd>
                    Проверка делает один контрольный вызов. Причину гибели в
                    прогоне можно увидеть на шкале тактов: посмотрите на клетку
                    назначения и положение соперников перед столкновением.
                  </dd>
                </div>
                <div>
                  <dt>Змейка не повернула</dt>
                  <dd>
                    Проверьте, не пыталась ли она развернуться или завершала ли
                    водный шаг. Если код сообщил об ошибке, движок использует
                    предыдущее направление.
                  </dd>
                </div>
                <div>
                  <dt>Ошибка имени или ключа</dt>
                  <dd>
                    Сверьте имя функции, имя переменной и написание ключа со
                    справочником. Если рядом с ошибкой указана строка, начните с
                    неё.
                  </dd>
                </div>
                <div>
                  <dt>Ошибка результата</dt>
                  <dd>
                    {directionRule} Строки пишутся со строчной буквы, без
                    дополнительных пробелов.
                  </dd>
                </div>
              </dl>
            </section>
            <section id="learning-reference">
              <h2>{chapters[7][1]}</h2>
              <p>
                <code>decide(state, get_pos)</code> выбирает ход.{' '}
                {directionRule} <code>get_pos(x, y)</code> принимает два целых
                смещения и возвращает строку:
              </p>
              <dl className="learning-glossary">
                {cells.map(([names, description]) => (
                  <div key={names}>
                    <dt>{names.toLowerCase()}</dt>
                    <dd>{description}</dd>
                  </div>
                ))}
              </dl>
              <p>
                Поля словаря собраны в разделе{' '}
                <a href="#learning-state">«Данные о змейке»</a>. Максимальный
                размер исходника — 8000 байт. При проверке кода на исполнение
                отводится 100 мс после запуска и изоляции процесса. Доступны
                модули <code>collections</code>, <code>collections.abc</code>,{' '}
                <code>functools</code>, <code>heapq</code>,{' '}
                <code>itertools</code>, <code>math</code>, <code>operator</code>{' '}
                и <code>random</code>.
              </p>
            </section>
          </article>
        ) : (
          <article
            className="learning-article"
            aria-label={
              guide === 'blocks'
                ? 'Руководство по блокам'
                : 'Руководство по нейросетям'
            }
          >
            {otherChapters.map(({ id, title, content }) => (
              <section key={id} id={`learning-${id}`}>
                <h2>{title}</h2>
                {content}
              </section>
            ))}
          </article>
        )}
      </div>
    </main>
  )
}
