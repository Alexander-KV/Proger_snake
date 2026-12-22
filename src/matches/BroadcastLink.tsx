export default function BroadcastLink({
  matchId,
  className,
  label = 'Трансляция',
}: {
  matchId: number
  className: string
  label?: string
}) {
  return (
    <a
      className={`${className} lobby-broadcast-button`}
      href={`#/matches/${matchId}?screen`}
      target="_blank"
      rel="noopener noreferrer"
    >
      {label}
      <svg
        className="lobby-broadcast-icon"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M13 5h6v6M19 5l-8 8" />
        <path d="M19 13v5a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5" />
      </svg>
    </a>
  )
}
