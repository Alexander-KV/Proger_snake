"""Общее представление наблюдения для обучения и исполнения CNN."""

from backend.training.vision import DIRECTIONS

CHANNELS = (
    "своя голова",
    "своё тело",
    "соперник",
    "яблоко",
    "золотое яблоко",
    "препятствие",
    "вода",
    "яд",
    "щит",
    "за полем",
    "вне поля зрения",
)
SIDE = 11
AUX_SIZE = 8
CNN_SHAPE = (len(CHANNELS), 16, 32, 128, 4)
CNN_TAG = b"SA-CNN2:"
MAX_ONNX_BYTES = 512 * 1024


def encode_window(view):
    import numpy as np

    state = view["state"]
    radius = state["поле_зрения"]
    left, top, right, bottom = view["bounds"]
    center = SIDE // 2
    board = np.zeros((len(CHANNELS), SIDE, SIDE), dtype=np.float32)
    # Центральные 9×9 точные. Край объединяет все видимые смещения от 5.
    for y in range(-center, center + 1):
        for x in range(-center, center + 1):
            if max(abs(x), abs(y)) > radius:
                board[-1, y + center, x + center] = 1
            elif not (left <= x <= right and top <= y <= bottom):
                board[-2, y + center, x + center] = 1
    for x, y, label in view["cells"]:
        row = min(SIDE - 1, max(0, y + center))
        col = min(SIDE - 1, max(0, x + center))
        board[CHANNELS.index(label), row, col] = 1

    def scaled(value):
        return value / (value + 100)

    info = np.array(
        [
            *(
                state["направление_змейки"] == DIRECTIONS[action]
                for action in ("UP", "RIGHT", "DOWN", "LEFT")
            ),
            scaled(state["длина_змейки"]),
            scaled(state["очки"]),
            scaled(state["такт"]),
            scaled(state["осталось_тактов"]),
        ],
        dtype=np.float32,
    )
    return {"board": board, "info": info}


def load_session(model):
    import onnxruntime as ort

    options = ort.SessionOptions()
    options.intra_op_num_threads = 1
    options.inter_op_num_threads = 1
    options.enable_cpu_mem_arena = False
    options.graph_optimization_level = ort.GraphOptimizationLevel.ORT_DISABLE_ALL
    return ort.InferenceSession(model, options, providers=["CPUExecutionProvider"])


def predict(session, view):
    from math import isfinite
    from backend.training.neural_policy import ACTIONS

    inputs = {key: value[None] for key, value in encode_window(view).items()}
    scores = session.run(["scores"], inputs)[0][0]
    if not all(map(isfinite, scores)):
        raise ValueError("Недопустимые оценки CNN.")
    allowed = view["self"]["allowed_directions"]
    index = max(
        (i for i, action in enumerate(ACTIONS) if action in allowed),
        key=scores.__getitem__,
    )
    return {"direction": ACTIONS[index], "memory": None}
