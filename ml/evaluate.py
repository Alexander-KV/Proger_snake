"""Выбор и проверка контрольной модели на отдельных сериях карт."""

import argparse
from pathlib import Path

import torch
from sb3_contrib import MaskablePPO

from backend.training.bots import NAMES
from backend.training.maps import ArenaConfig
from backend.training.neural_policy import SHAPE
from ml.environment import SnakeArenaEnv
from ml.report import write_json

VALIDATION_SEED = 880_000
TEST_SEED = 990_000
MAPS = (
    ArenaConfig(width=11, height=9, tick_limit=100, obstacles=4, water=7),
    ArenaConfig(width=16, height=12, tick_limit=120, obstacles=8, water=15),
    ArenaConfig(width=19, height=13, tick_limit=140, obstacles=12, water=16, normal=6),
)


def duel_metrics(model, opponent, seed, games):
    env = SnakeArenaEnv(opponent=opponent, configs=MAPS)
    wins = draws = score = bot_score = ticks = alive = 0
    for i in range(games):
        obs, _ = env.reset(seed=seed + i)
        while not env.state.finished:
            action, _ = model.predict(
                obs, deterministic=True, action_masks=env.action_masks()
            )
            obs, *_ = env.step(action)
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


def load_policy(path):
    if path:
        return MaskablePPO.load(path, device="cpu")
    return MaskablePPO(
        "MlpPolicy",
        SnakeArenaEnv(),
        device="cpu",
        seed=42,
        n_steps=125,
        batch_size=25,
        policy_kwargs={"net_arch": list(SHAPE[1:-1]), "activation_fn": torch.nn.Tanh},
    )


def evaluate(path, seed, games):
    model = load_policy(path)
    print(f"Модель: {path or 'необученная'}", flush=True)
    rows = {}
    for kind, name in NAMES.items():
        row = rows[kind] = duel_metrics(model, kind, seed, games)
        print(
            f"{name}: {row['wins']}/{row['draws']}/{row['losses']}, "
            f"средний счёт {row['average_score']:.1f}",
            flush=True,
        )
    return rows


def rank(rows):
    match_points = sum(row["match_points"] for row in rows.values())
    score = sum(row["average_score"] for row in rows.values())
    return match_points, score


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--candidate", type=Path, action="append", required=True)
    parser.add_argument("--baseline", type=Path)
    parser.add_argument("--validation-games", type=int, default=20)
    parser.add_argument("--test-games", type=int, default=100)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    if not (1 <= args.validation_games <= 10_000 and 1 <= args.test_games <= 10_000):
        parser.error("Допустимо от 1 до 10 000 партий на соперника.")
    if len({path.stem for path in args.candidate}) != len(args.candidate):
        parser.error("Используйте разные имена для чекпоинтов.")
    torch.set_num_threads(1)
    screened = {
        path.stem: evaluate(path, VALIDATION_SEED, args.validation_games)
        for path in args.candidate
    }
    best = max(args.candidate, key=lambda path: rank(screened[path.stem]))
    print(
        f"Выбран чекпоинт {best} по победам и ничьим на отборочных картах", flush=True
    )
    result = {
        "selected": str(best),
        "validation_seed": VALIDATION_SEED,
        "test_seed": TEST_SEED,
        "validation": screened,
        "test": {"untrained": evaluate(None, TEST_SEED, args.test_games)},
    }
    if args.baseline:
        result["test"]["baseline"] = evaluate(args.baseline, TEST_SEED, args.test_games)
    result["test"]["selected"] = evaluate(best, TEST_SEED, args.test_games)
    write_json(args.output, result)


if __name__ == "__main__":
    main()
