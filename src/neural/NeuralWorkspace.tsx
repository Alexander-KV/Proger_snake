import { useEffect, useId, useRef, useState } from 'react'
import modelGuide from '../../docs/contracts/neural-model.md?url'
import type { AlgorithmIssue } from '../training/api'
import './neural.css'

type Model = {
  id: number
  name: string
  architecture: number[]
  size_bytes: number
}

type ModelCheck = {
  ok: boolean
  direction: string | null
  elapsed_ms: number | null
  error: AlgorithmIssue | null
}

type MatchActions = {
  selectedModelId: number | undefined
  canSubmit: boolean
  submitError: string
  onSubmit: (id: number) => Promise<boolean>
  training: boolean
  onTraining: () => void
}

const fileLimit = 512 * 1024

async function request<T>(
  teamId: number,
  path = '',
  options?: RequestInit,
): Promise<T> {
  const headers = new Headers(options?.headers)
  headers.set('X-Snake-Team-ID', String(teamId))
  const response = await fetch('/api/neural/models' + path, {
    ...options,
    headers,
  })
  if (response.status === 204) return undefined as T
  const data = await response.json().catch(() => null)
  if (!response.ok)
    throw new Error(
      typeof data?.detail === 'string'
        ? data.detail
        : 'Не удалось выполнить запрос к библиотеке моделей.',
    )
  return data as T
}

function describeError(failure: unknown) {
  return failure instanceof Error ? failure.message : 'Действие недоступно.'
}

