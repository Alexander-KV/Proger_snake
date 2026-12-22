import { useRef } from 'react'
import ModalDialog from './ModalDialog'
import { useToast, type ToastKind } from './useToast'

const examples = [
  ['success', 'Успех', 'Карта сохранена.'],
  ['info', 'Информация', 'Код открыт в редакторе.'],
  ['warning', 'Предупреждение', 'Скопируйте приглашение вручную.'],
  ['error', 'Ошибка', 'Не удалось сохранить настройки. Попробуйте ещё раз.'],
] satisfies [ToastKind, string, string][]

function PreviewButtons() {
  const notify = useToast()
  return (
    <div
      className="match-actions"
      role="group"
      aria-label="Примеры уведомлений"
    >
      {examples.map(([kind, label, message]) => (
        <button
          key={kind}
          type="button"
          className="match-button"
          onClick={() => notify(message, kind)}
        >
          {label}
        </button>
      ))}
    </div>
  )
}

export default function ToastPreview() {
  const dialog = useRef<HTMLDialogElement>(null)

  return (
    <main className="match-screen">
      <a className="match-link" href="/">
        Вернуться в Snake Arena
      </a>
      <section
        className="match-setup-panel"
        aria-labelledby="toast-preview-title"
      >
        <h2 id="toast-preview-title">Проверка уведомлений</h2>
        <p>Выберите тип уведомления. Карточка появится в левом нижнем углу.</p>
        <PreviewButtons />
        <div className="match-actions">
          <button
            type="button"
            className="match-button is-primary"
            onClick={() => dialog.current?.showModal()}
          >
            Открыть тестовое окно
          </button>
        </div>
      </section>
      <ModalDialog ref={dialog} heading="Проверка поверх окна">
        <p>
          Вызовите уведомление и закройте его крестиком. Окно останется
          открытым.
        </p>
        <PreviewButtons />
      </ModalDialog>
    </main>
  )
}
