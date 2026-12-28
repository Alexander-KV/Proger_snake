"""Обучение и автоматический выпуск модели Snake Arena CNN v2."""

from pathlib import Path
from typing import Literal

import gymnasium as gym
import numpy as np
import torch
from pydantic import BaseModel, ConfigDict, Field
from sb3_contrib import MaskablePPO
from stable_baselines3.common.env_util import make_vec_env
from stable_baselines3.common.torch_layers import BaseFeaturesExtractor
from torch import nn

from backend.neural.onnx_model import build_model, parse_onnx
from backend.training.bots import NAMES, BotKind
from backend.training.cnn import (
    AUX_SIZE,
    CHANNELS,
    SIDE,
    encode_window,
    load_session,
    predict,
)
from backend.training.neural_policy import ACTIONS
from backend.training.state import build_observation
from backend.training.vision import python_observation
from ml.curriculum import CLEAR, COMPACT, EVALUATION_MAPS, STANDARD, STAGES, WIDE
from ml.environment import SnakeArenaEnv, TrainingRewards, duel_metrics

TRAINING_MAPS = {
    "mixed": STAGES[-1].configs,
    "open": (CLEAR,),
    "compact": (COMPACT,),
    "standard": (STANDARD,),
    "wide": (WIDE,),
}
EVALUATION_SEED = 990_000
GAMES_PER_BOT = 8


class TrainingOptions(BaseModel):
    model_config = ConfigDict(frozen=True, allow_inf_nan=False, extra="forbid")

    maps: Literal["mixed", "open", "compact", "standard", "wide"] = "mixed"
    opponent: Literal["mixed"] | BotKind = "mixed"
    rewards: TrainingRewards = TrainingRewards()
    learning_rate: float = Field(default=0.0003, gt=0)
    gamma: float = Field(default=0.99, ge=0, le=1)
    ent_coef: float = Field(default=0.0, ge=0)


class VisionEnv(SnakeArenaEnv):
    def __init__(self, **kwargs):
        super().__init__(**kwargs)
        self.observation_space = gym.spaces.Dict(
            {
                "board": gym.spaces.Box(0, 1, (len(CHANNELS), SIDE, SIDE), np.float32),
                "info": gym.spaces.Box(0, 1, (AUX_SIZE,), np.float32),
            }
        )

    def view(self):
        return python_observation(build_observation(self.state, self.agent_id))

    def _observation(self):
        if not self.agent.alive:
            return {
                k: np.zeros(space.shape, np.float32)
                for k, space in self.observation_space.spaces.items()
            }
        return encode_window(self.view())


class ArenaCNN(BaseFeaturesExtractor):
    def __init__(self, observation_space):
        super().__init__(observation_space, features_dim=32 * 3 * 3 + AUX_SIZE)
        self.conv1 = nn.Conv2d(len(CHANNELS), 16, 3)
        self.conv2 = nn.Conv2d(16, 32, 3, padding=1)
        self.pool = nn.AvgPool2d(3)

    def forward(self, observations):
        first = torch.relu(self.conv1(observations["board"]))
        second = torch.relu(self.conv2(first))
        return torch.cat([self.pool(second).flatten(1), observations["info"]], dim=1)


def export_actor(agent, path, name):
    policy = agent.policy
    arrays = {}
    for key, layer in {
        "conv1": policy.features_extractor.conv1,
        "conv2": policy.features_extractor.conv2,
        "hidden": policy.mlp_extractor.policy_net[0],
        "action": policy.action_net,
    }.items():
        for param, value in layer.state_dict().items():
            arrays[f"{key}.{param}"] = value.cpu().numpy()
    raw = build_model(name, arrays).SerializeToString()
    parse_onnx(raw)
    session = load_session(raw)
    env = VisionEnv()
    for seed in range(5):
        obs, _ = env.reset(seed=seed)
        action, _ = agent.predict(
            obs, deterministic=True, action_masks=env.action_masks()
        )
        if predict(session, env.view())["direction"] != ACTIONS[int(action)]:
            raise ValueError("Решения PyTorch и ONNX расходятся.")
    Path(path).write_bytes(raw)


def train(
    steps=10000,
    name="Моя змейка",
    output="snake.onnx",
    device="cpu",
    seed=42,
    *,
    options: TrainingOptions = TrainingOptions(),
):
    if steps < 500 or steps % 500:
        raise ValueError("Число шагов должно быть положительным и кратным 500.")
    torch.set_num_threads(1)
    opponents = (
        STAGES[-1].opponents if options.opponent == "mixed" else (options.opponent,)
    )
    env = make_vec_env(
        VisionEnv,
        n_envs=4,
        seed=seed,
        env_kwargs={
            "configs": TRAINING_MAPS[options.maps],
            "opponents": opponents,
            "rewards": options.rewards,
        },
    )
    try:
        agent = MaskablePPO(
            "MultiInputPolicy",
            env,
            device=device,
            seed=seed,
            learning_rate=options.learning_rate,
            gamma=options.gamma,
            ent_coef=options.ent_coef,
            n_steps=125,
            batch_size=50,
            verbose=1,
            policy_kwargs={
                "features_extractor_class": ArenaCNN,
                "net_arch": [128],
                "activation_fn": nn.ReLU,
            },
        )
        agent.learn(total_timesteps=steps)
        export_actor(agent, output, name)
        return agent
    finally:
        env.close()


def evaluate_onnx(path):
    """Серия одинакова для всех моделей и использует обычные игровые очки."""
    raw = Path(path).read_bytes()
    parse_onnx(raw)
    session = load_session(raw)
    rows = {}
    for kind, name in NAMES.items():
        env = VisionEnv(opponent=kind, configs=EVALUATION_MAPS)

        def choose_action(_):
            return ACTIONS.index(predict(session, env.view())["direction"])

        rows[name] = duel_metrics(env, choose_action, EVALUATION_SEED, GAMES_PER_BOT)
    return rows
