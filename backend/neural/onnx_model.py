"""Общий граф CNN для Colab и строгой проверки загружаемых моделей."""

import numpy as np
from google.protobuf.message import DecodeError
from onnx import ModelProto, TensorProto, helper, numpy_helper

from backend.training.cnn import AUX_SIZE, CHANNELS, CNN_TAG, MAX_ONNX_BYTES, SIDE

SHAPES = {
    "conv1.weight": (16, len(CHANNELS), 3, 3),
    "conv1.bias": (16,),
    "conv2.weight": (32, 16, 3, 3),
    "conv2.bias": (32,),
    "hidden.weight": (128, 32 * 3 * 3 + AUX_SIZE),
    "hidden.bias": (128,),
    "action.weight": (4, 128),
    "action.bias": (4,),
}


def build_model(name, arrays):
    node = helper.make_node
    tensor = helper.make_tensor_value_info
    graph = helper.make_graph(
        [
            node("Conv", ["board", "conv1.weight", "conv1.bias"], ["c1"]),
            node("Relu", ["c1"], ["r1"]),
            node("Conv", ["r1", "conv2.weight", "conv2.bias"], ["c2"], pads=[1] * 4),
            node("Relu", ["c2"], ["r2"]),
            node("AveragePool", ["r2"], ["pool"], kernel_shape=[3, 3], strides=[3, 3]),
            node("Flatten", ["pool"], ["flat"]),
            node("Concat", ["flat", "info"], ["features"], axis=1),
            node("Gemm", ["features", "hidden.weight", "hidden.bias"], ["h"], transB=1),
            node("Relu", ["h"], ["r3"]),
            node("Gemm", ["r3", "action.weight", "action.bias"], ["scores"], transB=1),
        ],
        name,
        [
            tensor("board", TensorProto.FLOAT, [1, len(CHANNELS), SIDE, SIDE]),
            tensor("info", TensorProto.FLOAT, [1, AUX_SIZE]),
        ],
        [tensor("scores", TensorProto.FLOAT, [1, 4])],
        initializer=[numpy_helper.from_array(arrays[key], key) for key in SHAPES],
    )
    return helper.make_model(
        graph,
        ir_version=9,
        opset_imports=[helper.make_opsetid("", 17)],
        producer_name="Snake Arena CNN v2",
    )


def parse_onnx(raw):
    if len(raw) > MAX_ONNX_BYTES:
        raise ValueError("Максимальный размер — 512 КиБ.")
    model = ModelProto()
    try:
        model.ParseFromString(raw)
    except DecodeError as exc:
        raise ValueError("Не удалось прочитать файл ONNX.") from exc
    name = model.graph.name
    if not name.isprintable() or not 1 <= len(name.strip()) <= len(name) <= 80:
        raise ValueError("Введите имя модели длиной от 1 до 80 символов.")
    arrays = {}
    for value in model.graph.initializer:
        shape = SHAPES.get(value.name)
        if (
            not shape
            or value.name in arrays
            or tuple(value.dims) != shape
            or value.data_type != TensorProto.FLOAT
            or value.external_data
            or len(value.raw_data) != 4 * np.prod(shape)
        ):
            raise ValueError("Некорректные веса CNN. Используйте блокнот Snake Arena.")
        weights = np.frombuffer(value.raw_data, dtype="<f4").reshape(shape)
        if not np.isfinite(weights).all() or (np.abs(weights) > 64).any():
            raise ValueError(
                "Параметры CNN должны быть конечными числами от −64 до 64."
            )
        arrays[value.name] = weights
    if arrays.keys() != SHAPES.keys():
        raise ValueError("Неполный набор параметров CNN.")
    # Исполнитель получает только пересобранный граф с известными операциями.
    canonical = build_model(name, arrays)
    if model != canonical:
        raise ValueError("Поддерживается граф CNN v2 из блокнота Snake Arena.")
    return name.strip(), CNN_TAG + canonical.SerializeToString()
