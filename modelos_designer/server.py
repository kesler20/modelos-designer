import html
from contextlib import asynccontextmanager
from pathlib import Path

import httpx
from fastapi import FastAPI
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, RedirectResponse
from starlette.middleware.trustedhost import TrustedHostMiddleware

from .runs import CompilationRequired, Runs
from .workspace import PACKAGE, Workspace, atomic, digest, runtime


def application(project, prefect):
    store = Workspace(project)
    runs = Runs(store, prefect)
    web = PACKAGE / "assets/web"

    @asynccontextmanager
    async def lifespan(app):
        app.state.restore_deployments()
        yield
        try:
            app.state.close_deployments()
            for key in list(runs.children):
                runs.stop(key)
        finally:
            store.engine.close()

    app = FastAPI(lifespan=lifespan)
    app.add_middleware(
        TrustedHostMiddleware,
        allowed_hosts=["localhost", "127.0.0.1", "[::1]", "testserver"],
    )

    @app.middleware("http")
    async def origin_guard(request, call_next):
        origin = request.headers.get("origin")
        if (
            origin
            and origin != str(request.base_url).rstrip("/")
            and request.method not in ("GET", "HEAD")
        ):
            return JSONResponse({"error": "Cross-origin write refused"}, 403)
        return await call_next(request)

    @app.exception_handler(ValueError)
    async def invalid(request, exc):
        body = {"error": str(exc)}
        if isinstance(exc, CompilationRequired):
            body["code"] = "WORKFLOW_COMPILATION_REQUIRED"
        return JSONResponse(body, 400)

    @app.exception_handler(FileNotFoundError)
    async def missing(request, exc):
        return JSONResponse({"error": "Workspace item not found"}, 404)

    @app.get("/v1/health")
    def health():
        return {
            "status": "ok",
            "workspace": str(store.root),
            "prefect_api_url": prefect,
        }

    @app.get("/v1/nodes")
    def nodes():
        app.state.refresh_utilities()
        return store.records("nodes")

    @app.post("/v1/nodes")
    def generate(body: dict):
        with store.lock:
            return store.request(body)

    @app.get("/v1/requests")
    def requests(status: str | None = None):
        items = [
            store.read(p)
            for p in sorted(store.path("requests").glob("*/request.json"))
            if not p.parent.name.startswith(".")
        ]
        return [v for v in items if status is None or v["status"] == status]

    @app.get("/v1/requests/{key}")
    def request(key: str):
        return store.read(store.request_file(key))

    @app.post("/v1/requests/{key}/{action}")
    def action(key: str, action: str, body: dict | None = None):
        with store.lock:
            path = store.request_file(key)
            record = store.read(path)
            if action == "approve":
                return store.approve(key)
            if action == "submit":
                if (
                    not isinstance(body, dict)
                    or not isinstance(body.get("files"), list)
                    or len(body["files"]) != 1
                    or not isinstance(body["files"][0], dict)
                    or not isinstance(body["files"][0].get("content"), str)
                ):
                    raise ValueError("Submit one Python source file")
                (file,) = body["files"]
                return store.stage(key, file["content"])
            if action == "claim" and record["status"] == "queued":
                return store.write(path, {**record, "status": "generating"})
            if action in ("fail", "reject") and record["status"] in (
                "queued",
                "generating",
                "review",
            ):
                return store.write(
                    path,
                    {
                        **record,
                        "status": "failed",
                        "error": (body or {}).get("error", "Rejected"),
                    },
                )
            raise ValueError("Invalid request transition")

    @app.post("/v1/nodes/import")
    def import_node(body: dict):
        with store.lock:
            draft, file = body["draft"], body["file"]
            req = store.request(
                {**draft, "prompt": draft.get("prompt") or "Import " + file["name"]}
            )
            return store.stage(req["id"], file["content"], file.get("path"))

    def catalogue(node):
        return store.contract("catalogueDefinition", node)

    @app.post("/v1/nodes/sync")
    def sync(body: dict):
        result = {"nodes": [], "errors": []}
        with store.lock:
            for key in dict.fromkeys(body["definition_ids"]):
                try:
                    result["nodes"].append(catalogue(store.inspect(key)))
                except (ValueError, FileNotFoundError) as exc:
                    result["errors"].append({"id": key, "error": str(exc)})
        return result

    @app.post("/v1/nodes/{key}/inspect")
    def inspect(key: str):
        with store.lock:
            return catalogue(store.inspect(key))

    def source(key):
        node = next((d for d in nodes() if d["id"] == key), None)
        if node is None:
            raise FileNotFoundError(key)
        if node["category"] == "utility":
            return node, (
                store.root.parent / store.read(store.path("utilities.json"))["file"]
            ).resolve()
        return node, store.path(node["src"].rsplit(":", 1)[0])

    @app.get("/v1/nodes/status")
    def status():
        result = {}
        for node in nodes():
            file = store.path(node["src"].rsplit(":", 1)[0])
            revision = digest(file.read_bytes()) if file.is_file() else None
            baseline = node.get("source_review_baseline", node.get("source_sha256"))
            result[node["id"]] = dict(
                changed=revision is None
                or revision != node.get("source_sha256", revision)
                or bool(
                    node.get("dataset")
                    and (
                        not store.path(node["dataset"]["src"]).is_file()
                        or digest(store.path(node["dataset"]["src"]).read_bytes())
                        != node["dataset"]["sha256"]
                    )
                ),
                revision=revision,
                baseline=baseline,
            )
        return result

    @app.post("/node-content")
    def content(body: dict):
        node = next((n for n in nodes() if n["src"] == body["src"]), None)
        if node is None:
            raise ValueError("Unknown node source")
        _, file = source(node["id"])
        return dict(
            filename=file.name,
            content=file.read_text("utf-8"),
            mime_type="text/x-python",
        )

    @app.get("/v1/nodes/{key}/editor")
    def editor(key: str, limit: int = 100, offset: int = 0):
        node, file = source(key)
        if "dataset" in node:
            table = store.path(node["dataset"]["src"])
            data = runtime("edit_table.py", table, limit, offset)
            return dict(
                kind="table",
                name=node["name"],
                filename=table.name,
                revision=digest(table.read_bytes()),
                editable=not data.get("readOnlyReason"),
                **data,
            )
        return dict(
            kind="code",
            name=node["name"],
            filename=file.name,
            revision=digest(file.read_bytes()),
            content=file.read_text("utf-8"),
        )

    @app.patch("/v1/nodes/{key}/editor")
    def save_source(key: str, body: dict):
        with store.lock:
            node, file = source(key)
            if body["revision"] != digest(
                (
                    store.path(node["dataset"]["src"]) if node.get("dataset") else file
                ).read_bytes()
            ):
                raise ValueError("Source changed on disk")
            edit = body["edit"]
            if node.get("dataset") and edit["kind"] == "table":
                import tempfile

                table = store.path(node["dataset"]["src"])
                with tempfile.TemporaryDirectory() as tmp:
                    store.write(Path(tmp) / "patch.json", edit)
                    target = Path(tmp) / table.name
                    runtime(
                        "edit_table.py", table, "edit", Path(tmp) / "patch.json", target
                    )
                    runtime("tabular_data.py", target)
                    if digest(table.read_bytes()) != body["revision"]:
                        raise ValueError("Table changed on disk")
                    atomic(table, target.read_bytes())
                    store.inspect(key)
                return {"saved": True}
            if edit["kind"] != "code":
                raise ValueError("Expected Python source")
            if node["category"] == "package" or node.get("dataset"):
                raise ValueError("Use the package canvas or table editor")
            import tempfile

            with tempfile.TemporaryDirectory() as tmp:
                candidate = Path(tmp) / file.name
                atomic(candidate, edit["content"].encode())
                if node["category"] == "utility":
                    request = Path(tmp) / "request.json"
                    store.write(request, dict(source=edit["content"], entries=[]))
                    evaluation = runtime("utilities.py", request, candidate)
                    known = store.read(store.path("utilities.json"))["definitions"]
                    if any(d["name"] not in evaluation["contracts"] for d in known):
                        raise ValueError(
                            "Keep registered utility methods and their typed interfaces"
                        )
                else:
                    runtime("import_node.py", candidate, node["src"].rsplit(":", 1)[1])
            atomic(file, edit["content"].encode())
            if node["category"] == "utility":
                app.state.refresh_utilities()
            return {"saved": True}

    @app.get("/v1/nodes/{key}/view", response_class=HTMLResponse)
    def view(key: str, limit: int = 100):
        doc = editor(key, limit)
        return (
            "<pre>"
            + html.escape(doc.get("content", str(doc.get("rows", []))))
            + "</pre>"
        )

    @app.get("/v1/workflows")
    def workflows():
        return store.records("workflows")

    @app.get("/v1/workflows/{key}")
    def workflow(key: str):
        return store.read(store.record("workflows", key))

    @app.post("/v1/workflows")
    def save(body: dict):
        with store.lock:
            return store.write(
                store.record("workflows", body["id"]),
                store.contract("parseWorkflow", body),
            )

    @app.post("/v1/workflows/generate")
    def build(body: dict):
        with store.lock:
            app.state.refresh_utilities()
            return runs.compile(body)

    @app.post("/v1/workflows/run")
    def run(body: dict):
        with store.lock:
            app.state.refresh_utilities()
            return runs.start(body)

    @app.get("/v1/runs/{key}")
    def get_run(key: str):
        return runs.state(key)

    @app.post("/v1/runs/{key}/cancel")
    def stop(key: str):
        return runs.stop(key)

    @app.post("/v1/runs/{key}/resume")
    def resume(key: str, body: dict):
        return runs.resume(key, body)

    @app.get("/v1/runs/{key}/payloads/{node}/{kind}")
    def payload(key: str, node: str, kind: str):
        state = runs.state(key)
        if (
            kind not in ("inputs", "outputs")
            or node not in state["snapshot"]["execution"]["names"].values()
        ):
            raise ValueError("Unknown task payload")
        return FileResponse(
            store.path(f"runs/{key}/payloads/{node}/{kind}.json"),
            filename=kind + ".json",
        )

    ui = prefect.rstrip("/").removesuffix("/api")

    @app.get("/v1/runs/{key}/tasks/{node}/view")
    def task(key: str, node: str):
        state = runs.state(key)
        name = state["snapshot"]["execution"]["names"].get(node, node)
        return RedirectResponse(ui + "/runs/task-run/" + state["prefect_tasks"][name])

    @app.get("/v1/prefect/flow-runs/{key}")
    def flow(key: str):
        return RedirectResponse(ui + "/runs/flow-run/" + key)

    @app.get("/v1/prefect/flow-runs/{key}/flow")
    def flow_definition(key: str):
        response = httpx.get(prefect + "/flow_runs/" + key)
        response.raise_for_status()
        return RedirectResponse(ui + "/flows/flow/" + response.json()["flow_id"])

    def canvas(w):
        return {
            **store.contract("workflowToCanvas", w, nodes()),
            "workflow_id": w["id"],
            "workflow_script": w["src"],
        }

    @app.get("/files/{collection}")
    def files(collection: str):
        if collection == "Canvas":
            return [canvas(w) for w in workflows()]
        if collection not in ("node_registry", "Package"):
            raise ValueError("Unknown collection")
        records = store.records("legacy/" + collection)
        if collection == "node_registry":
            records = list(
                {v["id"]: v for v in [*records, *map(catalogue, nodes())]}.values()
            )
        return records

    def canvas_record(filename):
        return next(
            (
                w
                for w in workflows()
                if filename in (w["ui"].get("legacy_filename"), w["name"] + ".json")
            ),
            None,
        )

    @app.get("/files/{collection}/{filename}")
    def file(collection: str, filename: str):
        if collection == "Canvas":
            w = canvas_record(filename)
            if not w:
                raise FileNotFoundError(filename)
            value = canvas(w)
        else:
            value = next(
                (
                    n
                    for n in files(collection)
                    if n["id"] == filename.removesuffix(".json")
                ),
                None,
            )
            if value is None:
                raise FileNotFoundError(filename)
        return {"content": value}

    @app.api_route("/files", methods=["POST", "PATCH"])
    @app.api_route("/files/{extra:path}", methods=["POST", "PATCH"])
    def write_file(body: dict, extra: str = ""):
        import json

        with store.lock:
            name, folder = body["resourceName"], body["resourcePath"]
            if Path(name).name != name or not name.endswith(".json"):
                raise ValueError("Expected a JSON filename")
            value = json.loads(body["resourceContent"])
            if folder == "Canvas":
                existing = canvas_record(name) or {}
                key = (
                    value.get("workflow_id")
                    or existing.get("id")
                    or "wf-" + digest(name.encode())[:24]
                )
                w = store.contract("canvasToWorkflow", value, key)
                w["ui"]["legacy_filename"] = name
                store.write(store.record("workflows", key), w)
            elif folder in ("Package", "node_registry"):
                key = name[:-5]
                target = store.record("nodes", key)
                if folder == "node_registry" and target.exists():
                    store.write(target, {**store.read(target), "name": value["name"]})
                else:
                    store.write(store.record("legacy/" + folder, key), value)
            else:
                raise ValueError("Unknown collection")
            return {"message": "Saved"}

    @app.delete("/files/{folder}/{name}")
    def delete_file(folder: str, name: str):
        with store.lock:
            if folder == "Canvas":
                current = canvas_record(name)
                if current is None:
                    raise FileNotFoundError(name)
                path = store.record("workflows", current["id"])
            elif folder in ("Package", "node_registry"):
                key = name.removesuffix(".json")
                path = store.record("nodes", key)
                if folder == "Package" or not path.exists():
                    path = store.record("legacy/" + folder, key)
            else:
                raise ValueError("Unknown collection")
            path.unlink()
            return {"message": "Deleted"}

    from .resources import register

    register(app, store, runs)

    @app.get("/{asset:path}")
    def static(asset: str):
        path = (web / asset).resolve()
        if not path.is_relative_to(web):
            raise FileNotFoundError(asset)
        if path.is_file():
            return FileResponse(path)
        if asset.startswith(("v1/", "files/", "assets/")) or Path(asset).suffix:
            raise FileNotFoundError(asset)
        return FileResponse(web / "index.html")

    return app
