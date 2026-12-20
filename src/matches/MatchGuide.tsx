import { useId, useState } from 'react'
import modelGuide from '../../docs/contracts/neural-model.md?url'
import playerGuide from '../assets/snake-arena-neural-guide.docx?url'

type Guide = 'rules' | 'docs'

export default function MatchGuide({
  section,
  onBack,
}: {
  section: Guide
  onBack: () => void
}) {
  return (
    <section className="match-guide">
      <h2>{section === 'rules' ? 'Правила игры' : 'Документация'}</h2>
      {section === 'rules' ? (
        <RulesTabs />
      ) : (
        <>
          <p>
            Организатор выбирает карту и вместимость. Найдите матч в списке и
            подключитесь, пока есть свободное место.
          </p>
          <p>
            Организатор задаёт время на написание кода в минутах. Во время
            подготовки откройте редактор и напишите функцию
            <code> decide(state, memory)</code>. В редакторе можно проверить
            код, открыть справку по полям и запустить тестовый матч.
          </p>
          <p>
            Отправьте версию и нажмите «Выбрать для матча». После окончания
            подготовки игра начнётся автоматически. Если выбор не сделан,
            используется самая свежая отправка. Команда без отправки пропускает
            матч.
          </p>
        </>
      )}
      <button className="match-button" onClick={onBack}>
        ← В лобби
      </button>
    </section>
  )
}

const ruleTabs = [
  { id: 'game', label: 'Правила игры' },
  { id: 'neural', label: 'Нейросети' },
] as const

export function RulesTabs() {
  const [active, setActive] = useState<(typeof ruleTabs)[number]['id']>('game')
  const id = useId()
  return (
    <div className="rules-tabs">
      <div
        className="rules-tab-list"
        role="tablist"
        aria-label="Разделы правил"
      >
        {ruleTabs.map((tab, index) => (
          <button
            type="button"
            className="match-button"
            key={tab.id}
            id={`${id}-tab-${tab.id}`}
            role="tab"
            aria-selected={active === tab.id}
            aria-controls={`${id}-panel-${tab.id}`}
            tabIndex={active === tab.id ? 0 : -1}
            onClick={() => setActive(tab.id)}
            onKeyDown={(event) => {
              const next =
                event.key === 'Home'
                  ? 0
                  : event.key === 'End'
                    ? ruleTabs.length - 1
                    : event.key === 'ArrowLeft'
                      ? (index - 1 + ruleTabs.length) % ruleTabs.length
                      : event.key === 'ArrowRight'
                        ? (index + 1) % ruleTabs.length
                        : undefined
              if (next === undefined) return
              event.preventDefault()
              const nextId = ruleTabs[next].id
              setActive(nextId)
              document.getElementById(`${id}-tab-${nextId}`)?.focus()
            }}
          >
            {tab.label}
          </button>
        ))}
      </div>
      {ruleTabs.map((tab) => (
        <section
          key={tab.id}
          role="tabpanel"
          id={`${id}-panel-${tab.id}`}
          aria-labelledby={`${id}-tab-${tab.id}`}
          hidden={active !== tab.id}
          tabIndex={0}
          className="rules-tab-panel"
        >
          {tab.id === 'game' ? <MatchRules /> : <NeuralRules />}
        </section>
      ))}
    </div>
  )
}

function NeuralRules() {
  return (
    <>
      <p>
        В матч можно загрузить обученную модель в формате <code>.snakeai</code>{' '}
        размером до 512 КиБ. На каждом такте модель получает 48 признаков карты
        и оценивает четыре направления движения.
      </p>
      <h3>Как отправить модель</h3>
      <ol>
        <li>
          Войдите как команда и присоединитесь к матчу, в котором разрешены
          нейросети.
        </li>
        <li>
          Во время подготовки откройте «Алгоритм → Нейросеть» и загрузите файл.
        </li>
        <li>
          Нажмите «Проверить модель» и при желании запустите её на тестовой
          карте.
        </li>
        <li>
          Нажмите «Использовать в матче» и дождитесь подтверждения о готовой
          версии.
        </li>
      </ol>
      <p>
        ZIP-чекпоинт используйте для продолжения обучения. Для загрузки в игру
        экспортируйте его в <code>.snakeai</code>.
      </p>
      <div className="match-actions">
        <a
          className="match-button is-primary"
          href={playerGuide}
          download="snake-arena-neural-guide.docx"
        >
          Скачать руководство Word
        </a>
        <a
          className="match-button"
          href={modelGuide}
          download="snake-arena-neural-model.md"
        >
          Спецификация формата
        </a>
      </div>
    </>
  )
}

export function MatchRules() {
  return (
    <>
      <p>
        На одной клетчатой карте соревнуются змейки команд. Змейками управляют
        алгоритмы, а команды наблюдают за игрой.
      </p>
      <p>
        Все змейки ходят одновременно. Столкновение с границей, препятствием,
        телом или головой змейки смертельно. При общей цели или обмене клетками
        голов погибают обе змейки.
      </p>
      <p>
        Обычная еда прибавляет 10 очков, золотая — 30. Обе увеличивают длину на
        одну клетку. Яд укорачивает змейку на одну клетку. Для змейки длиной в
        две клетки яд смертелен без щита. В воде шаг занимает два такта. Щит
        действует 10 тактов, защищает от замедления и поглощает один яд.
      </p>
      <p>
        В Survival единственная выжившая змейка побеждает сразу. По лимиту
        тактов выигрывает выжившая команда с наибольшим счётом. При равенстве
        возможна ничья. Если погибли все, победителя нет. В Score Attack раунд
        длится до лимита тактов или гибели всех. Побеждает лидер по очкам, даже
        если он выбыл. При равном счёте лидеры делят победу.
      </p>
    </>
  )
}
