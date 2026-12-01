from __future__ import annotations

import hashlib
import json
import os
import subprocess
import sys
import tempfile
from datetime import UTC, datetime
from pathlib import Path
from uuid import uuid4

from filelock import FileLock
from py_mini_racer import MiniRacer, JSEvalException

PACKAGE = Path(__file__).resolve().parent
RUNTIME = PACKAGE / "runtime"
if not RUNTIME.exists():
    RUNTIME = PACKAGE.parent / "runtime"


def digest(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def now() -> str:
    return datetime.now(UTC).isoformat()


def atomic(path: Path, data: bytes):
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as temporary:
        name = Path(temporary.name)
        temporary.write(data)
    try:
        os.replace(name, path)
    finally:
        name.unlink(missing_ok=True)


def runtime(script, *args):
    result = subprocess.run(
        [sys.executable, str(RUNTIME / script), *map(str, args)],
        capture_output=True,
        encoding="utf-8",
        env=dict(os.environ, PYTHONUTF8="1"),
    )
    if result.returncode:
        raise ValueError(result.stderr.strip())
    return json.loads(result.stdout) if result.stdout.strip() else None


class Workspace:
    def __init__(self, project):
        self.root = Path(project).resolve() / ".modelos"
        fresh = not self.root.exists()
        self.root.mkdir(exist_ok=True)
        self.lock = FileLock(str(self.root / ".designer.lock"))
        self.engine = MiniRacer()
        self.engine.eval((PACKAGE / "assets/contract.js").read_text("utf-8"))
        with self.lock:
            if fresh:
                starter = PACKAGE / "starter"
                for file in starter.rglob("*"):
                    if file.is_file():
                        atomic(self.path(file.relative_to(starter)), file.read_bytes())

    def contract(self, operation, *args):
        try:
            return self.engine.call("contract." + operation, *args)
        except JSEvalException as exc:
            raise ValueError(str(exc)) from exc

    def path(self, relative):
        path = (self.root / relative).resolve()
        if path == self.root or not path.is_relative_to(self.root):
            raise ValueError("Path must stay inside .modelos")
        return path

    def record(self, collection, key):
        if not key or any(c in key for c in "/\\:") or key in (".", ".."):
            raise ValueError("Invalid record identifier")
        return self.path(f"{collection}/{key}.json")

    def read(self, path):
        return json.loads(path.read_text("utf-8-sig"))

    def write(self, path, data):
        atomic(path, (json.dumps(data, indent=2, allow_nan=False) + "\n").encode())
        return data

    def records(self, collection):
        values = [
            self.read(path) for path in sorted(self.path(collection).glob("*.json"))
        ]
        if collection == "nodes" and self.path("utilities.json").exists():
            settings = self.read(self.path("utilities.json"))
            claimed = {i["id"] for i in settings.get("identities", [])}
            values = [v for v in values if v["id"] not in claimed] + settings.get(
                "definitions", []
            )
        return [self.locations(v) for v in values] if collection == "nodes" else values

    def request_file(self, key):
        self.record("requests", key)
        return self.path(f"requests/{key}/request.json")

    def request(self, draft):
        if (
            not draft.get("name", "").strip()
            or not draft.get("prompt", "").strip()
            or draft.get("category") not in ("transformation", "dataset", "connector")
        ):
            raise ValueError("Provide a node name, category and prompt")
        key = str(uuid4())
        return self.write(
            self.request_file(key),
            dict(
                version=1,
                id=key,
                kind="node",
                status="queued",
                created_at=now(),
                draft={**draft, "namespace": ""},
            ),
        )

    def stage(self, key, content, source=None):
        record = self.request_file(key)
        request = self.read(record)
        if (
            request["status"] in ("review", "ready")
            and request["proposal"]["files"][0]["content"] == content
        ):
            return request
        if (
            request["status"] not in ("queued", "generating")
            or request["kind"] != "node"
        ):
            raise ValueError("Request does not accept a proposal")
        draft = request["draft"]
        source = source or self.contract("namedNodeSource", draft["name"])
        dest = self.path(source)
        if not (
            source.startswith(("sources/", "generated/nodes/"))
            and dest.suffix == ".py"
            and dest.relative_to(self.root).as_posix() == source
        ):
            raise ValueError(
                "Use a workspace Python source under sources/ or generated/nodes/"
            )
        staged = record.parent / "staging" / "node.py"
        atomic(staged, content.encode())
        signature = runtime("import_node.py", staged)
        definition = self.contract(
            "parseDefinition",
            dict(
                **draft,
                **signature,
                version=1,
                id=key,
                src=source + ":main",
                source_sha256=digest(content.encode()),
            ),
        )
        request.update(
            status="review",
            proposal={
                "definition": definition,
                "files": [dict(path=source, content=content)],
            },
        )
        return self.write(record, request)

    def approve(self, key):
        record = self.request_file(key)
        request = self.read(record)
        if request["status"] not in ("review", "ready"):
            raise ValueError("There is no proposal to approve")
        definition = request["proposal"]["definition"]
        entry = self.record("nodes", key)
        if request["status"] == "ready":
            return self.read(entry)
        (file,) = request["proposal"]["files"]
        target = self.path(file["path"])
        data = file["content"].encode()
        if any(
            n["id"] != key and n["src"] == definition["src"]
            for n in self.records("nodes")
        ):
            raise ValueError("Source already registered")
        if target.exists() and target.read_bytes() != data:
            raise ValueError("Source already exists with different contents")
        if not target.exists():
            atomic(target, data)
        self.write(entry, definition)
        self.write(record, {**request, "status": "ready"})
        return definition

    def locate(self, reference):
        filename, sep, symbol = reference.partition(":")
        file = self.path(filename)
        if not file.exists():
            collection = (
                filename.split("/")[:2]
                if filename.startswith("generated/")
                else ["sources"]
            )
            root = self.path("/".join(collection))
            matches = [
                p
                for p in root.rglob(file.name)
                if p.is_file() and p.resolve().is_relative_to(root)
            ]
            if len(matches) > 1:
                raise ValueError(f"Ambiguous source filename {filename}")
            if matches:
                filename = matches[0].relative_to(self.root).as_posix()
        return filename + sep + symbol

    def locations(self, node):
        node = {**node, "src": self.locate(node["src"])}
        if node.get("dataset"):
            node["dataset"] = {
                **node["dataset"],
                "src": self.locate(node["dataset"]["src"]),
            }
        if node["category"] != "utility":
            location = Path(
                node.get("dataset", {}).get("src", node["src"].split(":")[0])
            )
            node["namespace"] = "/".join(
                location.parts[2 if location.parts[0] == "generated" else 1 : -1]
            )
        return node

    def adopt(self, key):
        record = self.record("legacy/node_registry", key)
        if not record.exists():
            raise ValueError(
                f"Missing node definition {key}. Restore or register it before compiling"
            )
        item = self.read(record)
        name = item["name"]
        if item.get("node_type") == "Package":
            raise ValueError(
                "Republish legacy packages with explicit input and output selections"
            )
        reference = item["src"].split(":")[0]
        source = self.path(reference)
        if not source.is_file():
            root = (self.root.parent / ".runtime/original-backend").resolve()
            source = (root / reference).resolve()
            if not source.is_relative_to(root):
                raise ValueError("Legacy source is outside its workspace")
        target = self.contract("namedNodeSource", name)
        file = self.path(target)
        if file.exists():
            raise ValueError(f"Rename {name} before adopting its source")
        data = source.read_bytes()
        dataset = {}
        category = (
            "connector" if item.get("node_type") == "Connector" else "transformation"
        )
        if source.suffix.lower() in (
            ".csv",
            ".tsv",
            ".xlsx",
            ".xls",
            ".parquet",
            ".feather",
        ):
            category = "dataset"
            parsed = runtime("tabular_data.py", source)
            table = "generated/datasets/" + file.stem + source.suffix
            if self.path(table).exists():
                raise ValueError("Dataset destination already exists")
            dataset = {
                "dataset": dict(
                    src=table,
                    sha256=digest(data),
                    **{k: v for k, v in parsed.items() if k != "source"},
                )
            }
            code = parsed["source"].encode()
        elif source.suffix.lower() == ".py":
            code = data
        else:
            raise ValueError("Expected a Python or tabular legacy source")
        with tempfile.TemporaryDirectory() as tmp:
            candidate = Path(tmp) / file.name
            candidate.write_bytes(code)
            shape = runtime("import_node.py", candidate)
        value = self.contract(
            "parseDefinition",
            dict(
                **shape,
                **dataset,
                id=key,
                version=1,
                name=name,
                namespace="",
                category=category,
                prompt="",
                src=target + ":main",
                source_sha256=digest(code),
            ),
        )
        if dataset:
            atomic(self.path(table), data)
        atomic(file, code)
        return self.write(self.record("nodes", key), value)

    def inspect(self, key):
        path = self.record("nodes", key)
        settings = self.path("utilities.json")
        if settings.exists():
            for item in self.read(settings).get("definitions", []):
                if item["id"] == key:
                    return item
        if not path.exists():
            return self.adopt(key)
        node = self.locations(self.read(path))
        if node["category"] == "package":
            return self.write(path, node)
        source, symbol = node["src"].rsplit(":", 1)
        file = self.path(source)
        if not file.exists():
            collection = (
                source.split("/")[:2]
                if source.startswith("generated/")
                else ["sources"]
            )
            matches = list(self.path("/".join(collection)).rglob(file.name))
            if len(matches) != 1:
                raise ValueError(f"Cannot uniquely locate {source}")
            (file,) = matches
            node["src"] = file.relative_to(self.root).as_posix() + ":" + symbol
        if "dataset" in node:
            table = self.path(node["dataset"]["src"])
            table_digest = digest(table.read_bytes())
            if table_digest != node["dataset"]["sha256"]:
                info = runtime("tabular_data.py", table)
                atomic(file, info.pop("source").encode())
                node["dataset"].update(info, sha256=table_digest)
        data = file.read_bytes()
        signature = runtime("import_node.py", file, symbol)
        if data != file.read_bytes():
            raise ValueError("Node source changed during inspection")
        if node.get("source_sha256") and digest(data) != node["source_sha256"]:
            node.setdefault("source_review_baseline", node["source_sha256"])
        node.update(signature, source_sha256=digest(data))
        location = Path(node.get("dataset", {}).get("src", node["src"].split(":")[0]))
        depth = 2 if location.parts[0] == "generated" else 1
        node["namespace"] = "/".join(location.parts[depth:-1])
        return self.write(path, node)
