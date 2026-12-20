"""Экспорт доверенной политики SB3 и создание тестовой модели."""

import argparse
import json
from pathlib import Path

from backend.neural.format import parse_model
from backend.training.neural_policy import (
    ACTIONS,
    FILLED_LAYERS,
    FORMAT_VERSION,
    OBSERVATION_VERSION,
    SHAPE,
)


def fixture_layers():
    layers = [
        {"weights": [[0.0] * inputs for _ in range(outputs)], "biases": [0.0] * outputs}
        for inputs, outputs in FILLED_LAYERS
    ]
    layers[-1]["biases"] = [4.0, 3.0, 2.0, 1.0]
    return layers


def ppo_layers(checkpoint: Path, maskable: bool):
    from stable_baselines3 import PPO
    from stable_baselines3.common.torch_layers import FlattenExtractor
    from torch import nn

    algorithm = PPO
    if maskable:
        from sb3_contrib import MaskablePPO

        algorithm = MaskablePPO
    model = algorithm.load(checkpoint, device="cpu")
    policy = model.policy
    if (
        model.observation_space.shape != (SHAPE[0],)
        or getattr(model.action_space, "n", None) != len(ACTIONS)
        or getattr(model.action_space, "start", None) != 0
        or type(policy.pi_features_extractor) is not FlattenExtractor
    ):
        raise ValueError(
            "Проверьте пространство наблюдений, действий и FlattenExtractor."
        )
    modules = [*policy.mlp_extractor.policy_net, policy.action_net]
    if [type(module) for module in modules] != [
        nn.Linear,
        nn.Tanh,
        nn.Linear,
        nn.Tanh,
        nn.Linear,
    ]:
        raise ValueError("Actor должен содержать два скрытых слоя Linear + Tanh.")
    return [
        {
            "weights": layer.weight.detach().cpu().tolist(),
            "biases": layer.bias.detach().cpu().tolist(),
        }
        for layer in modules[::2]
    ]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    fixture = commands.add_parser("fixture", help="Создать модель с тестовыми весами.")
    fixture.add_argument("output", type=Path)
    ppo = commands.add_parser("ppo", help="Экспортировать собственный checkpoint PPO.")
    ppo.add_argument("checkpoint", type=Path)
    ppo.add_argument("output", type=Path)
    ppo.add_argument("--name", required=True)
    ppo.add_argument("--maskable", action="store_true")
    args = parser.parse_args()
    try:
        layers = (
            fixture_layers()
            if args.command == "fixture"
            else ppo_layers(args.checkpoint, args.maskable)
        )
        contents = json.dumps(
            {
                "format": "snake-arena-model",
                "version": FORMAT_VERSION,
                "observation_version": OBSERVATION_VERSION,
                "name": args.name if args.command == "ppo" else "Тестовая политика",
                "architecture": SHAPE,
                "activation": "tanh",
                "actions": ACTIONS,
                "layers": layers,
            },
            ensure_ascii=False,
            separators=(",", ":"),
            allow_nan=False,
        ).encode("utf-8")
        parse_model(contents)
    except (ImportError, ValueError) as exc:
        parser.error(str(exc))
    args.output.write_bytes(contents)


if __name__ == "__main__":
    main()
