import { useId, useState, type ReactNode } from 'react'
import { NeuralHelp } from '../neural/NeuralGuide'
import AlgorithmRules from '../training/AlgorithmRules'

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
                <AlgorithmRules />
              </details>
              <details className="lobby-guide-section">
                <summary>Нейросети</summary>
                <NeuralHelp />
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
        На шаге «Раунды» укажите число раундов и систему зачёта. Откройте
        «Индивидуальные настройки раундов», чтобы заменить карту или изменить
        количество яблок в строке. Чтобы повторить настройки, отметьте нужные
        строки и нажмите «Скопировать» у раунда-образца.
      </p>
      <p>
        Организатор выбирает карту, вместимость, способы управления, лимит
        тактов и расписание раундов. Войдите как команда, найдите матч в списке
        и подключитесь, пока есть свободное место.
      </p>
      <p>
        Во время подготовки откройте вкладку «Алгоритм». Соберите правила в
        «Блоках», напишите функцию <code>decide(state, get_pos)</code> в Python
        или загрузите модель <code>.onnx</code> в разделе «Нейросеть». В блоках
        доступны до 12 правил с 1–3 условиями в каждом. Выберите один из
        способов, разрешённых организатором, и проверьте стратегию на тестовом
        поле.
      </p>
      <p>
        Для Python и блоков нажмите «Отправить алгоритм». На вкладке «Версии»
        можно нажать «Выбрать для матча». Для нейросети кнопка «Использовать в
        матче» отправляет модель и сразу выбирает новую версию. Если явного
        выбора нет, используется самая свежая допустимая отправка.
      </p>
      <p>
        После подготовки игра начнётся автоматически, если допущены хотя бы две
        команды. Команда без допустимой версии пропускает этот раунд. При
        нехватке допущенных команд раунд не состоится. Если в расписании есть
        следующий раунд, после перерыва начнётся новая подготовка. При нулевом
        перерыве она начинается сразу, если организатор не назначил паузу.
      </p>
      <p>
        На вкладке «Настройки раундов» организатор выбирает номер раунда и
        меняет карту и яблоки. До начала подготовки можно также изменить её
        длительность, лимит и длительность такта, будущий перерыв.
      </p>
      <p>
        В панели «Управление турниром» продлите подготовку или перерыв на 5 или
        10 минут. Для другого значения откройте «Другое время». В перерыве можно
        задать остаток или поставить таймер на паузу без ограничения времени.
        Чтобы остановиться даже при нулевом перерыве, заранее отметьте «Пауза
        после раунда». Кнопка «Продолжить» возобновит отсчёт с сохранённого
        времени, а «Следующий раунд» сразу запустит подготовку.
      </p>
    </>
  )
}

export function RulesTabs() {
  return (
    <GuideTabs
      label="Разделы правил"
      tabs={[
        { id: 'game', label: 'Правила игры', content: <AlgorithmRules /> },
        { id: 'neural', label: 'Нейросети', content: <NeuralHelp /> },
      ]}
    />
  )
}

export function GuideTabs({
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
