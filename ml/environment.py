"""Локальная дуэль с ботом на общем движке Snake Arena."""

import gymnasium as gym
import numpy as np
from pydantic import BaseModel, ConfigDict, Field

from backend.training.bots import BotKind, decide_bot
from backend.training.engine import advance
from backend.training.maps import ArenaConfig, generate_map
from backend.training.neural_policy import ACTIONS, SHAPE, encode_observation
from backend.training.state import ArenaState, build_observation


class TrainingRewards(BaseModel):
    model_config = ConfigDict(frozen=True, allow_inf_nan=False, extra="forbid")

    apple: float = Field(default=1, ge=0)
    gold: float = Field(default=3, ge=0)
    victory: float = Field(default=2, ge=0)
    death_penalty: float = Field(default=2, ge=0)
    loss_penalty: float = Field(default=2, ge=0)


class SnakeArenaEnv(gym.Env):
    state: ArenaState

    def __init__(
        self,
        opponent: BotKind = "random",
        *,
        configs: tuple[ArenaConfig, ...] | None = None,
        opponents: tuple[BotKind, ...] | None = None,
        rewards: TrainingRewards = TrainingRewards(),
    ):
        self.configs = configs or (ArenaConfig(snake_count=2),)
        self.opponents = opponents or (opponent,)
        self.rewards = rewards
        self.observation_space = gym.spaces.Box(0, 1, (SHAPE[0],), dtype=np.float32)
        self.action_space = gym.spaces.Discrete(len(ACTIONS))

    def reset(self, *, seed=None, options=None):
        super().reset(seed=seed)
        map_seed = int(self.np_random.integers(2**53))
        self.agent_id = int(self.np_random.integers(1, 3))
        config = self.configs[int(self.np_random.integers(len(self.configs)))]
        self.opponent = self.opponents[
            int(self.np_random.integers(len(self.opponents)))
        ]
        self.state = generate_map(config, map_seed)
        return self._observation(), {}

    @property
    def agent(self):
        return self.state.snakes[self.agent_id - 1]

    def _observation(self):
        if not self.agent.alive:
            return np.zeros(self.observation_space.shape, dtype=np.float32)
        view = build_observation(self.state, self.agent_id)
        return np.asarray(encode_observation(view), dtype=np.float32)

    def action_masks(self):
        allowed = self.agent.allowed()
        return np.array([direction in allowed for direction in ACTIONS])

    def step(self, action):
        if self.state.finished:
            raise gym.error.ResetNeeded("Раунд завершён. Вызовите reset().")
        if not self.action_space.contains(action):
            raise ValueError("Недопустимый индекс направления.")

        before = self.agent
        opponent_id = 3 - self.agent_id
        opponent_view = build_observation(self.state, opponent_id)
        bot_action = decide_bot(self.opponent, opponent_view, self.state.seed)
        self.state = advance(
            self.state, {self.agent_id: ACTIONS[action], opponent_id: bot_action}
        )

        # За такт движок начисляет очки максимум за одно яблоко.
        score_gain = self.agent.score - before.score
        reward = {10: self.rewards.apple, 30: self.rewards.gold}.get(score_gain, 0.0)
        done = self.state.finished
        if done:
            if not self.agent.alive:
                reward -= self.rewards.death_penalty
            elif self.state.winners == [self.agent_id]:
                reward += self.rewards.victory
            elif self.agent_id not in self.state.winners:
                reward -= self.rewards.loss_penalty
        # Лимит тактов входит в правила игры и определяет победителя.
        return self._observation(), reward, done, False, {"score": self.agent.score}


def duel_metrics(env, choose_action, seed, games):
    wins = draws = score = bot_score = ticks = alive = 0
    for i in range(games):
        obs, _ = env.reset(seed=seed + i)
        while not env.state.finished:
            obs, *_ = env.step(choose_action(obs))
        winners = env.state.winners
        wins += winners == [env.agent_id]
        draws += len(winners) != 1
        score += env.agent.score
        bot_score += env.state.snakes[2 - env.agent_id].score
        ticks += env.state.tick
        alive += env.agent.alive
    return {
        "games": games,
        "wins": wins,
        "draws": draws,
        "losses": games - wins - draws,
        "match_points": (wins + 0.5 * draws) / games,
        "average_score": score / games,
        "average_bot_score": bot_score / games,
        "average_ticks": ticks / games,
        "survived": alive,
    }
