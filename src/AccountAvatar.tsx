import { useState } from 'react'

export default function AccountAvatar({ photo }: { photo?: string }) {
  const [failedPhoto, setFailedPhoto] = useState<string>()
  return (
    <span className="account-avatar" aria-hidden="true">
      {photo && photo !== failedPhoto ? (
        <img src={photo} alt="" onError={() => setFailedPhoto(photo)} />
      ) : (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
        >
          <circle cx="12" cy="8" r="3" />
          <path d="M5 20v-1a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v1" />
        </svg>
      )}
    </span>
  )
}
