import type { AlgorithmIssue, Arena, Draft, Result } from '../training/api'
import type {
  ChampionshipRules,
  MatchBoardConfig,
  MatchMode,
  MatchRules,
  MatchTiming,
} from './settings'

export type OrganizerRole = 'organizer_observer' | 'organizer_player'
export type MatchRole = OrganizerRole | 'participant'

type MatchStatus =
  'waiting' | 'preparing' | 'countdown' | 'running' | 'finished'

export type MatchSummary = {
  id: number
  capacity: number
  width: number
  height: number
  participant_count: number
  status: MatchStatus
}

export type MatchListData = {
  current_match_id: number | null
  matches: MatchSummary[]
}

export type TeamLabel = { id: number; name: string }

export type Cell = [number, number]

export type GameState = {
  tick: number
  food: Cell | null
  snakes: {
    team_id: number
    name: string
    body: Cell[]
    alive: boolean
    score: number
  }[]
  winners: number[]
}

export type AlgorithmVersion = {
  id: number
  name: string
  source: string
  selected: boolean
  submitted_at: number
}

export type MatchTempo = {
  target_interval_ms: number
  actual_interval_ms: number | null
  overloaded: boolean
  last_tick_at: number | null
  next_tick_at: number | null
}

export type AlgorithmStats = {
  decisions: number
  missed: number
  timeouts: number
  errors: number
  slow: number
  sampled: number
  last_ms: number | null
  avg_ms: number | null
  max_ms: number | null
  last_slow_tick: number | null
  budget_ms: number
}

type FinishReason = 'not_enough_algorithms' | null

type ChampionshipRound = {
  number: number
  winners: number[]
  results: Result[]
  skipped: TeamLabel[]
  version_names: Record<number, string>
  finish_reason: FinishReason
  algorithm_stats: AlgorithmStats | null
  algorithm_error: AlgorithmIssue | null
}

type ChampionshipStanding = TeamLabel & {
  place: number | null
  points: number
  score: number
  wins: number
  eliminations: number
  skipped: number
}

export type ChampionshipData = ChampionshipRules & {
  round_number: number
  rounds: ChampionshipRound[]
  standings: ChampionshipStanding[]
  winners: number[]
}

export type MatchLobbyData = MatchSummary & {
  board: MatchBoardConfig | null
  rules: (MatchRules & Partial<MatchTiming & ChampionshipRules>) | null
  tempo: MatchTempo | null
  championship: ChampionshipData | null
  map_name: string | null
  organizer: TeamLabel
  organizer_role: OrganizerRole
  participants: TeamLabel[]
  my_role: MatchRole
  my_team_id: number
  preparation_ends_at: number | null
  versions: AlgorithmVersion[]
  arena: Arena | null
  skipped: TeamLabel[]
  finish_reason: FinishReason
  version_names: Record<number, string>
  algorithm_error: AlgorithmIssue | null
  algorithm_stats: AlgorithmStats | null
  runner_waiting: boolean
  minimum_players: number
  starts_at: number | null
  server_time: number
  game: GameState | null
}

export type PresentationData = MatchSummary & {
  mode: MatchMode
  tick_limit: number
  tick_interval_ms: number | null
  participants: TeamLabel[]
  starts_at: number | null
  server_time: number
  preparation_ends_at: number | null
  arena: Arena | null
  game: GameState | null
  championship:
    | (Pick<
        ChampionshipData,
        'round_count' | 'round_number' | 'standings' | 'winners'
      > & {
        rounds: Pick<ChampionshipRound, 'number' | 'winners' | 'results'>[]
      })
    | null
}

export type CreateMatchInput = {
  capacity: number
  organizer_role: OrganizerRole
  rules: MatchRules & MatchTiming & ChampionshipRules
} & ({ board: MatchBoardConfig } | { map_id: number } | { map_draft: Draft })

export type MatchView =
  { view: 'list' } | { view: 'lobby' | 'presentation'; match_id: number }
export type Connection = 'connecting' | 'online' | 'offline'

export class MatchError extends Error {
  readonly code: string
  readonly matchId?: number

  constructor(message: string, code: string, matchId?: number) {
    super(message)
    this.code = code
    this.matchId = matchId
  }
}

export type MatchSnapshot = MatchListData | MatchLobbyData | PresentationData

type ServerMessage =
  | { type: 'result'; request_id: string; payload: { id: number } }
  | {
      type: 'error'
      request_id: string
      code: string
      message: string
      match_id?: number
    }
  | { type: 'snapshot'; subscription_id: string; payload: MatchSnapshot }
  | {
      type: 'subscription_end'
      subscription_id: string
      code: string
      message: string
    }

type Pending = {
  resolve: (value: { id: number }) => void
  reject: (error: MatchError) => void
  timer: number
}

