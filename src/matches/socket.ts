import type { Round } from './roundPlan'
import type { BlockProgram } from '../blocks/program'
import type { AlgorithmIssue, Arena, PreparedMap } from '../training/api'
import type { ControllerType } from './controllerTypes'

export type MatchRole = 'organizer' | 'participant' | 'spectator'

type MatchStatus =
  | 'waiting'
  | 'preparing'
  | 'preparation_paused'
  | 'countdown'
  | 'running'
  | 'break'
  | 'finished'
  | 'closed'

export type MatchProgress = {
  status: MatchStatus
  round_number: number
  round_count: number
  played_rounds: number
}

export type MatchSummary = MatchProgress & {
  id: number
  name: string | null
  capacity: number
  board_size: number
  board_height?: number
  participant_count: number
}

export type MatchListData = {
  current_match_id: number | null
  matches: MatchSummary[]
}

type TeamLabel = { id: number; name: string }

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
  selected: boolean
  submitted_at: number
} & (
  | { source: string; model_id?: never; blocks?: never }
  | { model_id: number; source?: never; blocks?: never }
  | { blocks: BlockProgram; model_id?: never; source?: never }
)

export type RoundResult = Pick<
  MatchLobbyData,
  | 'arena'
  | 'first_replay_tick'
  | 'skipped'
  | 'finish_reason'
  | 'version_names'
  | 'snake_colors'
  | 'snake_skins'
> & { number: number }

export type MatchRules = {
  championship: boolean
  scoring?: 'points' | 'wins' | 'score' | 'combined'
  win_weight?: number
  mode: 'survival' | 'score_attack'
  interval_ms: number
  accelerating: boolean
  minimum_ms: number
  period: number
}
export type MatchLobbyData = MatchSummary & {
  status: Exclude<MatchStatus, 'closed'>
  organizer: TeamLabel
  participants: (TeamLabel & { invited?: boolean; photo_url?: string })[]
  allowed_controller_types?: ControllerType[]
  ready_team_ids?: number[]
  my_role: MatchRole
  my_team_id: number
  preparation_minutes: number
  rules: MatchRules
  standings: (TeamLabel & {
    points: number
    wins: number
    rating?: number
    score: number
    place: number
    played: number
  })[]
  algorithm_sample:
    import('../training/AlgorithmStatistics').AlgorithmSample | null
  round_schedule: {
    revision?: number
    pause_after?: boolean
    preparation_minutes: number
    break_before_minutes: number | null
    map_name?: string | null
    board_size?: number | null
    food?: {
      normal: number | null
      gold: number | null
      randomize: boolean
      replenish: boolean
    } | null
    tick_limit?: number | null
    interval_ms?: 1000 | 750 | 500 | 300 | 250 | null
  }[]
  round_results: RoundResult[]
  break_ends_at: number | null
  break_remaining_seconds: number | null
  editable_map: PreparedMap | null
  tick_limit: number
  preparation_remaining_seconds: number | null
  preparation_ends_at: number | null
  versions: AlgorithmVersion[]
  arena: Arena | null
  first_replay_tick: number | null
  skipped: TeamLabel[]
  finish_reason: 'not_enough_algorithms' | null
  snake_colors: Record<number, string>
  snake_skins: Record<number, number>
  version_names: Record<number, string>
  algorithm_error: AlgorithmIssue | null
  runner_waiting: boolean
  minimum_players: number
  countdown_remaining_seconds?: number | null
  starts_at: number | null
  round_started_at: number | null
  server_time: number
  tick_duration_ms: number
  game: GameState | null
}

export type CreateMatchInput = {
  capacity: number
  board_size: number
  board_height?: number
}

export type MatchView = { view: 'list' } | { view: 'lobby'; match_id: number }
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

export type MatchSnapshot = MatchListData | MatchLobbyData

export type RoundSettings = Pick<
  Round,
  'ticks' | 'map' | 'interval' | 'pause' | 'preparation'
> & {
  revision: number
  food: MatchLobbyData['round_schedule'][number]['food']
}
type CommandResult = { id: number; settings?: RoundSettings }

type ServerMessage =
  | { type: 'result'; request_id: string; payload: CommandResult }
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
  resolve: (value: CommandResult) => void
  reject: (error: MatchError) => void
  timer: number
}

type Subscription = {
  id?: string
  view: MatchView
  onSnapshot: (value: MatchSnapshot) => void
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

  constructor(
    onConnection: (state: Connection) => void,
    onExpired: () => void,
  ) {
    this.onConnection = onConnection
    this.onExpired = onExpired
  }

  open() {
    const url = new URL('/api/ws', window.location.href)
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
      if (message.type === 'snapshot') subscription.onSnapshot(message.payload)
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
  ): Promise<CommandResult> {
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
