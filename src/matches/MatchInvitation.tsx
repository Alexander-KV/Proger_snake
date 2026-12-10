import { useEffect, useState } from 'react'
import QRCode from 'qrcode'

async function createInvitationQr(link: string) {
  const canvas = document.createElement('canvas')
  await QRCode.toCanvas(canvas, link, {
    width: 384,
    errorCorrectionLevel: 'H',
    color: { dark: '#24181b', light: '#ffffff' },
  })

  const context = canvas.getContext('2d')
  if (!context) return canvas.toDataURL()

  const badgeSize = Math.round(canvas.width * 0.14)
  const badgeStart = Math.round((canvas.width - badgeSize) / 2)
  context.fillStyle = '#ffffff'
  context.fillRect(badgeStart, badgeStart, badgeSize, badgeSize)

  context.translate(badgeStart, badgeStart)
  context.scale(badgeSize / 24, badgeSize / 24)
  context.strokeStyle = '#a71832'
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
  context.fillStyle = '#a71832'
  context.fillRect(16, 5, 4, 4)
  return canvas.toDataURL()
}

export default function MatchInvitation({ matchId }: { matchId: number }) {
  const url = new URL(
    window.location.pathname + window.location.search,
    window.location.origin,
  )
  url.hash = `/matches/${matchId}?invite`
  const link = url.href
  const [image, setImage] = useState('')
  const [qrError, setQrError] = useState(false)
  const [feedback, setFeedback] = useState('')

  useEffect(() => {
    let active = true
    void createInvitationQr(link).then(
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
      <h2 id="match-invitation-title">Поделиться матчем</h2>
      <div className="match-invitation-content">
        <div className="match-invitation-link">
          <label htmlFor="match-invitation-link">Пригласительная ссылка</label>
          <input
            id="match-invitation-link"
            value={link}
            readOnly
            onFocus={(event) => event.currentTarget.select()}
          />
          <button
            className="match-button"
            type="button"
            onClick={() => void copy('link')}
          >
            Скопировать ссылку
          </button>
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
