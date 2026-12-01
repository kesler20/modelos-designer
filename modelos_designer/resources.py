import ast
import base64
from pathlib import Path
from uuid import UUID, uuid4

from fastapi import Request

from .workspace import atomic, digest, runtime


def register(app, s, runs):
    @app.get("/v1/nodes/{key}/documentation")
    def documentation(key: str):
        node = next((n for n in s.records("nodes") if n["id"] == key), None)
        if node is None:
            raise FileNotFoundError(key)
        if node["category"] == "package":
            return {"description": s.read(s.path(node["src"])).get("description", "")}
        file, symbol = node["src"].rsplit(":", 1)
        tree = ast.parse(s.path(file).read_bytes())
        for item in ast.walk(tree):
            if (
                isinstance(item, (ast.FunctionDef, ast.AsyncFunctionDef))
                and item.name == symbol.split(".")[-1]
            ):
                return {"description": ast.get_docstring(item) or ""}
        raise ValueError("Missing entry point")

    @app.post("/node")
    async def upload(request: Request):
        form = await request.form()
        file = form["file_upload"]
        content = (await file.read()).decode("utf-8-sig")
        with s.lock:
            draft = dict(
                name=Path(file.filename).stem,
                category="transformation",
                prompt="Import " + file.filename,
            )
            key = s.request(draft)["id"]
            s.stage(key, content)
            return {"new_node": s.contract("catalogueDefinition", s.approve(key))}

    @app.post("/v1/nodes/dataset-upload")
    def dataset(body: dict):
        with s.lock:
            draft, file = body["draft"], body["file"]
            suffix = Path(file["name"]).suffix.lower()
            if suffix not in (".csv", ".tsv", ".xlsx", ".xls", ".parquet", ".feather"):
                raise ValueError("Unsupported table format")
            data = (
                base64.b64decode(file["content"], validate=True)
                if file.get("encoding") == "base64"
                else file["content"].encode()
            )
            key = str(uuid4())
            source = s.contract("namedNodeSource", draft["name"])
            target = (
                file.get("path") or "generated/datasets/" + Path(source).stem + suffix
            )
            if (
                not target.startswith(("generated/datasets/", "sources/"))
                or s.path(target).relative_to(s.root).as_posix() != target
            ):
                raise ValueError("Invalid dataset path")
            folder = s.path(f"requests/.datasets/{key}")
            table = folder / ("table" + suffix)
            atomic(table, data)
            info = runtime("tabular_data.py", table)
            code = info.pop("source").encode()
            atomic(folder / "loader.py", code)
            contract = runtime("import_node.py", folder / "loader.py")
            definition = s.contract(
                "parseDefinition",
                {
                    **draft,
                    **contract,
                    "id": key,
                    "version": 1,
                    "category": "dataset",
                    "src": source + ":main",
                    "source_sha256": digest(code),
                    "dataset": dict(src=target, sha256=digest(data), **info),
                },
            )
            s.write(folder / "dataset.json", definition)
            return {"id": key, "node": s.contract("catalogueDefinition", definition)}

    @app.post("/v1/nodes/{key}/approve-dataset")
    def approve_dataset(key: UUID):
        with s.lock:
            folder = s.path(f"requests/.datasets/{key}")
            node = s.read(folder / "dataset.json")
            file = s.path(node["dataset"]["src"])
            targets = [
                (file, folder / ("table" + file.suffix)),
                (s.path(node["src"].split(":")[0]), folder / "loader.py"),
            ]
            for target, staged in targets:
                if target.exists() and target.read_bytes() != staged.read_bytes():
                    raise ValueError(
                        "Dataset source already exists with different contents"
                    )
            for target, staged in targets:
                atomic(target, staged.read_bytes())
            s.write(s.record("nodes", str(key)), node)
            return s.contract("catalogueDefinition", node)

    root = s.path("schemas")

    def schema_files():
        return sorted(root.rglob("*.json"))

    def schema_path(key):
        matches = [f for f in schema_files() if f.name == str(key) + ".json"]
        if not matches:
            raise FileNotFoundError(key)
        if len(matches) != 1:
            raise ValueError("Duplicate schema ID")
        return matches[0]

    def design(path):
        return {
            **s.read(path),
            "namespace": "/".join(path.relative_to(root).parts[:-1]),
        }

    @app.get("/v1/schemas")
    def schemas():
        values = [design(p) for p in schema_files()]
        return {
            "schemas": [
                {k: d[k] for k in ("id", "name", "namespace")}
                for d in sorted(
                    values, key=lambda x: (x["namespace"], x["name"], x["id"])
                )
            ]
        }

    @app.get("/v1/schemas/{key}")
    def schema(key: UUID):
        return design(schema_path(key))

    @app.post("/v1/schemas/compile")
    def sql(body: dict):
        if body["dialect"] != "postgresql":
            raise ValueError("Expected postgresql")
        return {"sql": s.contract("renderRelationalSql", body["document"])}

    def save(key, path, body):
        name = body["name"].strip()
        if not name:
            raise ValueError("Name required")
        doc = s.contract("validateRelational", body["document"])
        s.write(path, dict(id=str(key), name=name, document=doc))
        return design(path)

    @app.post("/v1/schemas")
    def create_schema(body: dict):
        with s.lock:
            key = uuid4()
            namespace = body.get("namespace", "")
            path = s.path(f"schemas/{namespace}/{key}.json")
            if not path.is_relative_to(root) or ".." in Path(namespace).parts:
                raise ValueError("Invalid schema namespace")
            return save(key, path, body)

    @app.put("/v1/schemas/{key}")
    def edit_schema(key: UUID, body: dict):
        with s.lock:
            path = schema_path(key)
            if "namespace" in body and design(path)["namespace"] != body["namespace"]:
                raise ValueError("Move the schema file to change its namespace")
            return save(key, path, body)

    @app.delete("/v1/schemas/{key}")
    def remove_schema(key: UUID):
        with s.lock:
            schema_path(key).unlink()
            return {"deleted": True}

    from .deployments import register as deployment_routes

    deployment_routes(app, s, runs)
    from .library import register as library_routes

    library_routes(app, s)
