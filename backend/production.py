from fastapi import HTTPException
from fastapi.staticfiles import StaticFiles

from backend.main import create_app
from backend.training.executor import Executor, ExecutorUnavailable

executor = Executor()
app = create_app(executor=executor)


@app.get("/api/health", include_in_schema=False)
async def health():
    try:
        await executor.ready()
    except ExecutorUnavailable as exc:
        raise HTTPException(503, "Исполнитель недоступен") from exc
    return {"status": "ok"}


app.mount("/", StaticFiles(directory="dist", html=True))
