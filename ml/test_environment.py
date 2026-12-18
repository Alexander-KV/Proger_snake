"""Проверки соответствия учебной среды игровому контракту."""

import unittest

import numpy as np
from gymnasium.utils.env_checker import check_env

from backend.training.neural_policy import ACTIONS, encode_observation
from backend.training.state import ArenaState, Snake, build_observation
from ml.environment import SnakeArenaEnv


class EnvironmentTest(unittest.TestCase):
    def setUp(self):
        self.env = SnakeArenaEnv()
        self.env.reset(seed=42)

    def test_gym_api_and_seed(self):
        check_env(self.env, skip_render_check=True)
        first, _ = self.env.reset(seed=99)
        state = self.env.state
        second, _ = self.env.reset(seed=99)
        self.assertEqual(self.env.state, state)
        np.testing.assert_array_equal(first, second)
        view = build_observation(state, self.env.agent_id)
        np.testing.assert_allclose(first, encode_observation(view))

    def duel(self, **options):
        self.env.agent_id = 1
        self.env.state = ArenaState(
            width=8,
            height=8,
            snakes=(
                Snake(id=1, name="Агент", body=((2, 2), (1, 2)), direction="RIGHT"),
                Snake(id=2, name="Бот", body=((5, 5), (6, 5)), direction="LEFT"),
            ),
            **options,
        )

    def test_water_forces_next_action(self):
        self.duel(water={(3, 2)})
        np.testing.assert_array_equal(self.env.action_masks(), [1, 1, 1, 0])
        self.env.step(ACTIONS.index("RIGHT"))
        np.testing.assert_array_equal(self.env.action_masks(), [0, 1, 0, 0])
        self.env.step(ACTIONS.index("UP"))
        self.assertEqual(self.env.agent.body[0], (3, 2))

    def test_death_is_terminal(self):
        self.duel(obstacles={(3, 2)})
        obs, reward, terminated, truncated, _ = self.env.step(ACTIONS.index("RIGHT"))
        self.assertTrue(terminated)
        self.assertFalse(truncated)
        self.assertLess(reward, 0)
        self.assertTrue(self.env.observation_space.contains(obs))

    def test_tick_limit_resolves_score_and_draw(self):
        for food, expected in [({}, 0), ({(3, 2): "normal"}, 3), ({(3, 2): "gold"}, 5)]:
            with self.subTest(food=food):
                self.duel(tick_limit=1, food=food)
                _, reward, terminated, truncated, _ = self.env.step(
                    ACTIONS.index("RIGHT")
                )
                self.assertEqual(
                    (reward, terminated, truncated), (expected, True, False)
                )
