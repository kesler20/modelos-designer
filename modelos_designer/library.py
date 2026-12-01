import copy
import json
import tempfile
from pathlib import Path
from uuid import uuid4

from .compiler import resolve
from .workspace import atomic, digest, runtime


def ports(scope, node):
    kind = node["kind"]
    if kind == "variable":
        return {node["port"]: node["schema"]}
    if kind == "variables":
        return node["schemas"]
    if kind == "node":
        return scope["interfaces"][node["id"]]["outputs"]
    workflow = scope["workflow"]
    fields = {}
    for edge in workflow["edges"]:
        if edge["to"]["node"] == node["id"]:
            upstream = next(
                n for n in workflow["nodes"] if n["id"] == edge["from"]["node"]
            )
            port = edge["from"]["port"]
            label = edge["ui"].get("result_label", upstream["name"] + "." + port)
            fields[label] = ports(scope, upstream)[port]
    return (
        {node["port"]: next(iter(fields.values())) if len(fields) == 1 else fields}
        if fields
        else {}
    )


def register(app, s):
    def package(key):
        definition = s.locations(s.read(s.record("nodes", key)))
        if definition["category"] != "package":
            raise ValueError("Expected a package")
        return s.read(s.path(definition["src"]))

    @app.get("/v1/packages/{key}")
    def get_package(key: str):
        return package(key)

    def save_package(draft, key=None):
        original = draft["workflow"]
        new = key is None
        key = key or str(uuid4())
        slug = Path(s.contract("namedNodeSource", draft["name"])).stem
        src = (
            "sources/" + slug + ".package.json"
            if new
            else s.read(s.record("nodes", key))["src"]
        )
        if new and s.path(src).exists():
            raise ValueError("Package source already exists")
        workflow = {
            **original,
            "id": key,
            "name": draft["name"],
            "src": "generated/workflows/" + slug + ".py:execute",
        }
        if any(n.get("definition_id") == key for n in workflow["nodes"]):
            raise ValueError("Recursive package reference")
        scope = resolve(s, workflow)["root"]
        source = {**draft, "workflow": workflow, "version": 1, "id": key}
        definition = dict(
            version=1,
            id=key,
            name=draft["name"],
            category="package",
            namespace="",
            prompt="",
            src=src,
            config={},
            defaults={},
            package_labels={},
        )
        for direction, selection in (
            ("inputs", "inputNodeIds"),
            ("outputs", "outputNodeIds"),
        ):
            bindings, shapes, labels = {}, {}, {}
            for selected in sorted(set(draft[selection])):
                node = next((n for n in workflow["nodes"] if n["id"] == selected), None)
                if not node:
                    raise ValueError("Unknown selected node")
                if direction == "inputs" and (
                    node["kind"] == "output"
                    or any(e["to"]["node"] == selected for e in workflow["edges"])
                    or scope["interfaces"].get(selected, {}).get("inputs")
                ):
                    raise ValueError("Package input must be a source")
                if direction == "outputs" and node["kind"] != "output":
                    raise ValueError("Select output cards")
                for port, shape in ports(scope, node).items():
                    identity = (
                        ["collector", selected]
                        if node["kind"] == "output"
                        else [selected, port]
                    )
                    token = "port-" + digest(
                        json.dumps(identity, separators=(",", ":")).encode()
                    )
                    bindings[token] = dict(node=selected, port=port)
                    shapes[token] = shape
                    labels[token] = (
                        node["name"]
                        if len(ports(scope, node)) == 1
                        else node["name"] + "." + port
                    )
            (
                source[direction],
                definition[direction],
                definition["package_labels"][direction],
            ) = bindings, shapes, labels
        if not definition["outputs"]:
            raise ValueError("Select at least one connected output")
        definition = s.contract("parseDefinition", definition)
        collapsed = copy.deepcopy(original)
        card = str(uuid4())
        collapsed["nodes"] = [
            n
            for n in original["nodes"]
            if n["id"] in draft["inputNodeIds"] + draft["outputNodeIds"]
        ]
        collapsed["nodes"].append(
            dict(
                kind="node",
                id=card,
                name=draft["name"],
                breakpoint=False,
                definition_id=key,
                config={},
                ui={},
            )
        )
        collapsed["edges"] = []
        for direction in ("inputs", "outputs"):
            for port, binding in source[direction].items():
                owner = dict(node=card, port=port)
                a, b = (binding, owner) if direction == "inputs" else (owner, binding)
                collapsed["edges"].append(
                    {"id": str(uuid4()), "from": a, "to": b, "ui": {}}
                )
        canvas = s.contract(
            "workflowToCanvas", collapsed, [*s.records("nodes"), definition]
        )
        s.write(s.path(src), source)
        s.write(s.record("nodes", key), definition)
        return (
            dict(
                source=source,
                definition=definition,
                canvas={
                    **canvas,
                    "workflow_id": original["id"],
                    "workflow_script": original["src"],
                },
            )
            if new
            else source
        )

    @app.post("/v1/packages")
    def publish(body: dict):
        with s.lock:
            return save_package(body)

    @app.patch("/v1/packages/{key}")
    def edit(key: str, body: dict):
        with s.lock:
            return save_package(body, key)

    def settings():
        path = s.path("utilities.json")
        return (
            s.read(path)
            if path.exists()
            else dict(
                file=".modelos/sources/utilities.py",
                identities=[],
                definitions=[],
                errors={},
            )
        )

    def inspect_file(name, entries=()):
        file = (s.root.parent / name).resolve()
        if file.is_relative_to(s.root / "generated") or file.suffix != ".py":
            raise ValueError("Select a Python source outside the generated directory")
        code = (
            file.read_text("utf-8")
            if file.exists()
            else "class ModelOSUtilities:\n    pass\n"
        )
        with tempfile.TemporaryDirectory() as tmp:
            request = Path(tmp) / "request.json"
            s.write(request, dict(source=code, entries=entries))
            result = runtime("utilities.py", request, Path(tmp) / "utilities.py")
        return file, digest((name + code).encode()), result

    def apply(name, info, identities, write=False):
        file, revision, result = info
        if write:
            atomic(file, result["source"].encode())
            revision = digest((name + result["source"]).encode())
        known = {i["name"]: i for i in identities}
        definitions = []
        module = "generated/utilities/modelos_utilities.py"
        for method, shape in result["contracts"].items():
            identity = known.setdefault(
                method, dict(id=str(uuid4()), name=method, reviewBaseline=revision)
            )
            definitions.append(
                dict(
                    **shape,
                    id=identity["id"],
                    version=1,
                    name=method,
                    namespace="",
                    category="utility",
                    prompt="",
                    src=module + ":ModelOSUtilities." + method,
                    source_sha256=digest(result["source"].encode()),
                )
            )
        if definitions:
            atomic(s.path(module), result["source"].encode())
        s.write(
            s.path("utilities.json"),
            dict(
                file=name,
                revision=revision,
                definitions=definitions,
                identities=list(known.values()),
                errors=result["errors"],
            ),
        )
        return dict(file=name, revision=revision, errors=result["errors"])

    @app.get("/v1/utilities")
    def utilities():
        with s.lock:
            current = settings()
            file = (s.root.parent / current["file"]).resolve()
            code = (
                file.read_text("utf-8")
                if file.exists()
                else "class ModelOSUtilities:\n    pass\n"
            )
            revision = digest((current["file"] + code).encode())
            if revision == current.get("revision") and (
                not current["definitions"]
                or s.path("generated/utilities/modelos_utilities.py").exists()
            ):
                return {k: current[k] for k in ("file", "revision", "errors")}
            return apply(
                current["file"], inspect_file(current["file"]), current["identities"]
            )

    app.state.refresh_utilities = utilities

    @app.post("/v1/utilities/preview-file")
    def preview(body: dict):
        with s.lock:
            current = settings()
            _, revision, info = inspect_file(body["file"])
            return dict(
                revision=revision,
                errors=info["errors"],
                unavailable=[
                    d["name"]
                    for d in current["definitions"]
                    if d["name"] not in info["contracts"]
                ],
            )

    @app.patch("/v1/utilities/file")
    def set_file(body: dict):
        with s.lock:
            current = settings()
            info = inspect_file(body["file"])
            if info[1] != body["revision"]:
                raise ValueError("Utility file changed")
            return apply(body["file"], info, current["identities"])

    def migration(body, commit):
        current = settings()
        candidates = []
        for path in sorted(s.path("requests").glob("*/request.json")):
            request = s.read(path)
            if (
                request.get("status") != "ready"
                or request.get("draft", {}).get("prompt")
                != "Import quick_transformation.py"
            ):
                continue
            item = s.record("nodes", request["id"])
            if item.exists() and all(
                i["id"] != request["id"] for i in current["identities"]
            ):
                candidates.append(s.read(item))
        names = body["names"]
        entries, migrated, issue = [], [], None
        for node in candidates:
            if node["id"] in names:
                name = names[node["id"]]
                code = s.path(node["src"].rsplit(":", 1)[0]).read_text("utf-8")
                entries.append(dict(code=code, name=name, migration=True))
                migrated.append(dict(id=node["id"], name=name))
        previous = inspect_file(current["file"])[1]
        revision = digest(
            json.dumps([previous, entries, candidates], sort_keys=True).encode()
        )
        try:
            info = inspect_file(current["file"], entries)
            for identity in migrated:
                definition = s.read(s.record("nodes", identity["id"]))
                actual = info[2]["contracts"].get(identity["name"])
                if not actual or any(actual[k] != definition.get(k) for k in actual):
                    raise ValueError("Migration changes the node contract")
        except ValueError as exc:
            issue = str(exc)
        if commit:
            if (
                issue
                or revision != body["revision"]
                or not entries
                or len(entries) != len(names)
            ):
                raise ValueError(issue or "Migration selection changed")
            apply(current["file"], info, [*current["identities"], *migrated], True)
        return dict(
            revision=revision,
            issue=issue,
            candidates=[
                dict(
                    id=n["id"],
                    name=n["name"],
                    suggestedName=Path(s.contract("namedNodeSource", n["name"])).stem,
                )
                for n in candidates
            ],
        )

    @app.post("/v1/utilities/preview-migration")
    def preview_migration(body: dict):
        with s.lock:
            return migration(body, False)

    @app.post("/v1/utilities/migrate")
    def migrate(body: dict):
        with s.lock:
            return migration(body, True)

    @app.post("/v1/utilities")
    def append(body: dict):
        with s.lock:
            current = settings()
            info = inspect_file(current["file"], [{"code": body["code"]}])
            if body["revision"] != info[1] or info[2]["errors"]:
                raise ValueError("Utility revision or signature changed")
            apply(current["file"], info, current["identities"], True)
            (method,) = info[2]["methods"]
            node = next(d for d in settings()["definitions"] if d["name"] == method)
            return s.contract("catalogueDefinition", node)
