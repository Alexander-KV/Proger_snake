import { useRef, useState, type FormEvent } from 'react'
import ModalDialog from '../components/ModalDialog'
import type { MatchSocket, MatchSummary } from './socket'
import { MATCH_NAME_LIMIT, matchTitle } from './title'

export default function MatchRename({
  match,
  socket,
  online,
}: {
  match: MatchSummary
  socket: MatchSocket
  online: boolean
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const nextName = name.trim() || null

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!online || busy || nextName === match.name) return
    setBusy(true)
    setError('')
    try {
      await socket.send('rename_match', { match_id: match.id, name: nextName })
      dialog.current?.close()
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : 'Не удалось сохранить название.',
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <button
        type="button"
        className="match-link"
        onClick={() => {
          setName(match.name ?? '')
          setError('')
          dialog.current?.showModal()
        }}
      >
        Переименовать матч
      </button>
      <ModalDialog
        ref={dialog}
        className="auth-dialog"
        aria-labelledby="match-rename-title"
        busy={busy}
      >
        <div className="auth-dialog-header">
          <h2 id="match-rename-title">Переименовать матч</h2>
        </div>
        <form onSubmit={save}>
          <div className="auth-field">
            <label htmlFor="match-rename-name">Название матча</label>
            <input
              id="match-rename-name"
              autoFocus
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={MATCH_NAME_LIMIT}
              placeholder={matchTitle({ id: match.id, name: null })}
              aria-describedby="match-rename-hint"
              disabled={busy}
            />
            <small id="match-rename-hint">
              До {MATCH_NAME_LIMIT} символов. Пустое поле вернёт название «Матч
              #{match.id}».
            </small>
            {error && (
              <small className="field-error" role="alert">
                {error}
              </small>
            )}
          </div>
          <button
            type="submit"
            className="match-button is-primary"
            disabled={!online || busy || nextName === match.name}
          >
            {busy ? 'Сохраняем…' : 'Сохранить'}
          </button>
        </form>
      </ModalDialog>
    </>
  )
}
