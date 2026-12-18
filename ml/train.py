"""Обучение MaskablePPO с сохранением весов и оптимизатора."""

import argparse
from itertools import pairwise
from pathlib import Path
from time import perf_counter

import torch
from sb3_contrib import MaskablePPO
from stable_baselines3.common.env_util import make_vec_env
from stable_baselines3.common.vec_env import SubprocVecEnv

from backend.training.maps import ArenaConfig
from backend.training.neural_policy import SHAPE
from ml.curriculum import STAGES, Stage
from ml.environment import SnakeArenaEnv
from ml.report import TrainingReport

ENV_COUNT = 4
ROLLOUT_STEPS = 125


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--steps", type=int, default=10_000, help="Дополнительные шаги")
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--resume", type=Path, help="Свой доверенный чекпоинт .zip")
    parser.add_argument("--output", type=Path, default=Path("data/ml"))
    parser.add_argument("--device", choices=("cpu", "cuda"), default="cpu")
    parser.add_argument(
        "--subprocess", action="store_true", help="Отдельный процесс для каждой арены"
    )
    parser.add_argument("--envs", type=int, default=ENV_COUNT)
    parser.add_argument(
        "--curriculum", action="store_true", help="Менять карты и соперников по этапам"
    )
    parser.add_argument("--checkpoint-every", type=int)
    parser.add_argument(
        "--watch", action="store_true", help="Писать метрики и повторы для панели"
    )
    args = parser.parse_args()
    if args.device == "cuda" and not torch.cuda.is_available():
        parser.error("CUDA недоступна в текущем окружении PyTorch.")
    if args.envs < 1:
        parser.error("Требуется не менее одной арены.")
    torch.set_num_threads(1)
    model = MaskablePPO.load(args.resume, device=args.device) if args.resume else None
    block = (model.n_steps if model else ROLLOUT_STEPS) * args.envs
    start = model.num_timesteps if model else 0
    target = start + args.steps
    checkpoint_every = (
        args.steps if args.checkpoint_every is None else args.checkpoint_every
    )
    if any(n <= 0 or n % block for n in (args.steps, checkpoint_every)):
        parser.error(
            f"Бюджет и интервал сохранения должны быть положительными и кратными {block}."
        )
    stages = (
        STAGES
        if args.curriculum
        else (Stage(target, "Стандартное поле", (ArenaConfig(),), ("random",)),)
    )
    phases = []
    for stage in stages:
        if stage.limit <= start:
            continue
        phases.append((stage, min(stage.limit, target)))
        if stage.limit >= target:
            break
    if not phases or phases[-1][1] != target:
        parser.error(f"Последний этап завершается на шаге {stages[-1].limit}.")
    boundaries = [start, *(end for _, end in phases)]
    if any((end - begin) % block for begin, end in pairwise(boundaries)):
        parser.error("Граница этапа должна совпадать с завершением сбора данных.")
    schedule = [
        (stage, list(range(begin + checkpoint_every, end, checkpoint_every)) + [end])
        for (stage, end), begin in zip(phases, boundaries)
    ]
    args.output.mkdir(parents=True, exist_ok=True)
    for _, steps in schedule:
        for step in steps:
            path = args.output / f"snake-{step}.zip"
            if path.exists():
                parser.error(
                    f"{path} уже существует. Выберите другой каталог --output."
                )
    report = TrainingReport(args.output, start, target) if args.watch else None
    if report and model:
        report.saved(model)
    print(f"MaskablePPO, {args.device.upper()}. С шага {start} до {target}", flush=True)
    begin = perf_counter()
    try:
        for stage, steps in schedule:
            seed = args.seed + (model.num_timesteps if model else 0)
            env = make_vec_env(
                SnakeArenaEnv,
                n_envs=args.envs,
                seed=seed,
                vec_env_cls=SubprocVecEnv if args.subprocess else None,
                env_kwargs={"configs": stage.configs, "opponents": stage.opponents},
            )
            try:
                if model is None:
                    model = MaskablePPO(
                        "MlpPolicy",
                        env,
                        device=args.device,
                        seed=seed,
                        n_steps=ROLLOUT_STEPS,
                        batch_size=50,
                        policy_kwargs={
                            "net_arch": list(SHAPE[1:-1]),
                            "activation_fn": torch.nn.Tanh,
                        },
                    )
                else:
                    if model.n_envs == env.num_envs:
                        model.set_env(env)
                    else:
                        model = MaskablePPO.load(
                            args.resume, env=env, device=args.device
                        )
                    model.set_random_seed(seed)
                    if model.ep_info_buffer is not None:
                        model.ep_info_buffer.clear()
                if report:
                    report.phase = stage.title
                for step in steps:
                    current = model.num_timesteps
                    interval_start = perf_counter()
                    model.learn(
                        total_timesteps=step - current,
                        reset_num_timesteps=False,
                        callback=report,
                    )
                    interval = perf_counter() - interval_start
                    if model.num_timesteps != step:
                        raise RuntimeError(
                            f"Выполнено {model.num_timesteps} шагов вместо {step}."
                        )
                    path = args.output / f"snake-{step}.zip"
                    scratch = path.with_suffix(".tmp.zip")
                    model.save(scratch)
                    scratch.replace(path)
                    if report:
                        report.saved(model)
                    print(
                        f"{step}: {(step - current) / interval:.1f} шаг/с. Чекпоинт {path}",
                        flush=True,
                    )
            finally:
                env.close()
    except BaseException:
        if report:
            report.status("Обучение прервано")
        raise
    elapsed = perf_counter() - begin
    if report:
        report.status("Обучение завершено")
    print(f"{args.steps} шагов за {elapsed:.3f} с, {args.steps / elapsed:.1f} шаг/с")


if __name__ == "__main__":
    main()
