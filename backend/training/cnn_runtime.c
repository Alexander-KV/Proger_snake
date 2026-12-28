#include "onnxruntime_c_api.h"

// Один процесс обслуживает один ход. После ответа worker завершает процесс.
static const OrtApi *api;
static OrtSession *session;
static OrtMemoryInfo *memory;

#define CHECK(call) do { OrtStatus *error = (call); if (error) { \
    api->ReleaseStatus(error); return -1; } } while (0)

int prepare(const void *model, size_t size) {
    api = OrtGetApiBase()->GetApi(ORT_API_VERSION);
    if (!api) return -1;
    OrtEnv *env;
    OrtSessionOptions *options;
    CHECK(api->CreateEnv(ORT_LOGGING_LEVEL_ERROR, "arena", &env));
    CHECK(api->CreateSessionOptions(&options));
    CHECK(api->SetIntraOpNumThreads(options, 1));
    CHECK(api->SetInterOpNumThreads(options, 1));
    CHECK(api->DisableCpuMemArena(options));
    CHECK(api->SetSessionGraphOptimizationLevel(options, ORT_DISABLE_ALL));
    CHECK(api->CreateSessionFromArray(env, model, size, options, &session));
    CHECK(api->CreateCpuMemoryInfo(OrtDeviceAllocator, OrtMemTypeDefault, &memory));
    return 0;
}

int predict(float *board, float *info, float *scores) {
    const int64_t board_shape[] = {1, 11, 11, 11};
    const int64_t info_shape[] = {1, 8};
    const int64_t output_shape[] = {1, 4};
    const char *names[] = {"board", "info"};
    const char *outputs[] = {"scores"};
    OrtValue *inputs[2], *output;
    CHECK(api->CreateTensorWithDataAsOrtValue(memory, board, 1331 * sizeof(float),
        board_shape, 4, ONNX_TENSOR_ELEMENT_DATA_TYPE_FLOAT, &inputs[0]));
    CHECK(api->CreateTensorWithDataAsOrtValue(memory, info, 8 * sizeof(float),
        info_shape, 2, ONNX_TENSOR_ELEMENT_DATA_TYPE_FLOAT, &inputs[1]));
    CHECK(api->CreateTensorWithDataAsOrtValue(memory, scores, 4 * sizeof(float),
        output_shape, 2, ONNX_TENSOR_ELEMENT_DATA_TYPE_FLOAT, &output));
    CHECK(api->Run(session, NULL, names, (const OrtValue *const *)inputs, 2,
        outputs, 1, &output));
    return 0;
}
