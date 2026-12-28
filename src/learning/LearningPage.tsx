import { useState } from 'react'
import { MatchBackButton } from '../matches/MatchPageHeader'
import {
  blocksChapters,
  neuralObservationChapter,
  neuralPaths,
} from './controllerGuides'
import { gameChapters } from './TrainingIntro'
import './learning.css'

const guides = [
  ['python', 'Python'],
  ['blocks', 'Блоки'],
  ['neural', 'Нейросеть'],
] as const

const pythonChapters = [
  ['vision', 'Как проверить клетку в Python'],
  ['state', 'Что известно о змейке'],
  ['start', 'Как устроена функция'],
  ['strategy', 'Как функция выбирает поворот'],
  ['errors', 'Проверка кода и ошибки'],
] as const

const stateFields = [
  ['направление_змейки', 'Строка. Куда змейка сейчас движется.'],
  ['длина_змейки', 'Целое число. Количество сегментов, включая голову.'],
  ['такт', 'Целое число. Сколько тактов уже прошло. До первого хода здесь 0.'],
  [
    'осталось_тактов',
    'Целое число. Сколько тактов ещё можно сыграть до ограничения матча, включая следующий.',
  ],
  [
    'поле_зрения',
    'Целое число. На сколько клеток от головы простирается обзор.',
  ],
  ['очки', 'Целое число. Уже начисленные очки.'],
] as const