export default function NeuralWorkspace({
  teamId,
  modelId,
  onChoose,
  match,
}: {
  teamId: number
  modelId: number | undefined
  onChoose: (id: number | undefined) => void
  match?: MatchActions
}) {
  const [models, setModels] = useState<Model[]>()
  const [retry, setRetry] = useState(0)
  const [busy, setBusy] = useState(false)
  const [libraryError, setLibraryError] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [checked, setChecked] = useState<{ id: number; result: ModelCheck }>()
  const fileInputId = useId()
  const listRequest = useRef<AbortController>(null)
  const model = models?.find((item) => item.id === modelId)
  const check = checked?.id === modelId ? checked?.result : undefined

  useEffect(() => {
    const controller = new AbortController()
    listRequest.current = controller
    request<Model[]>(teamId, '', { signal: controller.signal })
      .then((items) => {
        if (!controller.signal.aborted) setModels(items)
      })
      .catch((failure) => {
        if (!controller.signal.aborted) setLibraryError(describeError(failure))
      })
    return () => controller.abort()
  }, [retry, teamId])

  function reloadModels() {
    listRequest.current?.abort()
    setLibraryError('')
    setRetry((value) => value + 1)
  }

  async function perform(action: () => Promise<void>) {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await action()
    } catch (failure) {
      setError(describeError(failure))
    } finally {
      setBusy(false)
    }
  }

  function upload(file: File | undefined) {
    if (!file || busy) return
    void perform(async () => {
      if (!file.name.toLowerCase().endsWith('.snakeai'))
        throw new Error('Выберите файл с расширением .snakeai.')
      if (file.size > fileLimit)
        throw new Error('Максимальный размер файла — 512 КиБ.')
      const saved = await request<Model>(teamId, '', {
        method: 'POST',
        body: file,
      })
      reloadModels()
      setModels((previous) => [saved, ...(previous ?? [])])
      onChoose(saved.id)
      setChecked(undefined)
      setNotice(
        match
          ? 'Модель загружена. Нажмите «Использовать в матче», чтобы отправить её на раунд.'
          : 'Модель загружена и выбрана для тренировки.',
      )
    })
  }

  return (
    <div className="neural-workspace">
      <div
        className="neural-upload"
        onDragOver={(event) => {
          event.preventDefault()
          event.dataTransfer.dropEffect = busy ? 'none' : 'copy'
        }}
        onDrop={(event) => {
          event.preventDefault()
          upload(event.dataTransfer.files[0])
        }}
      >
        <p id={fileInputId + '-hint'}>
          Выберите или перетащите файл .snakeai размером до 512 КиБ.
        </p>
        <input
          id={fileInputId}
          type="file"
          accept=".snakeai"
          className="sr-only neural-file-input"
          disabled={busy}
          aria-describedby={fileInputId + '-hint'}
          onChange={(event) => {
            upload(event.target.files?.[0])
            event.target.value = ''
          }}
        />
        <label
          className="match-button is-primary neural-file-label"
          htmlFor={fileInputId}
        >
          Выбрать файл
        </label>
      </div>
      {!models && !libraryError && <p role="status">Загружаем библиотеку…</p>}
      {libraryError && (
        <div className="neural-library-error">
          <p className="match-error" role="alert">
            {libraryError}
          </p>
          <button type="button" className="match-button" onClick={reloadModels}>
            Повторить загрузку списка
          </button>
        </div>
      )}
      {!!models?.length && (
        <label className="neural-model-choice">
          Мои модели
          <select
            value={model?.id ?? ''}
            disabled={busy}
            onChange={(event) => {
              onChoose(
                event.target.value ? Number(event.target.value) : undefined,
              )
              setNotice('')
              setError('')
              setChecked(undefined)
            }}
          >
            <option value="">Выберите модель</option>
            {models.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {model && (
        <div className="neural-model-details" key={model.id}>
          <p>
            Архитектура {model.architecture.join(' → ')} ·{' '}
            {(model.size_bytes / 1024).toFixed(1)} КиБ
          </p>
          <div className="match-actions">
            <button
              type="button"
              className="match-button"
              disabled={busy}
              onClick={() =>
                void perform(async () => {
                  setChecked(undefined)
                  const result = await request<ModelCheck>(
                    teamId,
                    `/${model.id}/validate`,
                    { method: 'POST' },
                  )
                  setChecked({ id: model.id, result })
                })
              }
            >
              Проверить модель
            </button>
            {match && (
              <>
                <button
                  type="button"
                  className="match-button"
                  aria-expanded={match.training}
                  onClick={match.onTraining}
                >
                  {match.training
                    ? 'Закрыть тестовую карту'
                    : 'Открыть тестовую карту'}
                </button>
                <button
                  type="button"
                  className="match-button is-primary"
                  disabled={
                    busy ||
                    !match.canSubmit ||
                    match.selectedModelId === model.id
                  }
                  onClick={() =>
                    void perform(async () => {
                      await request<Model>(teamId, `/${model.id}`)
                      if (await match.onSubmit(model.id))
                        setNotice('Модель выбрана для матча.')
                    })
                  }
                >
                  {match.selectedModelId === model.id
                    ? 'Модель выбрана для матча'
                    : 'Использовать в матче'}
                </button>
              </>
            )}
          </div>
          {!match && (
            <p className="match-muted">
              Запустите тест на карте. Если тест уже идёт, перезапустите его с
              выбранной моделью.
            </p>
          )}
          {match?.selectedModelId !== model.id && (
            <button
              type="button"
              className="match-link neural-remove"
              disabled={busy}
              onClick={() =>
                void perform(async () => {
                  await request(teamId, `/${model.id}`, { method: 'DELETE' })
                  reloadModels()
                  setModels((previous) =>
                    previous?.filter((item) => item.id !== model.id),
                  )
                  onChoose(undefined)
                  setChecked(undefined)
                  setNotice('Модель удалена.')
                })
              }
            >
              Удалить из библиотеки
            </button>
          )}
        </div>
      )}
      {busy && <p role="status">Выполняем запрос…</p>}
      {notice && <p role="status">{notice}</p>}
      {(error || match?.submitError) && (
        <p className="match-error" role="alert">
          {error || match?.submitError}
        </p>
      )}
      {check?.error && (
        <p className="match-error" role="alert">
          {check.error.message}
        </p>
      )}
      {check?.ok && (
        <p role="status">
          Модель рассчитала допустимый ход {check.direction}
          {check.elapsed_ms === null
            ? '.'
            : ` за ${check.elapsed_ms.toLocaleString('ru-RU')} мс.`}
        </p>
      )}
      <details>
        <summary>Как подготовить модель</summary>
        <p>
          Обучите политику на признаках Snake Arena и экспортируйте веса трёх
          слоёв в .snakeai. Используйте спецификацию и экспортёр проекта.
        </p>
        <a
          className="match-link"
          href={modelGuide}
          download="snake-arena-neural-model.md"
        >
          Скачать спецификацию модели
        </a>
      </details>
    </div>
  )
}
