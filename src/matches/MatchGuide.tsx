import { useId, useState, type ReactNode } from 'react'
import modelGuide from '../../docs/contracts/neural-model.md?url'
import playerGuide from '../assets/snake-arena-neural-guide.docx?url'

export default function MatchGuide() {
  return (
    <GuideTabs
      label="Разделы справки"
      lobby
      tabs={[
        {
          id: 'rules',
          label: 'Правила игры',
          content: (
            <>
              <details className="lobby-guide-section" open>
                <summary>Общее</summary>
                <MatchRules />
              </details>
              <details className="lobby-guide-section">
                <summary>Нейросети</summary>
                <NeuralRules />
              </details>
            </>
          ),
        },
        { id: 'docs', label: 'Документация', content: <MatchDocumentation /> },
      ]}
    />
  )
}

function MatchDocumentation() {
  return (
    <>
      <p>
        Организатор выбирает карту и вместимость. Найдите матч в списке и
        подключитесь, пока есть свободное место.
      </p>
      <p>
        Организатор задаёт время на написание кода в минутах. Во время
        подготовки откройте редактор и напишите функцию
        <code> decide(state, memory)</code>. В редакторе можно проверить код,
        открыть справку по полям и запустить тестовый матч.
      </p>
      <p>
        Отправьте версию и нажмите «Выбрать для матча». После окончания
        подготовки игра начнётся автоматически. Если выбор не сделан,
        используется самая свежая отправка. Команда без отправки пропускает
        матч.
      </p>
    </>
  )
}

export function RulesTabs() {
  return (
    <GuideTabs
      label="Разделы правил"
      tabs={[
        { id: 'game', label: 'Правила игры', content: <MatchRules /> },
        { id: 'neural', label: 'Нейросети', content: <NeuralRules /> },
      ]}
    />
  )
}

function GuideTabs({
  label,
  lobby = false,
  tabs,
}: {
  label: string
  lobby?: boolean
  tabs: [
    { id: string; label: string; content: ReactNode },
    ...{ id: string; label: string; content: ReactNode }[],
  ]
}) {
  const [active, setActive] = useState(tabs[0].id)
  const id = useId()
  return (
    <div className="rules-tabs">
      <div
        className={lobby ? 'preparation-tabs' : 'rules-tab-list'}
        role="tablist"
        aria-label={label}
      >
        {tabs.map((tab, index) => (
          <button
            type="button"
            className={lobby ? undefined : 'match-button'}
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
                    ? tabs.length - 1
                    : event.key === 'ArrowLeft'
                      ? (index - 1 + tabs.length) % tabs.length
                      : event.key === 'ArrowRight'
                        ? (index + 1) % tabs.length
                        : undefined
              if (next === undefined) return
              event.preventDefault()
              const nextId = tabs[next].id
              setActive(nextId)
              document.getElementById(`${id}-tab-${nextId}`)?.focus()
            }}
          >
            {tab.label}
          </button>
        ))}
      </div>
      {tabs.map((tab) => (
        <section
          key={tab.id}
          role="tabpanel"
          id={`${id}-panel-${tab.id}`}
          aria-labelledby={`${id}-tab-${tab.id}`}
          hidden={active !== tab.id}
          tabIndex={0}
          className="rules-tab-panel"
        >
          {tab.content}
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
      <div className="match-actions guide-downloads">
        <a
          className="match-link"
          href={playerGuide}
          download="snake-arena-neural-guide.docx"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4" />
          </svg>
          Скачать руководство Word
        </a>
        <a
          className="match-link"
          href={modelGuide}
          download="snake-arena-neural-model.md"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M6 3h8l4 4v14H6zM14 3v5h4M9 12h6m-6 4h6" />
          </svg>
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
        Все змейки ходят одновременно. Столкновение с границей или телом змейки
        смертельно даже со щитом. При общей цели или обмене клетками
        голов погибают обе змейки.
      </p>
      <p>
        Обычная еда прибавляет 10 очков, золотая — 30. Обе увеличивают длину на
        одну клетку. Яд укорачивает змейку на одну клетку. Для змейки длиной в
        две клетки яд смертелен без щита. В воде шаг занимает два такта. Щит
        действует 10 тактов и защищает от замедления в воде. Щит расходуется,
        когда змейка поглощает яд или разрушает один блок препятствия. Без
        щита столкновение с препятствием смертельно.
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
