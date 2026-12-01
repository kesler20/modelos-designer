import argparse
import json
import os
import shutil
import socket
from . import processes
import sys
import time
from contextlib import contextmanager
from pathlib import Path

import httpx
import uvicorn

from .workspace import PACKAGE, Workspace


@contextmanager
def prefect_service(project):
    configured = os.environ.get("PREFECT_API_URL")
    if configured:
        yield configured.rstrip("/")
        return
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    url = f"http://127.0.0.1:{port}/api"
    env = dict(
        os.environ,
        PREFECT_SERVER_ANALYTICS_ENABLED="false",
        PREFECT_SERVER_UI_API_URL=url,
        PREFECT_HOME=os.environ.get(
            "PREFECT_HOME", str(Path(project).resolve() / ".modelos" / "prefect")
        ),
    )
    process = processes.launch(
        [
            sys.executable,
            "-m",
            "uvicorn",
            "prefect.server.api.server:create_app",
            "--factory",
            "--host",
            "127.0.0.1",
            "--port",
            str(port),
        ],
        env=env,
    )
    try:
        with httpx.Client(timeout=1, trust_env=False) as client:
            for _ in range(180):
                if process.poll() is not None:
                    raise RuntimeError("Local Prefect server exited during startup")
                try:
                    if client.get(url + "/health").is_success:
                        break
                except httpx.TransportError:
                    pass
                time.sleep(0.5)
            else:
                raise RuntimeError("Local Prefect server startup timed out")
        yield url
    finally:
        processes.stop(process)


def main():
    parser = argparse.ArgumentParser(prog="modelos")
    commands = parser.add_subparsers(dest="command", required=True)
    serve = commands.add_parser("serve")
    serve.add_argument("--port", type=int, default=3001)
    serve.add_argument("--project", type=Path, default=Path.cwd())
    node = commands.add_parser("node").add_subparsers(dest="action", required=True)
    register = node.add_parser("register")
    register.add_argument("--file", type=Path)
    register.add_argument("--request")
    register.add_argument("--name")
    register.add_argument(
        "--category", choices=["connector", "transformation"], default="transformation"
    )
    register.add_argument("--approve", action="store_true")
    skill = commands.add_parser("skill").add_subparsers(dest="action", required=True)
    install = skill.add_parser("install")
    install.add_argument("agent", choices=["claude", "codex"])
    args = parser.parse_args()
    if args.command == "serve":
        from .server import application

        # Initialise the project before Prefect creates its database directory.
        app_store = Workspace(args.project)
        app_store.engine.close()
        with prefect_service(args.project) as api:
            os.environ["MODEL_OS_API_URL"] = f"http://127.0.0.1:{args.port}"
            server = uvicorn.Server(
                uvicorn.Config(
                    application(args.project, api), host="127.0.0.1", port=args.port
                )
            )
            if os.name == "nt":
                import signal

                signal.signal(signal.SIGBREAK, server.handle_exit)
            server.run()
        return
    if args.command == "skill":
        root = ".claude" if args.agent == "claude" else ".agents"
        file = Path(root) / "skills/modelos/SKILL.md"
        file.parent.mkdir(parents=True, exist_ok=True)
        source = PACKAGE / "skill/SKILL.md"
        if file.exists() and file.read_bytes() != source.read_bytes():
            parser.error(f"Existing skill differs at {file}")
        shutil.copyfile(source, file)
        print(file)
        return
    store = Workspace(Path.cwd())
    try:
        with store.lock:
            key = args.request
            if args.file:
                file = args.file.resolve(strict=True)
                if not key:
                    request = store.request(
                        dict(
                            name=args.name or file.stem,
                            category=args.category,
                            prompt="Register " + file.name,
                        )
                    )
                    key = request["id"]
                source = (
                    file.relative_to(store.root).as_posix()
                    if file.is_relative_to(store.root / "sources") and not args.request
                    else None
                )
                record = store.stage(key, file.read_bytes().decode("utf-8"), source)
            elif not key or not args.approve:
                parser.error("Specify --file, or --request ID --approve")
            if args.approve:
                record = store.approve(key)
            print(json.dumps(record, indent=2))
    finally:
        store.engine.close()
