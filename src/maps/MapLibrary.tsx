import type { ReactNode } from 'react'
import ModalDialog from '../components/ModalDialog'
import { closeModal } from '../components/modalMotion'
import { useEffect, useRef, useState } from 'react'
import MatchPageHeader, { MatchBackButton } from '../matches/MatchPageHeader'
import { snakeLimit, trainingRequest, type PreparedMap } from '../training/api'
import MapEditor from './MapEditor'
import MapPreview, { MapDetails } from './MapPreview'
import './maps.css'

type SavedMap = PreparedMap & { id: number; name: string }

export function MapCard({
  map,
  as: Container = 'article',
  children,
}: {
  map: PreparedMap
  as?: 'article' | 'li'
  children?: ReactNode
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [previewOpen, setPreviewOpen] = useState(false)
  const name = map.name || 'Карта раунда'

  return (
    <Container className="map-card">
      <button
        type="button"
        className="map-card-preview"
        aria-haspopup="dialog"
        aria-label={`Увеличить карту «${name}»`}
        onClick={() => {
          dialog.current?.showModal()
          setPreviewOpen(true)
        }}
      >
        <MapPreview arena={map.arena} />
      </button>
      <ModalDialog
        ref={dialog}
        className="map-preview-dialog"
        heading={name}
        onClose={() => setPreviewOpen(false)}
      >
        {previewOpen && <MapPreview arena={map.arena} />}
      </ModalDialog>
      <div className="map-card-content">
        <h3>{name}</h3>
        <MapDetails arena={map.arena} />
        {children && <div className="map-toolbar">{children}</div>}
      </div>
    </Container>
  )
}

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
      await closeModal(dialog.current)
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
              const { width, height, snakes } = map.arena
              const fits =
                Math.min(snakes.length, snakeLimit(width, height)) >=
                (capacity ?? 2)
              return (
                <MapCard key={map.id} map={map} as="li">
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
                </MapCard>
              )
            })}
          </ul>
        </>
      )}
      {!onSelect && (
        <ModalDialog
          ref={dialog}
          heading="Удалить карту?"
          cancelAction
          aria-describedby="map-delete-description"
          busy={deleting}
          footer={
            <button
              type="button"
              className="auth-secondary"
              disabled={deleting}
              onClick={() => void deleteMap()}
            >
              {deleting ? 'Удаляем…' : 'Удалить'}
            </button>
          }
        >
          <p id="map-delete-description">
            Карта «{target?.name}» будет удалена из ваших карт.
          </p>
          {deleteError && (
            <p role="alert" className="field-error">
              {deleteError}
            </p>
          )}
        </ModalDialog>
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
