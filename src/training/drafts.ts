const trainingDraftPrefix = 'snake-arena-training-draft-'

export function trainingDraftKey(teamId: number) {
  return `${trainingDraftPrefix}team:${teamId}`
}

export function legacyTrainingDraftKey(username: string) {
  return `${trainingDraftPrefix}${username}`
}

export function migrateTrainingDraft(teamId: number, username: string) {
  try {
    for (const suffix of ['', '-blocks']) {
      const oldKey = legacyTrainingDraftKey(username) + suffix
      const newKey = trainingDraftKey(teamId) + suffix
      const draft = localStorage.getItem(oldKey)
      if (draft === null) continue
      if (localStorage.getItem(newKey) === null)
        localStorage.setItem(newKey, draft)
      localStorage.removeItem(oldKey)
    }
  } catch {
    // Настройки аккаунта сохраняются даже без доступа к хранилищу браузера.
  }
}
