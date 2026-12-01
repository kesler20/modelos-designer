import asyncio
import copy
import concurrent.futures
import inspect
import json
import logging
import sys
import typing
import uuid
import pathlib
import os
import time

import python_module_client
import event_delivery

import prefect
import prefect.artifacts as prefect_artifacts
import prefect.futures as prefect_futures
import prefect.runtime.flow_run as flow_run
import prefect.context as prefect_context
import pydantic


logging.basicConfig(level=logging.INFO)
logging.getLogger("httpx").setLevel(logging.WARNING)


class PrefectWorkflowAdapter:
    """Run generated orchestration against an immutable workflow and code snapshot."""

    def __init__(self, run_folder: pathlib.Path, deployment_inputs: dict[str, dict[str, typing.Any]] | None = None):
        self.__folder = run_folder
        self.__deployment_inputs = deployment_inputs or {}
        self.__state = json.loads((run_folder / "state.json").read_text(encoding="utf-8"))
        snapshot = self.__state["snapshot"]
        execution = snapshot.get("execution", {}).get("graph")
        self.__workflow = execution["root"]["workflow"] if execution else snapshot["workflow"]
        self.__named = execution is not None
        self.__log_rows = self.__workflow["ui"].get("log_preview_rows", 100)
        if type(self.__log_rows) is not int or not 1 <= self.__log_rows <= 9007199254740991:
            raise ValueError("Rows to log must be a positive safe integer")
        self.name = self.__workflow["name"]
        self.__root_nodes = {node["id"]: node for node in self.__workflow["nodes"]}
        self.__nodes = dict(self.__root_nodes)
        self.__edges = list(self.__workflow["edges"])
        self.__scopes: dict[str, dict[str, typing.Any]] = {}
        self.__paths: dict[str, str] = {}
        self.__package_inputs: dict[str, dict[str, typing.Any]] = {}
        self.__null_outputs: set[tuple[str, str]] = set()
        self.__root_logger: logging.LoggerAdapter[logging.Logger] | None = None
        self.__parent_tasks: dict[str, uuid.UUID] = {}
        resolved = execution or snapshot.get("resolved")
        if resolved:
            self.__index_scopes(resolved["root"], "")
        self.__definitions = {node["id"]: node for node in (execution or snapshot)["definitions"]}
        self.__values = {node["id"]: copy.deepcopy((node["value"] if node.get("enabled", True) else None) if node["kind"] == "variable" else node["values"]) for node in self.__nodes.values() if node["kind"] in ("variable", "variables")}
        self.__configuration = {node["id"]: copy.deepcopy({**self.__definitions[node["definition_id"]]["defaults"], **node["config"]}) for node in self.__nodes.values() if node["kind"] == "node"}
        self.values = {key: value for key, value in self.__values.items() if key in self.__root_nodes}
        self.configuration = {key: value for key, value in self.__configuration.items() if key in self.__root_nodes}
        self.__tasks: dict[str, prefect_futures.PrefectFuture[typing.Any]] = {}

    def __index_scopes(self, scope: dict[str, typing.Any], path: str) -> None:
        """Index only executable scopes, since a bound package source is supplied as data."""
        bound = {binding["node"] for binding in scope["inputs"].values()} | self.__deployment_inputs.keys()
        for node_id, child in scope["children"].items():
            if node_id in bound:
                continue
            self.__scopes[node_id] = child
            child_path = f"{path}{self.__nodes[node_id]['name']} · "
            for node in child["workflow"]["nodes"]:
                self.__nodes[node["id"]] = node
                self.__paths[node["id"]] = child_path
            self.__edges.extend(child["workflow"]["edges"])
            self.__index_scopes(child, child_path)

    def scope_parameters(self, scope_id: str) -> tuple[dict[str, typing.Any], dict[str, typing.Any]]:
        ids = {node["id"] for node in self.__scopes[scope_id]["workflow"]["nodes"]}
        return (
            {key: value for key, value in self.__values.items() if key in ids},
            {key: value for key, value in self.__configuration.items() if key in ids},
        )

    def display_name(self, scope_id: str | None) -> str:
        return self.__paths.get(scope_id, "") + self.__nodes[scope_id]["name"] if scope_id else self.name

    def begin_flow(self, scope_id: str | None) -> None:
        context = prefect_context.FlowRunContext.get()
        if context is None:
            raise ValueError("Generated flow must run in a Prefect flow context")
        if scope_id is None:
            self.__state["prefect_flow_run_id"] = str(context.flow_run.id)
            self.__root_logger = prefect.get_run_logger()
        else:
            parent_task_id = context.flow_run.parent_task_run_id
            if parent_task_id is None:
                raise ValueError("Package flow is missing its Prefect parent task")
            self.__parent_tasks[scope_id] = parent_task_id
            self.__state.setdefault("prefect_children", {})[scope_id] = str(context.flow_run.id)
        self.__save()

    def __log(self, node_id: str, message: str, *args: typing.Any) -> None:
        prefect.get_run_logger().info(message, *args)
        if node_id in self.__paths and self.__root_logger is not None:
            self.__root_logger.info("%s%s", self.__paths[node_id], message % args)

    def __dependencies(self, node_id: str) -> list[prefect_futures.PrefectFuture[typing.Any]]:
        return [self.__tasks[edge["from"]["node"]] for edge in self.__edges if edge["to"]["node"] == node_id]

    def __incoming(self, node_id: str) -> tuple[dict[str, typing.Any], set[str]]:
        values = {}
        nulls = set()
        for edge in self.__edges:
            if edge["to"]["node"] != node_id:
                continue
            source, target = edge["from"], edge["to"]["port"]
            values[target] = self.__state["node_results"][source["node"]][source["port"]]
            if (source["node"], source["port"]) in self.__null_outputs:
                nulls.add(target)
        return values, nulls

    def package(self, node_id: str, flow: typing.Callable[..., typing.Any], inputs: dict[str, typing.Any]) -> dict[str, typing.Any]:
        if node_id in self.__deployment_inputs:
            return self.step(node_id, None)
        node = self.__checkpoint(node_id)
        definition = self.__definitions[node["definition_id"]]
        expected, nulls = self.__incoming(node_id)
        if inputs != expected:
            raise ValueError(f"Generated package wiring for {node_id} does not match the DAG")
        inputs = self.__numeric_boundary(definition["inputs"], inputs)
        self.__validate_value({port: "null" if port in nulls else shape for port, shape in definition["inputs"].items()}, inputs, f"{node_id}.inputs")
        self.__package_inputs[node_id] = inputs
        for port in nulls:
            target = self.__scopes[node_id]["inputs"][port]
            self.__null_outputs.add((target["node"], target["port"]))
        self.log_call(node_id, definition["name"], inputs, {})
        state = flow(self, node_id, inputs, self.__dependencies(node_id))
        result = state.result()
        # The API's parent task state has no result. Keep the completed child state
        # in memory while linking downstream tasks to the real parent task ID.
        completed: concurrent.futures.Future[typing.Any] = concurrent.futures.Future()
        completed.set_result(state)
        self.__tasks[node_id] = prefect_futures.PrefectConcurrentFuture(self.__parent_tasks[node_id], completed)
        event_delivery.flush_delivery()
        self.log_result(node_id, result)
        return self.__record(node_id, result)

    def bound_input(self, scope_id: str, node_id: str, values: dict[str, typing.Any]) -> typing.Any:
        scope = self.__scopes[scope_id]
        expected = {binding["port"]: self.__package_inputs[scope_id][port] for port, binding in scope["inputs"].items() if binding["node"] == node_id}
        if values != expected:
            raise ValueError(f"Generated package input {node_id} does not match its binding")
        self.log_call(node_id, "package input", values, {})
        result = self.__record(node_id, values)
        self.log_result(node_id, result)
        node = self.__nodes[node_id]
        return result[node["port"]] if node["kind"] == "variable" else result

    def package_outputs(self, scope_id: str) -> dict[str, typing.Any]:
        scope = self.__scopes[scope_id]
        results = self.__state["node_results"]
        if any(node["id"] not in results for node in scope["workflow"]["nodes"]):
            raise ValueError("The generated package did not execute every inner instance")
        outputs = {}
        definition = self.__definitions[self.__nodes[scope_id]["definition_id"]]
        schema = dict(definition["outputs"])
        for port, binding in scope["outputs"].items():
            outputs[port] = results[binding["node"]][binding["port"]]
            if (binding["node"], binding["port"]) in self.__null_outputs:
                self.__null_outputs.add((scope_id, port))
                schema[port] = "null"
        outputs = self.__numeric_boundary(schema, outputs)
        self.__validate_value(schema, outputs, f"{scope_id}.outputs")
        return outputs

    @staticmethod
    def __write_json(path: pathlib.Path, value: dict[str, typing.Any]) -> None:
        temporary = path.with_name(f"{path.name}.{uuid.uuid4()}.tmp")
        temporary.write_text(json.dumps(value, allow_nan=False, indent=2), encoding="utf-8")
        for attempt in range(16):
            try:
                temporary.replace(path)
                return
            except PermissionError:
                if attempt == 15:
                    raise
                time.sleep(min(0.01 * 2 ** attempt, 0.2))

    @staticmethod
    def __validate_json(value: typing.Any, location: str) -> None:
        if value is None or type(value) in (bool, int, float, str):
            json.dumps(value, allow_nan=False)
        elif isinstance(value, list):
            for index, item in enumerate(value):
                PrefectWorkflowAdapter.__validate_json(item, f"{location}[{index}]")
        elif isinstance(value, dict) and all(isinstance(key, str) for key in value):
            for key, item in value.items():
                PrefectWorkflowAdapter.__validate_json(item, f"{location}.{key}")
        else:
            raise ValueError(f"{location} must be a JSON value")

    @staticmethod
    def __validate_value(schema: typing.Any, value: typing.Any, location: str) -> None:
        PrefectWorkflowAdapter.__validate_json(value, location)
        if schema == "json":
            return
        if isinstance(schema, str):
            valid = {
                "number": isinstance(value, (int, float)) and not isinstance(value, bool),
                "integer": type(value) is int and abs(value) <= 9007199254740991,
                "string": isinstance(value, str),
                "boolean": isinstance(value, bool),
                "null": value is None,
            }.get(schema, False)
            if not valid:
                raise ValueError(f"{location} must be {schema}")
        elif isinstance(schema, list):
            if not isinstance(value, list):
                raise ValueError(f"{location} must be an array")
            for index, item in enumerate(value):
                PrefectWorkflowAdapter.__validate_value(schema[0], item, f"{location}[{index}]")
        else:
            if not isinstance(value, dict) or set(value) != set(schema):
                raise ValueError(f"{location} must contain exactly the declared fields")
            for key, field in schema.items():
                PrefectWorkflowAdapter.__validate_value(field, value[key], f"{location}.{key}")

    def __save(self) -> None:
        self.__write_json(self.__folder / "state.json", self.__state)

    @staticmethod
    def __numeric_boundary(schema: typing.Any, value: typing.Any) -> typing.Any:
        """Normalize numeric JSON values to the declared Python boundary type.

        Whole floats can become safe integers. Fractional values remain unchanged
        so strict validation reports their original value instead of truncating it.
        """
        if schema == "integer" and type(value) is float and value.is_integer() and abs(value) <= 9007199254740991:
            return int(value)
        if schema == "number" and type(value) is int:
            return float(value)
        if isinstance(schema, list) and isinstance(value, list):
            return [PrefectWorkflowAdapter.__numeric_boundary(schema[0], item) for item in value]
        if isinstance(schema, dict) and isinstance(value, dict):
            return {key: PrefectWorkflowAdapter.__numeric_boundary(schema[key], item) if key in schema else item for key, item in value.items()}
        return value

    def __checkpoint(self, node_id: str) -> dict[str, typing.Any]:
        node = self.__nodes[node_id]
        if node_id in self.__state["node_results"]:
            raise ValueError(f"Generated workflow called instance {node_id} more than once")
        self.__state.setdefault("prefect_flow_run_id", str(flow_run.id))
        self.__state["status"] = "running"
        controls = json.loads((self.__folder / "control.json").read_text(encoding="utf-8"))
        if controls["breakpoints"].get(node_id, False):
            self.__state["status"] = "paused"
            self.__state["paused_at"] = node_id
            self.__state["paused_flow_run_id"] = str(flow_run.id)
            self.__save()
            event_delivery.flush_delivery()
            prefect.pause_flow_run(timeout=3600, poll_interval=1, key=node_id)
            self.__state["status"] = "running"
            self.__state.pop("paused_at", None)
            self.__state.pop("paused_flow_run_id", None)
        self.__save()
        return node

    def __record(self, node_id: str, outputs: dict[str, typing.Any]) -> dict[str, typing.Any]:
        self.__state["node_results"][node_id] = copy.deepcopy(outputs)
        self.__save()
        return copy.deepcopy(outputs)

    @classmethod
    def prepare_deployment_input(cls, schema: dict[str, typing.Any], value: typing.Any) -> dict[str, typing.Any]:
        """Validate and normalize the full set of ports supplied by an HTTP caller."""
        cls.__validate_json(value, "inputs")
        normalized = cls.__numeric_boundary(schema, value)
        cls.__validate_value(schema, normalized, "inputs")
        return normalized

    def __deployment_input_task(self, node_id: str) -> prefect.Task:
        @prefect.task(cache_policy=prefect.cache_policies.NO_CACHE, retries=0, persist_result=False)
        def deployment_input(values):
            self.log_call(node_id, "deployment input", values, {})
            node = self.__nodes[node_id]
            if node["kind"] == "variable" and values[node["port"]] is None:
                self.__null_outputs.add((node_id, node["port"]))
            result = self.__record(node_id, values)
            self.log_result(node_id, result)
            return result[node["port"]] if node["kind"] == "variable" else result

        return deployment_input

    def step(self, node_id: str, task: prefect.Task | None, **arguments: typing.Any) -> typing.Any:
        """Pause before a generated task and retain explicit DAG dependencies in Prefect."""
        node = self.__checkpoint(node_id)
        if node_id in self.__deployment_inputs:
            task = self.__deployment_input_task(node_id)
            arguments = {"values": self.__deployment_inputs[node_id]}
        if task is None:
            raise ValueError("Workflow step has no task")
        dependencies = self.__dependencies(node_id)
        future = task.with_options(name=node["name"], task_run_name=lambda: node["name"]).submit(**arguments, wait_for=dependencies)
        self.__tasks[node_id] = future
        self.__state.setdefault("prefect_tasks", {})[node_id] = str(future.task_run_id)
        try:
            return future.result()
        finally:
            self.__save()

    def log_call(self, node_id: str, source: str, inputs: dict[str, typing.Any], config: dict[str, typing.Any]) -> None:
        """Publish argument previews and attach full task payloads."""
        self.__log(node_id, "Calling %s (%s) inputs=%s config=%s", self.__nodes[node_id]["name"], source, self.__log_value(inputs), self.__log_value(config))
        rows = [{"group": group, "parameter": key, "value": self.__log_value(value)} for group, values in (("input", inputs), ("config", config)) for key, value in sorted(values.items())]
        prefect_artifacts.create_table_artifact(key=self.__artifact_key(node_id, "inputs"), table=rows, description=f"{self.__nodes[node_id]['name']} inputs and configuration")
        self.__payload(node_id, "inputs", {"source": source, "inputs": inputs, "configuration": config})

    def __artifact_key(self, node_name: str, kind: str) -> str:
        workflow = self.__workflow["id"].replace("_", "-")
        node = node_name.replace("_", "-").replace(".", "--")
        return f"modelos-{workflow}---{node}---{kind}".lower()

    def __log_value(self, value: typing.Any) -> str:
        """Bound log previews while keeping full payload files independent.

        Nested records also need a size budget, since limiting outer rows alone
        cannot bound a row containing a large list or string.
        """
        remaining = 2000

        def preview(item: typing.Any, depth: int = 0) -> typing.Any:
            nonlocal remaining
            remaining -= 1
            if isinstance(item, (list, dict)):
                if depth >= 6 or remaining <= 0:
                    return {"type": type(item).__name__, "count": len(item), "omitted": "log size limit"}
                if isinstance(item, list):
                    values = []
                    for child in item[:self.__log_rows]:
                        if remaining <= 0:
                            break
                        values.append(preview(child, depth + 1))
                    return item if not item else values if len(values) == len(item) else {"total_rows": len(item), "shown_rows": len(values), "preview": values}
                values = {}
                for key in sorted(item)[:100]:
                    if remaining <= 0:
                        break
                    values[key] = preview(item[key], depth + 1)
                return values if len(values) == len(item) else {"total_fields": len(item), "preview": values}
            if isinstance(item, str) and len(item) > 1000:
                return {"total_characters": len(item), "preview": item[:1000]}
            return item

        encoded = json.dumps(preview(value), sort_keys=True, allow_nan=False)
        return encoded if len(encoded) <= 16000 else json.dumps({"summary": "Log size limit reached", "preview": encoded[:16000]})

    def __payload(self, node_id: str, kind: str, values: dict[str, typing.Any]) -> None:
        """Persist exact task payloads and attach downloadable JSON links in Prefect."""
        folder = self.__folder / "payloads" / node_id
        folder.mkdir(parents=True, exist_ok=True)
        self.__write_json(folder / f"{kind}.json", {"name": self.__paths.get(node_id, "") + self.__nodes[node_id]["name"], **values})
        base = os.environ.get("MODEL_OS_API_URL", "http://127.0.0.1:3001")
        prefect_artifacts.create_link_artifact(key=self.__artifact_key(node_id, kind + "-download"),
            link=f"{base}/v1/runs/{self.__state['id']}/payloads/{node_id}/{kind}", link_text=f"Download {kind} JSON",
            description=f"{self.__nodes[node_id]['name']} {kind} payload")

    def log_result(self, node_id: str, result: typing.Any) -> None:
        """Record the task's returned value in its own Prefect context."""
        self.__log(node_id, "%s output=%s", self.__nodes[node_id]["name"], self.__log_value(result))
        prefect_artifacts.create_table_artifact(key=self.__artifact_key(node_id, "outputs"), table=[{"output": key, "value": self.__log_value(value)} for key, value in (result if isinstance(result, dict) else {"result": result}).items()], description=f"{self.__nodes[node_id]['name']} outputs")
        self.__payload(node_id, "outputs", {"outputs": result})

    def variable(self, node_id: str, value: typing.Any) -> typing.Any:
        """Supply the captured scalar value or its explicit power-off None.

        Parameters
        ----------
        node_id : str
            Scalar input instance in the run snapshot.
        value : Any
            Runtime value passed by the generated flow.

        Returns
        -------
        Any
            A copy of the supplied value.

        Side Effects
        ------------
        Records the scalar output in local run state.
        """
        node = self.__nodes[node_id]
        if node["kind"] != "variable":
            raise ValueError(f"{node_id} is not a variable")
        enabled = node.get("enabled", True)
        expected = node["value"] if enabled else None
        if json.dumps(value, sort_keys=True, allow_nan=False) != json.dumps(expected, sort_keys=True, allow_nan=False):
            raise ValueError(f"Variable {node_id} does not match its run snapshot")
        self.__validate_value(node["schema"] if enabled else "null", value, node_id)
        if not node.get("enabled", True):
            self.__null_outputs.add((node_id, node["port"]))
        self.__record(node_id, {node["port"]: value})
        return copy.deepcopy(value)

    def variables(self, node_id: str, values: dict[str, typing.Any]) -> dict[str, typing.Any]:
        """Supply named list outputs from the immutable collection snapshot.

        Parameters
        ----------
        node_id : str
            Collection instance in this run.
        values : dict[str, Any]
            Named lists passed explicitly by the compiled flow.

        Returns
        -------
        dict[str, Any]
            Independent copies of the validated named outputs.

        Side Effects
        ------------
        Records completed outputs in the local run state.
        """
        node = self.__nodes[node_id]
        if node["kind"] != "variables":
            raise ValueError(f"{node_id} is not a variables collection")
        if json.dumps(values, sort_keys=True, allow_nan=False) != json.dumps(node["values"], sort_keys=True, allow_nan=False):
            raise ValueError(f"Variables {node_id} do not match the run snapshot")
        self.__validate_value(node["schemas"], values, f"{node_id}.values")
        return self.__record(node_id, values)

    def node(self, node_id: str, inputs: dict[str, typing.Any], config: dict[str, typing.Any], adapter: typing.Callable | None = None) -> dict[str, typing.Any]:
        node = self.__nodes[node_id]
        if node["kind"] != "node":
            raise ValueError(f"{node_id} is not an executable node")
        definition = self.__definitions[node["definition_id"]]
        contract = self.__state["snapshot"]["build"].get("interfaces", {}).get(node_id, definition)
        expected, null_inputs = self.__incoming(node_id)
        if json.dumps(inputs, sort_keys=True, allow_nan=False) != json.dumps(expected, sort_keys=True, allow_nan=False):
            raise ValueError(f"Generated wiring for {node_id} does not match the JSON DAG")
        inputs = self.__numeric_boundary(contract["inputs"], inputs)
        self.__validate_value({key: "null" if key in null_inputs else shape for key, shape in contract["inputs"].items()}, inputs, f"{node_id}.inputs")
        if adapter is None and any(contract[ports] != definition[ports] for ports in ("inputs", "outputs")):
            raise ValueError(f"{node_id} requires its declared generated adapter")
        expected_config = {**definition["defaults"], **node["config"]}
        if json.dumps(config, sort_keys=True, allow_nan=False) != json.dumps(expected_config, sort_keys=True, allow_nan=False):
            raise ValueError(f"Generated configuration for {node_id} does not match its run snapshot")
        config = self.__numeric_boundary(definition["config"], config)
        self.__validate_value(definition["config"], config, f"{node_id}.config")
        function = python_module_client.PythonModuleClient(self.__folder / "code").load(definition["src"])

        def call_module(module_inputs: dict[str, typing.Any], task_config: dict[str, typing.Any]) -> dict[str, typing.Any]:
            # A powered-off scalar overrides its adapter and annotation with literal None.
            module_inputs = {**module_inputs, **dict.fromkeys(null_inputs)}
            module_inputs = self.__numeric_boundary(definition["inputs"], module_inputs)
            self.__validate_value({key: "null" if key in null_inputs else shape for key, shape in definition["inputs"].items()}, module_inputs, f"{node_id}.module.inputs")
            hints = typing.get_type_hints(function, include_extras=True)
            call_style = definition.get("call_style", "structured")
            if call_style == "named":
                arguments = {**copy.deepcopy(module_inputs), **copy.deepcopy(task_config)}
                for name, value in list(arguments.items()):
                    if name not in hints:
                        raise ValueError(f"{node_id}.{name} has no inspected annotation")
                    if name not in null_inputs:
                        arguments[name] = pydantic.TypeAdapter(hints[name]).validate_python(value, strict=True)
            elif call_style == "structured":
                arguments = {"inputs": copy.deepcopy(module_inputs), "config": copy.deepcopy(task_config)}
                for name, value in list(arguments.items()):
                    annotation = hints.get(name)
                    if inspect.isclass(annotation) and issubclass(annotation, pydantic.BaseModel):
                        if name == "inputs" and null_inputs:
                            fields = {key: None if key in null_inputs else pydantic.TypeAdapter(annotation.model_fields[key].annotation).validate_python(item, strict=True) for key, item in value.items()}
                            arguments[name] = annotation.model_construct(**fields)
                        else:
                            arguments[name] = annotation.model_validate(value, strict=True)
            else:
                raise ValueError(f"Unsupported node call style {call_style}")
            self.__log(node_id, "Calling module %s inputs=%s config=%s", definition["name"], self.__log_value(module_inputs), self.__log_value(task_config))
            result = function(**arguments)
            if inspect.isawaitable(result):
                result = asyncio.run(result)
            if isinstance(result, pydantic.BaseModel):
                result = result.model_dump(mode="json")
            return_style = definition.get("return_style", "fields")
            if return_style == "value":
                result = {"result": result}
            elif return_style != "fields":
                raise ValueError(f"Unsupported node return style {return_style}")
            result = self.__numeric_boundary(definition["outputs"], result)
            self.__validate_value(definition["outputs"], result, f"{node_id}.module.outputs")
            self.__log(node_id, "Module %s returned %s", definition["name"], self.__log_value(result))
            return copy.deepcopy(result)

        result = adapter(copy.deepcopy(inputs), lambda values: call_module(values, config), null_inputs) if adapter else call_module(inputs, config)
        self.__validate_value(contract["outputs"], result, f"{node_id}.outputs")
        return self.__record(node_id, result)

    def output(self, node_id: str, value: typing.Any) -> typing.Any:
        node = self.__nodes[node_id]
        if node["kind"] != "output":
            raise ValueError(f"{node_id} is not an output selection")
        edges = [edge for edge in self.__edges if edge["to"]["node"] == node_id]
        edges.sort(key=lambda edge: edge["ui"].get("result_order", 0))
        columns = {edge["ui"].get("result_label", edge["id"]): self.__state["node_results"][edge["from"]["node"]][edge["from"]["port"]] for edge in edges}
        expected = next(iter(columns.values())) if len(edges) == 1 else columns
        if json.dumps(value, sort_keys=True, allow_nan=False) != json.dumps(expected, sort_keys=True, allow_nan=False):
            raise ValueError(f"Generated output selection for {node_id} does not match the DAG")
        if node_id in self.__root_nodes:
            self.__state["results"][node["name"] if self.__named else node_id] = copy.deepcopy(value)
        if len(edges) == 1 and (edges[0]["from"]["node"], edges[0]["from"]["port"]) in self.__null_outputs:
            self.__null_outputs.add((node_id, node["port"]))
        self.__record(node_id, {node["port"]: value})
        return copy.deepcopy(value)

    def finish(self) -> dict[str, typing.Any]:
        """Validate completion inside the generated flow so missing steps fail that flow."""
        if set(self.__state["node_results"]) != set(self.__nodes):
            raise ValueError("The generated workflow did not execute every canvas instance")
        if not any(node["kind"] == "output" for node in self.__root_nodes.values()):
            self.__state["results"] = {(node["name"] if self.__named else node_id): copy.deepcopy(self.__state["node_results"][node_id]) for node_id, node in self.__root_nodes.items()}
        return copy.deepcopy(self.__state["results"])

    def execute(self) -> dict[str, typing.Any]:
        event_delivery.configure_delivery()
        try:
            self.__state["status"] = "running"
            self.__save()
            function = python_module_client.PythonModuleClient(self.__folder / "code").load(self.__state["snapshot"]["build"]["entrypoint"])
            function(self)
            event_delivery.flush_delivery()
            self.__state["status"] = "completed"
            self.__save()
            return self.__state
        except Exception as error:
            self.__state["status"] = "failed"
            self.__state["error"] = str(error)
            self.__save()
            event_delivery.flush_delivery()
            raise


def main() -> None:
    run_folder = pathlib.Path(sys.argv[1]).resolve()
    PrefectWorkflowAdapter(run_folder).execute()


if __name__ == "__main__":
    main()
