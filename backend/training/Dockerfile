FROM python:3.13-slim-bookworm AS cnn
WORKDIR /build
RUN apt-get update && apt-get install -y --no-install-recommends gcc libc6-dev \
    && pip install --no-deps --no-cache-dir onnxruntime==1.24.4 \
    && cp /usr/local/lib/python3.13/site-packages/onnxruntime/capi/libonnxruntime.so.1.24.4 libonnxruntime.so.1
ADD --checksum=sha256:9ed0d7054a4e74249467365b25b415d36f51a44a6349e2a994a1812e4723d1e2 https://raw.githubusercontent.com/microsoft/onnxruntime/v1.24.4/include/onnxruntime/core/session/onnxruntime_c_api.h ./
ADD --checksum=sha256:e94ac3490697bdb107844fa9d403952ee7136134132a057eae5c1207b57ce352 https://raw.githubusercontent.com/microsoft/onnxruntime/v1.24.4/include/onnxruntime/core/session/onnxruntime_ep_c_api.h ./
COPY cnn_runtime.c .
RUN gcc -shared -fPIC -O2 -Werror cnn_runtime.c -L. -l:libonnxruntime.so.1 -Wl,-rpath,/app -o cnn_runtime.so

FROM python:3.13-slim-bookworm

RUN apt-get update \
    && apt-get install -y --no-install-recommends libseccomp2 libgomp1 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY --from=cnn /build/libonnxruntime.so.1 /build/cnn_runtime.so /app/
COPY bots.py geometry.py neural_policy.py cnn.py protocol.py runner.py vision.py worker.py /app/backend/training/
RUN python -m compileall -q /usr/local/lib/python3.13 /app/backend/training
USER 65532:65532
ENTRYPOINT ["python", "-B", "-m", "backend.training.runner"]