export default function LearningPage({
  onMenu,
  headingRef,
}: {
  onMenu: () => void
  headingRef: React.Ref<HTMLHeadingElement>
}) {
  const [guide, setGuide] = useState<(typeof guides)[number][0]>('python')
  const [neuralPath, setNeuralPath] = useState<'beginner' | 'advanced'>(
    'beginner',
  )
  const otherChapters =
    guide === 'blocks'
      ? blocksChapters
      : [neuralObservationChapter, ...neuralPaths[neuralPath].chapters]
  const guideContents =
    guide === 'python'
      ? pythonChapters
      : otherChapters.map(({ id, title }) => [id, title] as const)
  const gameContents = gameChapters.map(({ id, title }) => [id, title] as const)
  const contents = [...gameContents, ...guideContents]

  return (
    <main id="main" className="learning-page">
      <MatchBackButton onBack={onMenu} />
      <header className="learning-intro">
        <h1 ref={headingRef} tabIndex={-1}>
          Обучение
        </h1>
        <p>
          Сначала разберёмся, как устроена игра. Затем посмотрим, как змейка
          выбирает ход с помощью Python, блоков или нейросети.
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
                    onChange={() => {
                      setGuide(id)
                      if (id === 'neural')
                        document
                          .getElementById('learning-article')
                          ?.scrollIntoView()
                    }}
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
                  <a
                    href={`#learning-${id}`}
                    onClick={(event) => {
                      const chapter = document.getElementById(`learning-${id}`)
                      if (!chapter) return
                      event.preventDefault()
                      chapter.focus({ preventScroll: true })
                      chapter.scrollIntoView()
                    }}
                  >
                    {title}
                  </a>
                </li>
              ))}
            </ol>
          </nav>
        </aside>
        <article className="learning-article" id="learning-article">
          {guide === 'neural' && (
            <div className="learning-neural-navigation">
              <fieldset className="learning-path-picker">
                <legend>Выберите руководство</legend>
                {(['beginner', 'advanced'] as const).map((id) => (
                  <label key={id}>
                    <input
                      type="radio"
                      name="neural-learning-path"
                      checked={neuralPath === id}
                      onChange={() => setNeuralPath(id)}
                    />
                    <span className="learning-path-choice">
                      <strong>{neuralPaths[id].label}</strong>
                      <span>{neuralPaths[id].description}</span>
                    </span>
                  </label>
                ))}
              </fieldset>
            </div>
          )}
          {gameChapters.map(({ id, title, content }) => (
            <section key={id} id={`learning-${id}`} tabIndex={-1}>
              <h2>{title}</h2>
              {content}
            </section>
          ))}
          {guide === 'python' ? (
            <>
              <section id="learning-vision" tabIndex={-1}>
                <h2>{pythonChapters[0][1]}</h2>
                <p>
                  Чтобы спросить, что находится в клетке, код вызывает помощника{' '}
                  <code>get_pos(x, y)</code>. Числа <code>x</code> и{' '}
                  <code>y</code> — это координаты клетки относительно головы.
                  Голова всегда находится в точке <code>(0, 0)</code>. Первое
                  число отсчитывает клетки вправо или влево, второе — вверх или
                  вниз. Влево и вниз идут отрицательные числа. Направления на
                  схеме остаются теми же, даже если змейка повернулась.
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
                  Если в клетке справа яблоко, <code>get_pos(1, 0)</code> вернёт
                  текст <code>"яблоко"</code>. Для свободной клетки ответ будет{' '}
                  <code>"пусто"</code>. Если смещение выходит за границу обзора,
                  ответ будет <code>"вне поля зрения"</code>. Если точка в
                  пределах обзора, но там уже кончилась карта, ответ будет{' '}
                  <code>"за полем"</code>.
                </p>
              </section>
              <section id="learning-state" tabIndex={-1}>
                <h2>{pythonChapters[1][1]}</h2>
                <p>
                  Перед выбором хода игра передаёт коду <code>state</code> —
                  сведения о змейке на данный момент. Они собраны в словаре: у
                  каждого значения есть имя, которое называют ключом. Например,{' '}
                  <code>state["очки"]</code> читает значение по ключу{' '}
                  <code>"очки"</code>.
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
              <section id="learning-start" tabIndex={-1}>
                <h2>{pythonChapters[2][1]}</h2>
                <p>
                  Функция — это часть кода, которую можно запустить по имени.
                  Игра ищет функцию <code>decide</code>. Когда змейке нужно
                  выбрать ход, игра запускает эту функцию и передаёт ей два
                  параметра: словарь <code>state</code> и помощника{' '}
                  <code>get_pos</code>.
                </p>
                <pre>
                  <code>{`def decide(state, get_pos):
    return state["направление_змейки"]`}</code>
                </pre>
                <p>
                  Первая строка объявляет функцию и её параметры. Во второй
                  строке <code>return</code> отправляет ответ игре. Этот код
                  читает текущее направление и возвращает его, поэтому змейка
                  продолжает двигаться прямо. Если впереди стена, она врежется:
                  этот пример ещё не проверяет поле.
                </p>
                <p>
                  Ответ всегда один: <code>"вверх"</code>, <code>"вниз"</code>,{' '}
                  <code>"влево"</code> или <code>"вправо"</code>. Кавычки в
                  Python обозначают строку, то есть текстовое значение.
                </p>
              </section>
              <section id="learning-strategy" tabIndex={-1}>
                <h2>{pythonChapters[3][1]}</h2>
                <p>
                  Допустим, змейка ползёт вправо. Справа препятствие, а сверху
                  пустая клетка. Сначала код проверяет, что змейка действительно
                  движется вправо. Тогда клетка <code>(1, 0)</code> перед ней, а
                  движение вверх — разрешённый поворот.
                </p>
                <pre>
                  <code>{`def decide(state, get_pos):
    direction = state["направление_змейки"]
    if direction == "вправо":
        if get_pos(1, 0) == "препятствие" and get_pos(0, 1) == "пусто":
            return "вверх"
    return direction`}</code>
                </pre>
                <p>
                  В первой строке внутри функции текущее направление получает
                  короткое имя <code>direction</code>. Первое <code>if</code>{' '}
                  проверяет направление. Если змейка движется вправо, второе{' '}
                  <code>if</code> проверяет две клетки. Знак <code>==</code>{' '}
                  сравнивает значения, а <code>and</code> требует, чтобы обе
                  проверки клеток были верны. Если они прошли, функция отдаёт
                  ответ <code>"вверх"</code>. В остальных случаях она возвращает
                  прежнее направление.
                </p>
                <p>
                  Это правило решает один случай. Если впереди край поля или
                  сверху находится чужая змейка, код продолжит прямо.
                  Полноценный алгоритм отдельно оценивает такие ситуации.
                </p>
              </section>
              <section id="learning-errors" tabIndex={-1}>
                <h2>{pythonChapters[4][1]}</h2>
                <p>
                  «Проверить код» вызывает функцию один раз на примере
                  состояния. Так можно заметить ошибку в коде или ответ
                  недопустимого формата. Чтобы узнать, как змейка будет вести
                  себя на протяжении матча, нужен тестовый прогон.
                </p>
                <p>
                  Если змейка погибла без ошибки кода, в повторе полезно
                  сравнить два соседних такта. На первом видно, что знал
                  алгоритм, на втором — куда пошли змейки и почему произошла
                  авария. Если проверка показывает номер строки, начните поиск
                  ошибки с неё. Точные имена полей и допустимые ответы есть в
                  «Справке» рядом с редактором.
                </p>
              </section>
            </>
          ) : (
            otherChapters.map(({ id, title, content }) => (
              <section key={id} id={`learning-${id}`} tabIndex={-1}>
                <h2>{title}</h2>
                {content}
              </section>
            ))
          )}
        </article>
      </div>
    </main>
  )
}
