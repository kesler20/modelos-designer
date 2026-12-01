"""Exercise an installed wheel or sdist outside the source tree."""

import os
import shutil
import socket
import subprocess
import signal
import sys
import sysconfig
import tempfile
import time
from pathlib import Path

import httpx


def wait(check, seconds=150):
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        try:
            value = check()
        except httpx.ConnectError:
            value = None
        if value:
            return value
        time.sleep(0.5)
    raise TimeoutError("Timed out waiting for installed designer")


def smoke():
    with tempfile.TemporaryDirectory() as temp:
        project = Path(temp)
        env = dict(
            os.environ,
            PREFECT_HOME=str(project / "prefect"),
            PREFECT_SERVER_ANALYTICS_ENABLED="false",
            PYTHONUTF8="1",
        )
        env["PATH"] = str(Path(sys.executable).parent)
        if os.name == "nt":
            env["PATH"] += os.pathsep + str(Path(os.environ["SystemRoot"]) / "System32")
        assert not shutil.which("node", path=env["PATH"]) and not shutil.which(
            "pnpm", path=env["PATH"]
        )
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
        client = httpx.Client(
            base_url=f"http://127.0.0.1:{port}", timeout=90, trust_env=False
        )
        executable = Path(sysconfig.get_path("scripts")) / (
            "modelos.exe" if os.name == "nt" else "modelos"
        )

        def start():
            return subprocess.Popen(
                [executable, "serve", "--port", str(port)],
                cwd=project,
                env=env,
                creationflags=subprocess.CREATE_NEW_PROCESS_GROUP
                if os.name == "nt"
                else 0,
            )

        def stop(process):
            process.send_signal(
                signal.CTRL_BREAK_EVENT if os.name == "nt" else signal.SIGINT
            )
            process.wait(timeout=30)

        def post(path, body):
            response = client.post(path, json=body)
            assert response.is_success, (response.status_code, response.text)
            return response.json()

        process = start()
        try:
            health = wait(lambda: client.get("/v1/health").json())
            assert "/assets/" in client.get("/").text
            request = post(
                "/v1/nodes",
                dict(
                    name="Square",
                    namespace="",
                    category="transformation",
                    prompt="Square a number",
                ),
            )
            stop(process)
            process = start()
            wait(lambda: client.get("/v1/health").json())
            health = client.get("/v1/health").json()
            assert (
                client.get("/v1/requests/" + request["id"]).json()["status"] == "queued"
            )
            for agent, folder in [("claude", ".claude"), ("codex", ".agents")]:
                subprocess.run(
                    [executable, "skill", "install", agent],
                    cwd=project,
                    env=env,
                    check=True,
                )
                assert (project / folder / "skills/modelos/SKILL.md").is_file()
            rejection = post(
                "/v1/nodes",
                dict(name="Reject", category="transformation", prompt="Reject me"),
            )
            endpoint = "/v1/requests/" + rejection["id"]
            proposal = {"files": [{"content": "def main() -> int:\n    return 1\n"}]}
            assert post(endpoint + "/submit", proposal)["status"] == "review"
            assert post(endpoint + "/submit", proposal)["status"] == "review"
            post(endpoint + "/reject", {"error": "Rejected"})
            assert all(
                n["id"] != rejection["id"] for n in client.get("/v1/nodes").json()
            )
            assert (
                client.post(
                    "/v1/requests/" + rejection["id"] + "/approve", json={}
                ).status_code
                == 400
            )
            # The queue is durable and this agent works without any provider credentials.
            source = project / "candidate.py"
            source.write_text("def main(x: int) -> int:\n    return x*x\n")
            subprocess.run(
                [
                    executable,
                    "node",
                    "register",
                    "--request",
                    request["id"],
                    "--file",
                    source,
                ],
                cwd=project,
                env=env,
                check=True,
            )
            assert (
                client.get("/v1/requests/" + request["id"]).json()["status"] == "review"
            )
            approved = post("/v1/requests/" + request["id"] + "/approve", {})
            assert post("/v1/requests/" + request["id"] + "/approve", {}) == approved
            nodes = {n["name"]: n["id"] for n in client.get("/v1/nodes").json()}

            def node(key, kind, **fields):
                return dict(
                    id=key, name=key, kind=kind, breakpoint=False, ui={}, **fields
                )

            def edge(key, a, aport, b, bport):
                return {
                    "id": key,
                    "from": {"node": a, "port": aport},
                    "to": {"node": b, "port": bport},
                    "ui": {},
                }

            workflow = dict(
                id="smoke",
                version=1,
                name="Smoke",
                src="generated/workflows/smoke.py:execute",
                ui={},
                nodes=[
                    node("a", "variable", port="value", schema="integer", value=2),
                    node("b", "variable", port="value", schema="integer", value=3),
                    node("add", "node", definition_id=nodes["Add Node"], config={}),
                    node(
                        "multiply",
                        "node",
                        definition_id=nodes["Multiply Node"],
                        config={},
                    ),
                    node("square", "node", definition_id=approved["id"], config={}),
                    node("answer", "output", port="value"),
                ],
                edges=[
                    edge("1", "a", "value", "add", "a"),
                    edge("2", "b", "value", "add", "b"),
                    edge("3", "add", "result", "multiply", "a"),
                    edge("4", "b", "value", "multiply", "b"),
                    edge("5", "multiply", "result", "square", "x"),
                    edge("6", "square", "result", "answer", "value"),
                ],
            )
            assert (
                client.post("/v1/workflows/run", json=workflow).json()["code"]
                == "WORKFLOW_COMPILATION_REQUIRED"
            )
            post("/v1/workflows/generate", workflow)
            code = project / ".modelos/generated/workflows/smoke.py"
            first = code.read_bytes()
            post("/v1/workflows/generate", workflow)
            assert first == code.read_bytes()
            run = post("/v1/workflows/run", workflow)

            def result():
                state = client.get("/v1/runs/" + run["id"]).json()
                if state["status"] == "failed":
                    raise AssertionError(state.get("error"))
                return state if state["status"] == "completed" else None

            state = wait(result)
            assert state["results"]["answer"] == 225, state["results"]
            assert httpx.get(
                health["prefect_api_url"] + "/flow_runs/" + state["prefect_flow_run_id"]
            ).is_success
            original = source.read_text()
            live = project / ".modelos/generated/nodes/square.py"
            live.write_text(original + "\n# implementation revision\n")
            assert (
                client.post("/v1/workflows/run", json=workflow).json()["code"]
                == "WORKFLOW_COMPILATION_REQUIRED"
            )
            live.write_text(
                original.replace("x: int", "value: int").replace("x*x", "value*value")
            )
            assert (
                client.post("/v1/workflows/generate", json=workflow).status_code == 400
            )
            invalid = {**workflow, "edges": [*workflow["edges"], workflow["edges"][0]]}
            assert (
                client.post("/v1/workflows/generate", json=invalid).status_code == 400
            )
            print(
                "Installed designer completed (2 + 3) * 3, then Square, with result 225"
            )
        finally:
            stop(process)
            if env.get("PREFECT_API_URL"):
                assert httpx.get(env["PREFECT_API_URL"] + "/health").is_success
            client.close()


if __name__ == "__main__":
    smoke()
