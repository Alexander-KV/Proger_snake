"""Запись метрик и контрольного повтора для локальной панели."""

import json
from pathlib import Path
from statistics import mean
from time import perf_counter, sleep

from stable_baselines3.common.callbacks import BaseCallback

from backend.training.maps import ArenaConfig
from backend.training.state import arena_view
from ml.environment import SnakeArenaEnv


def write_json(path: Path, data):
    scratch = path.with_suffix(".tmp")
    scratch.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    for attempt in range(5):
        try:
            scratch.replace(path)
            return
        except PermissionError:
            if attempt == 4:
                raise
            # Windows может задержать замену, пока браузер читает предыдущий снимок.
            sleep(0.03)


def write_replay(directory, model):
    env = SnakeArenaEnv(configs=(ArenaConfig(tick_limit=100),), opponent="hunter")
    observation, _ = env.reset(seed=334_877)
    frames = [arena_view(env.state)]
    while not env.state.finished:
        action, _ = model.predict(
            observation, deterministic=True, action_masks=env.action_masks()
        )
        observation, *_ = env.step(action)
        frames.append(arena_view(env.state))
    write_json(
        directory / "replay.json",
        {"step": model.num_timesteps, "agent_id": env.agent_id, "frames": frames},
    )


class TrainingReport(BaseCallback):
    def __init__(self, directory, start, target):
        super().__init__()
        self.path = directory / "progress.json"
        previous = (
            json.loads(self.path.read_text(encoding="utf-8"))
            if self.path.is_file()
            else {}
        )
        self.data = {
            "start": previous.get("start", start),
            "target": target,
            "saved": previous.get("saved", start),
            "history": [
                point for point in previous.get("history", []) if point["step"] <= start
            ],
        }
        self.phase = ""
        self.status("Обучение")

    def status(self, value):
        self.data["status"] = value
        write_json(self.path, self.data)

    def saved(self, model):
        self.data["saved"] = model.num_timesteps
        self.status("Обучение")
        write_replay(self.path.parent, model)

    def _on_training_start(self):
        self.last_step = self.model.num_timesteps
        self.last_time = perf_counter()

    def _on_step(self):
        return True

    def _on_rollout_start(self):
        if self.model.num_timesteps - self.last_step >= 2_000:
            self.sample()

    def _on_training_end(self):
        if self.model.num_timesteps > self.last_step:
            self.sample()

    def sample(self):
        now = perf_counter()
        step = self.model.num_timesteps
        point = {
            "step": step,
            "phase": self.phase,
            "device": self.model.device.type,
            "fps": round((step - self.last_step) / (now - self.last_time), 1),
            "reward": round(mean(info["r"] for info in self.model.ep_info_buffer), 3)
            if self.model.ep_info_buffer
            else None,
        }
        self.data["history"].append(point)
        self.status("Обучение")
        self.last_step, self.last_time = step, now
