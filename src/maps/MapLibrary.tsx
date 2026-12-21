import { useEffect, useRef, useState } from 'react'
import MatchPageHeader, { MatchBackButton } from '../matches/MatchPageHeader'
import { trainingRequest, type PreparedMap } from '../training/api'
import MapEditor from './MapEditor'
import MapPreview, { MapDetails } from './MapPreview'
import './maps.css'

type SavedMap = PreparedMap & { id: number; name: string }

export function MapLibrary({
  capacity,
  onSelect,
  onOpen,
  onCreate,
}: {
  capacity?: number
  onSelect?: (map: SavedMap) => void
  onOpen?: (map: SavedMap) => void
  onCreate?: () => void
}) {
  const [maps, setMaps] = useState<SavedMap[]>()
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [target, setTarget] = useState<SavedMap>()
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  const cancel = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let current = true
    trainingRequest<SavedMap[]>('/maps?preview=true')
      .then((result) => {
        if (current) setMaps(result)
      })
      .catch(() => {
        if (current) setError('Не удалось загрузить карты.')
      })
    return () => {
      current = false
    }
  }, [attempt])

  async function deleteMap() {
    if (!target || deleting) return
    setDeleting(true)
    setDeleteError('')
    try {
      await trainingRequest(`/maps/${target.id}`, { method: 'DELETE' })
      setMaps((previous) => previous?.filter((map) => map.id !== target.id))
      dialog.current?.close()
      list.current?.focus()
    } catch (failure) {
      setDeleteError(
        failure instanceof Error
          ? failure.message
          : 'Не удалось удалить карту.',
      )
    } finally {
      setDeleting(false)
    }
  }

  return (
    <div className="map-library" ref={list} tabIndex={-1}>
      {onCreate && (
        <div className="map-library-header">
          {maps && (
            <p className="map-count">
              Всего карт <strong>{maps.length}</strong>
            </p>
          )}
          <button
            type="button"
            className="match-button is-primary"
            onClick={onCreate}
          >
            Создать карту
          </button>
        </div>
      )}
      {error ? (
        <div role="alert">
          <p>{error}</p>
          <button
            type="button"
            className="match-button"
            onClick={() => {
              setError('')
              setAttempt(attempt + 1)
            }}
          >
            Повторить
          </button>
        </div>
      ) : !maps ? (
        <p role="status" data-screen-pending>
          Загружаем карты…
        </p>
      ) : (
        <>
          {maps.length === 0 && (
            <p className="match-muted map-library-empty">
              Сохранённых карт пока нет.
            </p>
          )}
          <ul className="map-cards">
            {maps.map((map) => {
              const fits = map.arena.snakes.length >= (capacity ?? 2)
              return (
                <li key={map.id} className="map-card">
                  <div className="map-card-preview">
                    <MapPreview arena={map.arena} />
                  </div>
                  <div className="map-card-content">
                    <h3>{map.name}</h3>
                    <MapDetails arena={map.arena} />
                    <div className="map-toolbar">
                      {onSelect ? (
                        <button
                          type="button"
                          className="match-button is-primary"
                          disabled={!fits}
                          onClick={() => onSelect(map)}
                        >
                          {fits ? 'Выбрать' : 'Мало стартовых позиций'}
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            className="match-button map-danger"
                            aria-label={`Удалить карту «${map.name}»`}
                            onClick={() => {
                              setTarget(map)
                              setDeleteError('')
                              dialog.current?.showModal()
                              cancel.current?.focus()
                            }}
                          >
                            Удалить
                          </button>
                          <button
                            type="button"
                            className="match-button is-primary"
                            onClick={() => onOpen?.(map)}
                          >
                            Открыть
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </li>
              )
            })}
          </ul>
        </>
      )}
      {!onSelect && (
        <dialog
          className="auth-dialog"
          ref={dialog}
          aria-labelledby="map-delete-title"
          aria-describedby="map-delete-description"
          onCancel={(event) => {
            if (deleting) event.preventDefault()
          }}
        >
          <h2 id="map-delete-title">Удалить карту?</h2>
          <p id="map-delete-description">
            Карта «{target?.name}» будет удалена из ваших карт.
          </p>
          {deleteError && (
            <p role="alert" className="field-error">
              {deleteError}
            </p>
          )}
          <div className="auth-actions">
            <button
              type="button"
              className="auth-secondary"
              disabled={deleting}
              onClick={() => void deleteMap()}
            >
              {deleting ? 'Удаляем…' : 'Удалить'}
            </button>
            <button
              type="button"
              ref={cancel}
              disabled={deleting}
              onClick={() => dialog.current?.close()}
            >
              Отмена
            </button>
          </div>
        </dialog>
      )}
    </div>
  )
}

export default function MyMaps({ onMenu }: { onMenu: () => void }) {
  const [editor, setEditor] = useState<PreparedMap | 'new'>()
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    heading.current?.focus()
  }, [editor])

  const title =
    editor === 'new'
      ? 'Создание карты'
      : editor
        ? 'Редактирование карты'
        : 'Мои карты'
  return (
    <main id="main" className="match-screen">
      <MatchBackButton
        onBack={editor ? () => setEditor(undefined) : onMenu}
        label={editor ? 'Список карт' : undefined}
      />
      <MatchPageHeader
        title={title}
        headingId="my-maps-title"
        headingRef={heading}
      />
      {editor ? (
        <MapEditor initial={editor === 'new' ? undefined : editor} />
      ) : (
        <section className="match-setup-panel" aria-labelledby="my-maps-title">
          <MapLibrary onOpen={setEditor} onCreate={() => setEditor('new')} />
        </section>
      )}
    </main>
  )
}