type Subscription = {
  id?: string
  view: MatchView
  onSnapshot: (value: MatchSnapshot, subscriptionId: string) => void
  onError: (error: MatchError) => void
}

export function requestId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('')
}

function connectionError() {
  return new MatchError(
    'Связь с сервером прервана. Попробуйте ещё раз.',
    'offline',
  )
}

export class MatchSocket {
  private socket: WebSocket | undefined
  private subscription: Subscription | undefined
  private pending = new Map<string, Pending>()
  private retryTimer = 0
  private retryDelay = 500
  private readonly onConnection: (state: Connection) => void
  private readonly onExpired: () => void
  private readonly readOnly: boolean

  constructor(
    onConnection: (state: Connection) => void,
    onExpired: () => void,
    readOnly = false,
  ) {
    this.onConnection = onConnection
    this.onExpired = onExpired
    this.readOnly = readOnly
  }

  open() {
    const url = new URL(
      this.readOnly ? '/api/ws/presentation' : '/api/ws',
      window.location.href,
    )
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
    const socket = new WebSocket(url)
    this.socket = socket

    socket.onopen = () => {
      if (this.socket !== socket) return
      this.retryDelay = 500
      this.onConnection('online')
      if (this.subscription) this.activate(this.subscription)
    }

    socket.onmessage = (event: MessageEvent<string>) => {
      if (this.socket === socket)
        this.receive(JSON.parse(event.data) as ServerMessage)
    }

    socket.onclose = (event) => {
      if (this.socket !== socket) return
      this.failPending()
      if (event.code === 1008) {
        this.onExpired()
        return
      }

      this.onConnection('offline')
      this.retryTimer = window.setTimeout(() => this.open(), this.retryDelay)
      this.retryDelay = Math.min(8000, this.retryDelay * 2)
    }
  }

  reconnect() {
    if (this.socket?.readyState !== WebSocket.CLOSED) return
    window.clearTimeout(this.retryTimer)
    this.onConnection('connecting')
    this.open()
  }

  private receive(message: ServerMessage) {
    if (message.type === 'snapshot' || message.type === 'subscription_end') {
      const subscription = this.subscription
      if (subscription?.id !== message.subscription_id) return
      if (message.type === 'snapshot')
        subscription.onSnapshot(message.payload, message.subscription_id)
      else subscription.onError(new MatchError(message.message, message.code))
      return
    }

    const pending = this.pending.get(message.request_id)
    if (!pending) return
    window.clearTimeout(pending.timer)
    this.pending.delete(message.request_id)
    if (message.type === 'result') pending.resolve(message.payload)
    else
      pending.reject(
        new MatchError(message.message, message.code, message.match_id),
      )
  }

  private activate(subscription: Subscription) {
    const id = requestId()
    subscription.id = id
    void this.send('subscribe', subscription.view, id).catch(
      (error: MatchError) => {
        if (
          this.subscription === subscription &&
          subscription.id === id &&
          error.code !== 'offline'
        ) {
          subscription.onError(error)
        }
      },
    )
  }

  subscribe(
    view: MatchView,
    onSnapshot: Subscription['onSnapshot'],
    onError: Subscription['onError'],
  ) {
    const subscription = { view, onSnapshot, onError }
    this.subscription = subscription
    if (this.socket?.readyState === WebSocket.OPEN) this.activate(subscription)
    return () => {
      if (this.subscription !== subscription) return
      this.subscription = undefined
      if (this.socket?.readyState === WebSocket.OPEN) {
        void this.send('unsubscribe', {}).catch(() => undefined)
      }
    }
  }

  send(
    type: string,
    payload: object,
    key = requestId(),
  ): Promise<{ id: number }> {
    if (this.readOnly && type !== 'subscribe' && type !== 'unsubscribe') {
      return Promise.reject(
        new MatchError(
          'Трансляция доступна только для просмотра.',
          'forbidden',
        ),
      )
    }
    const socket = this.socket
    if (!socket || socket.readyState !== WebSocket.OPEN)
      return Promise.reject(connectionError())

    return new Promise((resolve, reject) => {
      const timer = window.setTimeout(() => socket.close(), 12_000)
      this.pending.set(key, { resolve, reject, timer })
      try {
        socket.send(JSON.stringify({ type, request_id: key, payload }))
      } catch {
        window.clearTimeout(timer)
        this.pending.delete(key)
        reject(connectionError())
      }
    })
  }

  private failPending() {
    for (const pending of this.pending.values()) {
      window.clearTimeout(pending.timer)
      pending.reject(connectionError())
    }
    this.pending.clear()
  }

  close() {
    window.clearTimeout(this.retryTimer)
    const socket = this.socket
    this.socket = undefined
    socket?.close()
    this.failPending()
    this.retryDelay = 500
  }
}
