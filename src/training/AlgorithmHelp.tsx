const stateFields = [
  ['направление_змейки', 'str', 'Текущее направление.'],
  ['длина_змейки', 'int', 'Число сегментов, включая голову.'],
  ['такт', 'int', 'Номер текущего такта, начиная с нуля.'],
  ['осталось_тактов', 'int', 'Число тактов до лимита, включая предстоящий.'],
  ['поле_зрения', 'int', 'Радиус обзора от головы в клетках.'],
  ['очки', 'int', 'Счёт к началу такта.'],
] as const

export default function AlgorithmHelp() {
  return (
    <div className="algorithm-documentation">
      <section>
        <h3>Шаблон функции</h3>
        <pre>
          <code>{`def decide(state, get_pos):
    # Здесь выбираем направление.
    ...`}</code>
        </pre>
        <p>Игра вызывает эту функцию, когда змейке нужно выбрать ход.</p>
      </section>
      <section>
        <h3>
          Описание функции <code>decide</code>
        </h3>
        <div className="algorithm-signature-details">
          <div className="algorithm-signature-card">
            <h4>Аргументы</h4>
            <p>
              <code>state</code> — словарь (<code>dict</code>) с данными о
              змейке и текущем такте.
            </p>
            <p>
              <code>get_pos</code> — функция, которая принимает две
              целочисленные координаты (<code>int</code>) и возвращает то, что
              находится в клетке (<code>str</code>). Например,{' '}
              <code>get_pos(1, 0)</code> проверяет клетку справа от головы.
            </p>
          </div>
          <div className="algorithm-signature-card">
            <h4>Что должна вернуть функция</h4>
            <p>
              Строку (<code>str</code>) с направлением: <code>"вверх"</code>,{' '}
              <code>"вниз"</code>, <code>"влево"</code> или{' '}
              <code>"вправо"</code>. В шаблоне замените <code>...</code> на{' '}
              <code>return</code> с нужным направлением.
            </p>
          </div>
        </div>
      </section>
      <section>
        <h3>Поля state</h3>
        <table>
          <thead>
            <tr>
              <th scope="col">Ключ</th>
              <th scope="col">Тип</th>
              <th scope="col">Значение</th>
            </tr>
          </thead>
          <tbody>
            {stateFields.map(([key, type, description]) => (
              <tr key={key}>
                <th scope="row">
                  <code>{key}</code>
                </th>
                <td>
                  <code>{type}</code>
                </td>
                <td>{description}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p>
          Пример снимка на такте 12. Змейка съела одно обычное яблоко и движется
          вправо.
        </p>
        <pre>
          <code>{`state = {
    "направление_змейки": "вправо",
    "длина_змейки": 3,
    "такт": 12,
    "осталось_тактов": 88,
    "поле_зрения": 3,
    "очки": 10,
}`}</code>
        </pre>
      </section>
      <section>
        <h3>
          Как читать клетки. Функция <code>get_pos</code>.
        </h3>
        <p>
          В <code>get_pos(x, y)</code> координаты отсчитываются{' '}
          <strong>от головы</strong> <code>(0, 0)</code>. Ось <code>x</code>{' '}
          направлена вправо, <code>y</code> — вверх{' '}
          <em>независимо от направления змейки</em>. Радиус 2 означает квадрат 5
          × 5. Каждый сегмент сверх стартовой длины добавляет клетку к радиусу.
        </p>
        <ul>
          <li>
            <code>get_pos(0, 0)</code> вернёт <code>"своя голова"</code>.
          </li>
          <li>
            <code>get_pos(1, 1)</code> проверит клетку справа сверху.
          </li>
          <li>
            <code>get_pos(3, 0)</code> при радиусе 2 вернёт{' '}
            <code>"вне поля зрения"</code>.
          </li>
        </ul>
        <p>
          Возможные ответы: <code>"пусто"</code>, <code>"своя голова"</code>,
          <code>"своё тело"</code>, <code>"соперник"</code>,{' '}
          <code>"яблоко"</code>, <code>"золотое яблоко"</code>,{' '}
          <code>"препятствие"</code>, <code>"вода"</code>, <code>"яд"</code> и{' '}
          <code>"щит"</code>. Для позиции в пределах радиуса{' '}
          <u>за краем арены</u> ответ — <code>"за полем"</code>, за пределами
          радиуса —<code>"вне поля зрения"</code>.
        </p>
      </section>
      <section>
        <h3>Пример алгоритма</h3>
        <p>
          Если сверху яблоко и змейка не движется вниз, она поворачивает вверх.
          В остальных случаях едет прямо.
        </p>
        <pre>
          <code>{`def decide(state, get_pos):
    direction = state["направление_змейки"]
    if direction != "вниз" and get_pos(0, 1) == "яблоко":
        return "вверх"
    return direction`}</code>
        </pre>
      </section>
      <section>
        <h3>Ограничения</h3>
        <p>
          Размер исходника — до 8000 байт в UTF-8. Контрольная проверка
          ограничена 100 мс после запуска исполнителя. В игре змейка сохраняет
          направление, пока вычисляется ответ. Ручной шаг теста ждёт ответа.
        </p>
        <p>
          Доступны <code>collections</code>, <code>collections.abc</code>,{' '}
          <code>functools</code>, <code>heapq</code>, <code>itertools</code>,{' '}
          <code>math</code>, <code>operator</code> и <code>random</code>. Лимит
          адресного пространства — 96 МиБ. Файлы и сеть недоступны, вывод{' '}
          <code>print</code> подавляется.
        </p>
      </section>
    </div>
  )
}
