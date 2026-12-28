import json
from base64 import b64encode
from math import isfinite
from backend.training.cnn import CNN_TAG

from backend.training.neural_policy import (
    ACTIONS,
    FILLED_LAYERS,
    FORMAT_VERSION,
    OBSERVATION_VERSION,
    PARAMETER_LIMIT,
    SHAPE,
    WEIGHTS,
    NeuralController,
)

UPLOAD_LIMIT = 512 * 1024
MODELS_PER_TEAM = 16


def unique_fields(pairs):
    fields = dict(pairs)
    if len(fields) != len(pairs):
        raise ValueError("JSON содержит повторяющиеся поля.")
    return fields


def invalid_constant(_value):
    raise ValueError("Веса и смещения должны быть конечными числами.")


def read_numbers(values, size):
    if type(values) is not list or len(values) != size:
        raise ValueError("Проверьте размеры матриц весов и векторов смещений.")
    for value in values:
        if (
            type(value) not in (int, float)
            or not -PARAMETER_LIMIT <= value <= PARAMETER_LIMIT
            or not isfinite(value)
        ):
            raise ValueError(
                f"Веса и смещения должны быть числами от −{PARAMETER_LIMIT} до {PARAMETER_LIMIT}."
            )
    return values


def parse_model(raw: bytes) -> tuple[str, bytes]:
    if len(raw) > UPLOAD_LIMIT:
        raise ValueError("Максимальный размер файла — 512 кб.")
    try:
        model = json.loads(
            raw.decode("utf-8"),
            object_pairs_hook=unique_fields,
            parse_constant=invalid_constant,
        )
    except (UnicodeError, json.JSONDecodeError, RecursionError) as exc:
        raise ValueError("Загрузите файл .snakeai с корректным JSON в UTF-8.") from exc
    if type(model) is not dict or set(model) != {
        "format",
        "version",
        "name",
        "observation_version",
        "architecture",
        "activation",
        "actions",
        "layers",
    }:
        raise ValueError(
            "В файле отсутствуют обязательные поля или есть неизвестные поля."
        )
    if (
        model["format"] != "snake-arena-model"
        or type(model["version"]) is not int
        or model["version"] != FORMAT_VERSION
        or type(model["observation_version"]) is not int
        or model["observation_version"] != OBSERVATION_VERSION
    ):
        raise ValueError("Версия формата или признаков модели не поддерживается.")
    architecture = model["architecture"]
    if (
        architecture != list(SHAPE)
        or not all(type(size) is int for size in architecture)
        or model["activation"] != "tanh"
        or model["actions"] != list(ACTIONS)
    ):
        raise ValueError(
            "Нужна модель 48 → 64 → 64 → 4 с активацией tanh и порядком UP, RIGHT, DOWN, LEFT."
        )
    name = model["name"]
    if (
        type(name) is not str
        or not 1 <= len(name.strip()) <= 80
        or not name.isprintable()
    ):
        raise ValueError("Введите название модели длиной от 1 до 80 символов.")
    layers = model["layers"]
    if type(layers) is not list or len(layers) != len(FILLED_LAYERS):
        raise ValueError("Модель должна содержать три полносвязных слоя.")
    flattened = []
    for layer, (inputs, outputs) in zip(layers, FILLED_LAYERS):
        if type(layer) is not dict or set(layer) != {"weights", "biases"}:
            raise ValueError("Каждый слой содержит только веса и смещения.")
        weights = layer["weights"]
        if type(weights) is not list or len(weights) != outputs:
            raise ValueError("Проверьте число строк в матрице весов.")
        for row in weights:
            flattened.extend(read_numbers(row, inputs))
        flattened.extend(read_numbers(layer["biases"], outputs))
    return name.strip(), WEIGHTS.pack(*flattened)


def controller_payload(parameters: bytes) -> NeuralController:
    cnn = len(parameters) != WEIGHTS.size and parameters.startswith(CNN_TAG)
    if cnn:
        parameters = parameters[len(CNN_TAG) :]
    return NeuralController(b64encode(parameters).decode("ascii"), cnn)
