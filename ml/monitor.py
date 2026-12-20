"""Локальная панель просмотра метрик и контрольной партии."""

import argparse
from functools import partial
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


class MonitorHandler(BaseHTTPRequestHandler):
    def __init__(self, *args, directory):
        self.directory = directory
        super().__init__(*args)

    def do_GET(self):
        files = {
            "/": (Path(__file__).with_suffix(".html"), "text/html"),
            "/progress.json": (self.directory / "progress.json", "application/json"),
            "/replay.json": (self.directory / "replay.json", "application/json"),
        }
        entry = files.get(self.path)
        if entry is None or not entry[0].is_file():
            self.send_error(404)
            return
        path, mime = entry
        data = path.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", f"{mime}; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, _format, *_args):
        pass


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--directory", type=Path, default=Path("data/ml/full"))
    parser.add_argument("--port", type=int, default=8877)
    args = parser.parse_args()
    handler = partial(MonitorHandler, directory=args.directory)
    with ThreadingHTTPServer(("127.0.0.1", args.port), handler) as server:
        print(f"http://127.0.0.1:{args.port}/", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
