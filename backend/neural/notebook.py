"""Блокнот переносит в Colab только перечисленные модули игрового движка."""

import json
from pathlib import Path

MODULES = (
    "backend/training/geometry.py",
    "backend/training/vision.py",
    "backend/training/state.py",
    "backend/training/maps.py",
    "backend/training/engine.py",
    "backend/training/bots.py",
    "backend/training/neural_policy.py",
    "backend/training/cnn.py",
    "backend/neural/onnx_model.py",
    "ml/environment.py",
    "ml/curriculum.py",
    "ml/cnn.py",
)


def make_notebook():
    cells = []

    def add(source, kind="code"):
        cell = {"cell_type": kind, "metadata": {}, "source": source.splitlines(True)}
        if kind == "code":
            cell.update(execution_count=None, outputs=[])
        cells.append(cell)

    add(
        """# Snake Arena · обучение свёрточной сети
В Google Colab выберите **Среда выполнения → Выполнить все**.
Для первого запуска хватит CPU. В конце скачается snake.onnx.
Если браузер заблокировал загрузку, откройте «Файлы» слева и скачайте snake.onnx.
Сохраните файл до отключения среды Colab.

## 1. Настройки эксперимента
Для быстрой проверки выберите 500 шагов. Для первого обучения попробуйте 10 000.
Число шагов должно быть кратно 500. Seed задаёт начальную случайность эксперимента.

Карты `mixed` — набор из компактной, стандартной и широкой. Можно выбрать
один тип, в том числе `open` — поле без препятствий, воды и яда.
Соперник `mixed` — смесь ботов, в которой чаще встречается Food Hunter.
`random` выбирает случайный допустимый ход, `hunter` ищет еду,
`pathfinding` учитывает достижимость еды, `survival` ищет свободную область.""",
        "markdown",
    )
    add(
        "# @title Основные настройки\n"
        'name = "Моя змейка" # @param {type:"string"}\n'
        'steps = 10000 # @param {type:"integer"}\n'
        'seed = 42 # @param {type:"integer"}\n'
        'device = "cpu" # @param ["cpu", "cuda"]\n'
        'maps = "mixed" # @param ["mixed", "open", "compact", "standard", "wide"]\n'
        'opponent = "mixed" # @param ["mixed", "random", "hunter", "pathfinding", "survival"]\n'
        "if not name.isprintable() or not name.strip() or len(name) > 80:\n"
        '    raise ValueError("Введите имя от 1 до 80 символов.")\n'
        "if steps < 500 or steps % 500:\n"
        '    raise ValueError("Число шагов должно быть кратно 500.")\n'
        "if not 0 <= seed < 2**32 - 3:\n"
        '    raise ValueError("Seed должен быть от 0 до 4294967292.")'
    )
    add(
        """### Награды
Настройки ниже меняют цель **обучения**. Очки матча остаются прежними.
Штрафы вводите положительными числами — они вычитаются из награды.
В конце партии применяется один результат. За гибель используется штраф за
гибель, за проигрыш с живой змейкой — штраф за проигрыш.

**Первый эксперимент.** Обучите модель с настройками по умолчанию. Затем
задайте другое имя и поменяйте только штраф за гибель с 2 на 4. Сохраните
тот же seed, карты, ботов и число шагов. Сравните игровые очки, победы и
выживания в таблице второго запуска.""",
        "markdown",
    )
    add(
        "# @title Награды\n"
        'apple = 1.0 # @param {type:"number"}\n'
        'gold = 3.0 # @param {type:"number"}\n'
        'victory = 2.0 # @param {type:"number"}\n'
        'death_penalty = 2.0 # @param {type:"number"}\n'
        'loss_penalty = 2.0 # @param {type:"number"}'
    )
    add(
        """### Настройки MaskablePPO
`learning_rate` задаёт размер обновлений весов. Чем ближе `gamma` к 1,
тем больше значение будущих наград. `ent_coef` поощряет разнообразие
ходов во время обучения. Начните со значений по умолчанию и меняйте по
одному параметру за эксперимент.""",
        "markdown",
    )
    add(
        "# @title Дополнительные настройки MaskablePPO\n"
        'learning_rate = 0.0003 # @param {type:"number"}\n'
        'gamma = 0.99 # @param {type:"number"}\n'
        'ent_coef = 0.0 # @param {type:"number"}'
    )
    add(
        """## 2. Установка и игровой движок
В блокнот включены исходники той версии арены, с которой вы его скачали.
После обновления правил скачайте новый блокнот.""",
        "markdown",
    )
    add(
        '%pip install -q "sb3-contrib==2.9.2" "stable-baselines3==2.9.2" "gymnasium==1.4.0" "pydantic>=2.10,<3" onnx==1.20.1 onnxruntime==1.24.4 pandas'
    )
    root = Path(__file__).resolve().parents[2]
    setup = [
        "# @title Подготовить модули арены",
        "import sys, tempfile",
        "from pathlib import Path",
        "arena = Path(tempfile.mkdtemp())",
        "sys.path.insert(0, str(arena))",
    ]
    for path in MODULES:
        source = (root / path).read_text(encoding="utf-8")
        setup.extend(
            [
                f"module = arena / {path!r}",
                "module.parent.mkdir(exist_ok=True, parents=True)",
                "module.parent.joinpath('__init__.py').touch()",
                f"module.write_text({source!r}, encoding='utf-8')",
            ]
        )
    add("\n".join(setup))
    add(
        """## Что получает нейросеть за один такт
Запустите эту ячейку после подготовки модулей. Она показывает один реальный
ход отдельной необученной CNN и награду из движка. Веса в этой ячейке не
обновляются. Выберите номер канала `channel`, чтобы посмотреть разные
слои `board`. Канал 3 показывает обычные яблоки.""",
        "markdown",
    )
    add("""# @title Посмотреть один такт
channel = 0 # @param {type:"integer"}

from torch import nn, set_num_threads
from sb3_contrib import MaskablePPO
from backend.training.neural_policy import ACTIONS
from backend.training.vision import DIRECTIONS
from ml.cnn import ArenaCNN, VisionEnv
from ml.environment import TrainingRewards
from backend.training.cnn import CHANNELS

if not 0 <= channel < len(CHANNELS):
    raise ValueError("Выберите номер канала от 0 до 10.")

set_num_threads(1)
demo = VisionEnv(rewards=TrainingRewards(
    apple=apple, gold=gold, victory=victory,
    death_penalty=death_penalty, loss_penalty=loss_penalty,
))
try:
    agent_demo = MaskablePPO(
        "MultiInputPolicy", demo, device="cpu", seed=42, n_steps=2, batch_size=2,
        policy_kwargs=dict(features_extractor_class=ArenaCNN,
                           net_arch=[128], activation_fn=nn.ReLU),
    )
    obs, _ = demo.reset(seed=42)
    print("Каналы board:", dict(enumerate(CHANNELS)))
    print("Размер board (каналы, строки, столбцы):", obs["board"].shape)
    print(f"Канал {channel} — {CHANNELS[channel]}. Голова в строке 5, столбце 5 (от нуля).")
    for row in obs["board"][channel]:
        print(" ".join(str(int(cell)) for cell in row))
    print("info (вверх, вправо, вниз, влево, длина, очки, такт, остаток):")
    print([round(float(value), 4) for value in obs["info"]])
    print("Текущее направление:", DIRECTIONS[demo.agent.direction])
    mask = demo.action_masks()
    print("Допустимые ходы:", ", ".join(DIRECTIONS[a] for a, ok in zip(ACTIONS, mask) if ok))
    action, _ = agent_demo.predict(obs, deterministic=True, action_masks=mask)
    print("Выбранный ход:", DIRECTIONS[ACTIONS[int(action)]])
    before = demo.agent.score
    after_obs, reward, finished, _, _ = demo.step(action)
    print("Награда за ход:", reward)
    print("Игровые очки:", before, "→", demo.agent.score)
    print("Партия завершилась:", "да" if finished else "нет")
    if demo.agent.alive:
        print("Направление в новом info:", after_obs["info"][:4].tolist())
finally:
    demo.close()""")
    add(
        """## 3. Обучение и проверка
Свёрточная сеть обрабатывает клетки вокруг головы. MaskablePPO обновляет
веса сети по результатам партий, учитывая запрет разворота и движение в воде.
В журнале `total_timesteps` показывает выполненные шаги, `ep_rew_mean` —
среднюю учебную награду. После обучения программа сверит ходы PyTorch и ONNX.

Готовый ONNX играет 32 контрольные партии — по 8 с каждым из четырёх
штатных ботов. Карты и начальные позиции одинаковы для всех моделей.
Сравнивайте игровые очки, победы и выживания. Учебная награда зависит
от заданных коэффициентов. Таблица сравнения сохраняет прогоны только
пока активна среда Colab. Для проверки устойчивости повторите сравнение
с несколькими seed обучения.""",
        "markdown",
    )
    add("""model_path = None
from IPython.display import display
from pandas import DataFrame
from ml.cnn import TrainingOptions, evaluate_onnx, train
from ml.environment import TrainingRewards

rewards = TrainingRewards(apple=apple, gold=gold, victory=victory,
                          death_penalty=death_penalty, loss_penalty=loss_penalty)
options = TrainingOptions(maps=maps, opponent=opponent, rewards=rewards,
                          learning_rate=learning_rate, gamma=gamma, ent_coef=ent_coef)
train(steps=steps, name=name, seed=seed, device=device, options=options)
results = evaluate_onnx("snake.onnx")

print("Контрольные партии текущей модели")
columns = {
    "games": "Партий", "wins": "Побед", "draws": "Ничьих", "losses": "Поражений",
    "average_score": "Средний счёт", "survived": "Выживаний",
}
display(DataFrame.from_dict(results, orient="index")[list(columns)].rename(columns=columns))

games = sum(row["games"] for row in results.values())
history = globals().setdefault("experiment_history", [])
history.append({
    "Модель": name, "Шаги": steps, "Seed": seed, "Карты": maps, "Бот": opponent,
    "Яблоко": apple, "Золотое": gold, "Победа": victory,
    "Штраф за гибель": death_penalty, "Штраф за проигрыш": loss_penalty,
    "Скорость обучения": learning_rate, "Gamma": gamma, "Энтропия": ent_coef,
    "Средний счёт": round(sum(row["average_score"] * row["games"] for row in results.values()) / games, 2),
    "Победы, %": round(100 * sum(row["wins"] for row in results.values()) / games, 1),
    "Выживания, %": round(100 * sum(row["survived"] for row in results.values()) / games, 1),
})
print("Сравнение прогонов в этой сессии")
display(DataFrame(history))
model_path = Path("snake.onnx")
print("Модель готова. Размер файла, байт", model_path.stat().st_size)""")
    add(
        """## 4. Скачать и сыграть
В Snake Arena откройте **Алгоритм → Нейросеть → Выбрать файл**, загрузите snake.onnx.
Нажмите «Проверить модель» и запустите тест. Для участия в раунде нажмите «Использовать в матче».""",
        "markdown",
    )
    add(
        "from google.colab import files\n"
        'if globals().get("model_path") is None:\n'
        '    raise RuntimeError("Сначала завершите ячейку обучения и проверки.")\n'
        "files.download(str(model_path))"
    )
    return json.dumps(
        {
            "nbformat": 4,
            "nbformat_minor": 4,
            "cells": cells,
            "metadata": {
                "kernelspec": {
                    "name": "python3",
                    "display_name": "Python 3",
                    "language": "python",
                }
            },
        },
        ensure_ascii=False,
        indent=1,
    )
