const previousPythonTemplates = new Set([
  `def decide(state, memory):
    snake = state["self"]
    return {
        "direction": snake["direction"],
        "memory": memory,
    }`,
  `def decide(state):
    return {"direction": state["self"]["direction"]}`,
  `def decide(state):
    return state["self"]["direction"]`,
  `from collections.abc import Callable


def decide(state: dict, get_pos: Callable[[int, int], str]) -> str:
    return state["направление_змейки"]`,
  `from collections.abc import Callable


def decide(state: dict, get_pos: Callable) -> str:
    return state["направление_змейки"]`,
])

export function loadPythonDraft(
  key: string,
  legacyKey: string,
  template: string,
): string {
  try {
    const draft = localStorage.getItem(key) ?? localStorage.getItem(legacyKey)
    if (draft !== null && !previousPythonTemplates.has(draft.trimEnd())) {
      return draft
    }
  } catch {
    // Без доступа к хранилищу редактор откроет шаблон.
  }
  return template
}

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
