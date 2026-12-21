import { useEffect, useState } from 'react'
import QRCode from 'qrcode'

async function createShareQr(link: string) {
  const canvas = document.createElement('canvas')
  const { modules } = QRCode.create(link, { errorCorrectionLevel: 'H' })
  const size = modules.size
  const margin = 4
  const scale = 10
  canvas.width = canvas.height = (size + margin * 2) * scale

  const drawingContext = canvas.getContext('2d')
  if (!drawingContext) throw new Error('Canvas 2D недоступен')
  const context = drawingContext

  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.scale(scale, scale)
  context.translate(margin, margin)

  const ink = context.createLinearGradient(0, 0, size, size)
  ink.addColorStop(0, '#181519')
  ink.addColorStop(0.5, '#561726')
  ink.addColorStop(1, '#a71832')

  function roundedRect(
    x: number,
    y: number,
    width: number,
    radius: number | number[],
  ) {
    context.beginPath()
    context.roundRect(x, y, width, width, radius)
    context.fill()
  }

  function isDark(row: number, column: number) {
    return (
      row >= 0 &&
      column >= 0 &&
      row < size &&
      column < size &&
      modules.get(row, column)
    )
  }

  context.fillStyle = ink
  for (let row = 0; row < size; row++) {
    for (let column = 0; column < size; column++) {
      const finder =
        (row < 7 && (column < 7 || column >= size - 7)) ||
        (row >= size - 7 && column < 7)
      if (finder || !isDark(row, column)) continue

      const top = isDark(row - 1, column)
      const right = isDark(row, column + 1)
      const bottom = isDark(row + 1, column)
      const left = isDark(row, column - 1)
      roundedRect(column, row, 1, [
        top || left ? 0 : 0.44,
        top || right ? 0 : 0.44,
        bottom || right ? 0 : 0.44,
        bottom || left ? 0 : 0.44,
      ])
    }
  }

  for (const [x, y] of [
    [0, 0],
    [size - 7, 0],
    [0, size - 7],
  ]) {
    context.fillStyle = ink
    roundedRect(x, y, 7, 1.55)
    context.fillStyle = '#ffffff'
    roundedRect(x + 1, y + 1, 5, 0.95)
    context.fillStyle = ink
    roundedRect(x + 2, y + 2, 3, 0.65)
  }

  const badgeSize = size * 0.16
  const badgeStart = (size - badgeSize) / 2
  context.fillStyle = '#ffffff'
  roundedRect(badgeStart, badgeStart, badgeSize, badgeSize / 2)
  context.fillStyle = '#a71832'
  roundedRect(
    badgeStart + 0.45,
    badgeStart + 0.45,
    badgeSize - 0.9,
    badgeSize / 2,
  )
  context.translate(badgeStart, badgeStart)
  context.scale(badgeSize / 24, badgeSize / 24)
  context.strokeStyle = '#ffffff'
  context.lineWidth = 2.5
  context.lineCap = 'square'
  context.beginPath()
  context.moveTo(6, 18)
  context.lineTo(6, 6)
  context.lineTo(12, 6)
  context.lineTo(12, 15)
  context.lineTo(18, 15)
  context.lineTo(18, 9)
  context.stroke()
  context.fillStyle = '#ffffff'
  context.fillRect(16, 5, 4, 4)
  return canvas.toDataURL()
}

export default function MatchInvitation({
  matchId,
  broadcast = false,
}: {
  matchId: number
  broadcast?: boolean
}) {
  const url = new URL(
    window.location.pathname + window.location.search,
    window.location.origin,
  )
  url.hash = `/matches/${matchId}?${broadcast ? 'screen' : 'invite'}`
  const link = url.href
  const [image, setImage] = useState('')
  const [qrError, setQrError] = useState(false)
  const [feedback, setFeedback] = useState('')

  useEffect(() => {
    let active = true
    void createShareQr(link).then(
      (value) => {
        if (active) setImage(value)
      },
      () => {
        if (active) setQrError(true)
      },
    )
    return () => {
      active = false
    }
  }, [link])

  async function copy(kind: 'link' | 'qr') {
    try {
      if (kind === 'link') {
        await navigator.clipboard.writeText(link)
      } else {
        const png = fetch(image).then((response) => response.blob())
        await navigator.clipboard.write([
          new ClipboardItem({ 'image/png': png }),
        ])
      }
      setFeedback(
        kind === 'link' ? 'Ссылка скопирована.' : 'QR-код скопирован.',
      )
    } catch {
      setFeedback(
        kind === 'link'
          ? 'Не удалось скопировать ссылку. Выделите её и скопируйте вручную.'
          : 'Не удалось скопировать QR-код. Можно поделиться ссылкой.',
      )
    }
  }

  return (
    <section
      className="match-setup-panel match-invitation"
      aria-labelledby="match-invitation-title"
    >
      <h2 id="match-invitation-title">
        {broadcast ? 'Поделиться трансляцией' : 'Поделиться матчем'}
      </h2>
      <div className="match-invitation-content">
        <div className="match-invitation-link">
          <label htmlFor="match-invitation-link">
            {broadcast ? 'Ссылка на трансляцию' : 'Пригласительная ссылка'}
          </label>
          <input
            id="match-invitation-link"
            value={link}
            readOnly
            onFocus={(event) => event.currentTarget.select()}
          />
          <div className="match-actions">
            <button
              className="match-button"
              type="button"
              onClick={() => void copy('link')}
            >
              Скопировать ссылку
            </button>
            {!broadcast && (
              <a
                className="match-button lobby-broadcast-button"
                href={`#/matches/${matchId}?screen`}
                target="_blank"
                rel="noopener noreferrer"
              >
                Трансляция <span aria-hidden="true">↗</span>
              </a>
            )}
          </div>
        </div>
        {image && (
          <button
            className="match-button match-invitation-qr"
            type="button"
            onClick={() => void copy('qr')}
          >
            <img src={image} width="144" height="144" alt="" />
            <span>Скопировать QR-код</span>
          </button>
        )}
      </div>
      {qrError && (
        <p role="status">QR-код недоступен. Можно поделиться ссылкой.</p>
      )}
      <p role="status" className="match-muted">
        {feedback}
      </p>
    </section>
  )
}
