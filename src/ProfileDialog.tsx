import { matchTitle } from './matches/title'
import ModalDialog from './components/ModalDialog'
import { useEffect, useRef, useState } from 'react'
import AccountAvatar from './AccountAvatar'
import type { Team } from './AuthDialog'
import MatchStatus from './matches/MatchStatus'
import type { MatchProgress, MatchSummary } from './matches/socket'

type MatchHistory = {
  next_before: number | null
  total: number
  finished: number
  matches: (Pick<MatchSummary, 'id' | 'name'> &
    MatchProgress & {
      created_at: number
    })[]
}

const dateFormat = new Intl.DateTimeFormat('ru', { dateStyle: 'medium' })

async function normalizePhoto(file: File) {
  const bitmap = await createImageBitmap(file)
  try {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 384
    const context = canvas.getContext('2d')
    if (!context) throw Error()
    const size = Math.min(bitmap.width, bitmap.height)
    context.fillStyle = '#fff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(
      bitmap,
      (bitmap.width - size) / 2,
      (bitmap.height - size) / 2,
      size,
      size,
      0,
      0,
      canvas.width,
      canvas.height,
    )
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(Error())),
        'image/jpeg',
        0.88,
      )
    })
  } finally {
    bitmap.close()
  }
}

export default function ProfileDialog({
  team,
  onClose,
  onPhoto,
  onMatch,
}: {
  team: Team
  onClose: () => void
  onPhoto: (account: Team) => void
  onMatch: (id: number) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const [history, setHistory] = useState<MatchHistory>()
  const [historyError, setHistoryError] = useState(false)
  const [query, setQuery] = useState<{ before?: number }>({})
  const [loadingHistory, setLoadingHistory] = useState(true)
  const [uploading, setUploading] = useState(false)
  const [photoError, setPhotoError] = useState('')
  const [photoSaved, setPhotoSaved] = useState(false)

  useEffect(() => {
    dialog.current?.showModal()
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    const search = query.before === undefined ? '' : `?before=${query.before}`
    fetch(`/api/auth/me/matches${search}`, {
      signal: controller.signal,
      cache: 'no-store',
    })
      .then(async (response) => {
        if (!response.ok) throw Error()
        const page: MatchHistory = await response.json()
        setHistory((previous) => ({
          ...page,
          matches:
            query.before === undefined
              ? page.matches
              : [...(previous?.matches ?? []), ...page.matches],
        }))
      })
      .catch(() => {
        if (!controller.signal.aborted) setHistoryError(true)
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingHistory(false)
      })
    return () => controller.abort()
  }, [query])

  function loadHistory(before = query.before) {
    setHistoryError(false)
    setLoadingHistory(true)
    setQuery({ before })
  }

  async function upload(file: File) {
    setPhotoSaved(false)
    setPhotoError('')
    if (
      !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ||
      file.size > 10 * 1024 * 1024
    ) {
      setPhotoError('Выберите файл JPEG, PNG или WebP размером до 10 МБ.')
      return
    }

    setUploading(true)
    try {
      const photo = await normalizePhoto(file)
      const response = await fetch('/api/auth/me/photo', {
        method: 'PUT',
        headers: { 'Content-Type': 'image/jpeg' },
        body: photo,
      })
      if (!response.ok) throw Error()
      onPhoto(await response.json())
      setPhotoSaved(true)
    } catch {
      setPhotoError(
        'Не удалось загрузить фото. Проверьте файл и попробуйте ещё раз.',
      )
    } finally {
      setUploading(false)
    }
  }

  return (
    <ModalDialog
      ref={dialog}
      className="auth-dialog settings-dialog profile-dialog"
      aria-labelledby="profile-title"
      onClose={onClose}
      busy={uploading}
      closeLabel="Закрыть профиль"
    >
      <div className="auth-dialog-header">
        <h2 id="profile-title">Профиль</h2>
      </div>
      <div className="profile-identity">
        <AccountAvatar photo={team.photo_url} />
        <div>
          <p className="account-role">
            {team.role === 'organizer' ? 'Организатор' : 'Команда'}
          </p>
          <h3>{team.name}</h3>
          <p className="profile-login">@{team.username}</p>
        </div>
        <input
          ref={fileInput}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          hidden
          onChange={(event) => {
            const file = event.currentTarget.files?.[0]
            event.currentTarget.value = ''
            if (file) void upload(file)
          }}
        />
        <button
          type="button"
          className="match-button profile-upload"
          disabled={uploading}
          onClick={() => fileInput.current?.click()}
        >
          {uploading
            ? 'Загружаем…'
            : team.photo_url
              ? 'Сменить фото'
              : 'Загрузить фото'}
        </button>
      </div>
      {photoError && (
        <p className="field-error" role="alert">
          {photoError}
        </p>
      )}
      {photoSaved && (
        <p className="profile-login" role="status">
          Фото сохранено.
        </p>
      )}
      <section
        className="profile-matches"
        aria-labelledby="profile-matches-title"
      >
        <h3 id="profile-matches-title">
          {team.role === 'organizer' ? 'Мои матчи' : 'Матчи команды'}
        </h3>
        {historyError && (
          <div className="profile-empty">
            <p role="alert">Не удалось загрузить матчи.</p>
            <button
              type="button"
              className="match-link"
              onClick={() => loadHistory()}
            >
              Повторить
            </button>
          </div>
        )}
        {!history && loadingHistory && (
          <p className="profile-empty" role="status">
            Загружаем матчи…
          </p>
        )}
        {history && (
          <>
            <dl className="profile-stats">
              <div>
                <dt>Всего матчей</dt>
                <dd>{history.total}</dd>
              </div>
              <div>
                <dt>Завершено</dt>
                <dd>{history.finished}</dd>
              </div>
            </dl>
            {history.matches.length ? (
              <>
                <ul className="profile-history">
                  {history.matches.map((match) => (
                    <li key={match.id}>
                      <button
                        type="button"
                        disabled={uploading || match.status === 'closed'}
                        onClick={() => {
                          dialog.current?.close()
                          onMatch(match.id)
                        }}
                      >
                        <strong>{matchTitle(match)}</strong>
                        <span>
                          {dateFormat.format(match.created_at * 1000)}
                        </span>
                        <span className="profile-match-status">
                          <MatchStatus match={match} />
                        </span>
                        {match.status !== 'closed' && (
                          <span
                            className="profile-match-link"
                            aria-hidden="true"
                          >
                            ↗
                          </span>
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
                {history.next_before !== null && !historyError && (
                  <button
                    type="button"
                    className="match-button mx-auto mt-3 block"
                    disabled={loadingHistory}
                    onClick={() =>
                      history.next_before !== null &&
                      loadHistory(history.next_before)
                    }
                  >
                    {loadingHistory ? 'Загружаем…' : 'Загрузить ещё'}
                  </button>
                )}
              </>
            ) : (
              <p className="profile-empty">
                {team.role === 'organizer'
                  ? 'Создайте первый матч, и он появится здесь.'
                  : 'Присоединитесь к матчу, и он появится здесь.'}
              </p>
            )}
          </>
        )}
      </section>
    </ModalDialog>
  )
}
