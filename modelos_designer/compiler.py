"""Emit one Prefect task per canvas instance and explicit calls in dependency order."""

import json
import keyword

from .workspace import digest


def scopes(scope):
    yield scope
    for child in scope["children"].values():
        yield from scopes(child)


def scoped_id(path, key):
    if not path:
        return key
    return "scope-" + digest(
        json.dumps([*path, key], ensure_ascii=False, separators=(",", ":")).encode()
    )


def resolve(store, design):
    definitions = {}

    def visit(workflow, path, ancestors, package=None):
        children = {}
        interfaces = {}
        workflow = store.contract("preserveOutputOrder", workflow)
        for node in workflow["nodes"]:
            if node["kind"] != "node":
                continue
            key = node["definition_id"]
            if key in ancestors:
                raise ValueError("Recursive package reference")
            if key not in definitions:
                definitions[key] = store.inspect(key)
            definition = definitions[key]
            interfaces[node["id"]] = store.contract(
                "effectiveInterface", node, definition
            )
            if definition["category"] == "package":
                source = store.read(store.path(definition["src"]))
                children[node["id"]] = visit(
                    source["workflow"], [*path, node["id"]], [*ancestors, key], source
                )
        store.contract(
            "parseWorkflow",
            workflow,
            list(definitions.values()),
            {"interfaces": interfaces},
        )

        def qualify(key):
            return scoped_id(path, key)

        for node in workflow["nodes"]:
            node["id"] = qualify(node["id"])
        for edge in workflow["edges"]:
            for binding in ("from", "to"):
                edge[binding]["node"] = qualify(edge[binding]["node"])
        scope = dict(
            path=path,
            workflow=workflow,
            children={qualify(k): v for k, v in children.items()},
            interfaces={qualify(k): v for k, v in interfaces.items()},
        )
        for direction in ("inputs", "outputs"):
            scope[direction] = {
                key: {**binding, "node": qualify(binding["node"])}
                for key, binding in (package or {}).get(direction, {}).items()
            }
        if package:
            scope["packageId"] = package["id"]
        return scope

    return dict(root=visit(design, [], []), definitions=list(definitions.values()))


def emit(graph):
    definitions = {d["id"]: d for d in graph["definitions"]}
    lines = ["import prefect", "from prefect.cache_policies import NO_CACHE", ""]

    def scope_code(scope, entry, nested):
        for key, child in sorted(scope["children"].items()):
            if key not in {v["node"] for v in scope["inputs"].values()}:
                scope_code(child, "package_" + key.replace(".", "__"), True)
        signature = "ctx, scope_id, inputs, dependencies" if nested else "ctx"
        lines.append(f"def {entry}({signature}):")
        if not nested:
            lines.append("    scope_id = None")
        workflow = scope["workflow"]
        nodes = {n["id"]: n for n in workflow["nodes"]}
        pending = set(nodes)
        calls = []
        while pending:
            ready = sorted(
                key
                for key in pending
                if all(
                    e["from"]["node"] not in pending
                    for e in workflow["edges"]
                    if e["to"]["node"] == key
                )
            )
            if not ready:
                raise ValueError("Workflow contains a cycle")
            for key in ready:
                pending.remove(key)
                node = nodes[key]
                kind = node["kind"]
                symbol = key.replace(".", "__")
                edges = [e for e in workflow["edges"] if e["to"]["node"] == key]

                def upstream(edge):
                    source = edge["from"]
                    variable = "value_" + source["node"].replace(".", "__")
                    return (
                        variable
                        if nodes[source["node"]]["kind"] == "variable"
                        else f"{variable}[{source['port']!r}]"
                    )

                fields = ", ".join(f"{e['to']['port']!r}: {upstream(e)}" for e in edges)
                bindings = {
                    p: b for p, b in scope["inputs"].items() if b["node"] == key
                }
                if key in scope["children"] and not bindings:
                    calls.append(
                        f"value_{symbol} = ctx.package({key!r}, package_{symbol}, {{{fields}}})"
                    )
                    continue
                named = False
                if bindings:
                    supplied = ", ".join(
                        f"{b['port']!r}: inputs[{p!r}]" for p, b in bindings.items()
                    )
                    args, expr = (
                        f"data={{{supplied}}}",
                        f"ctx.bound_input(scope_id,{key!r},data)",
                    )
                elif kind == "node":
                    definition = definitions[node["definition_id"]]
                    policy = node.get(
                        "execution", {"mode": "call", "inputs": {}, "outputs": {}}
                    )
                    args = f"data={{{fields}}}, config=configuration[{key!r}]"
                    expr = f"ctx.node({key!r},data,config"
                    if policy["mode"] == "map" or any(
                        a != "identity"
                        for d in ("inputs", "outputs")
                        for a in policy.get(d, {}).values()
                    ):
                        lines.extend(adapter_code(symbol, policy, definition))
                        expr += f",adapter=adapt_{symbol}"
                    expr += ")"
                    inputs = sorted(definition["inputs"])
                    options = sorted(definition["config"])
                    reserved = {
                        "self",
                        "cls",
                        "ctx",
                        "task",
                        "wait_for",
                        "return_state",
                        "node_id",
                    }
                    named = definition["call_style"] == "named" and all(
                        p.isidentifier()
                        and not keyword.iskeyword(p)
                        and p not in reserved
                        and not p.startswith("adapt_")
                        for p in inputs + options
                    )
                    if named:
                        wired = {e["to"]["port"]: upstream(e) for e in edges}
                        args = ", ".join(
                            [
                                *(f"{p}={wired[p]}" for p in inputs),
                                *(
                                    f"{p}=configuration[{key!r}][{p!r}]"
                                    for p in options
                                ),
                            ]
                        )
                        parameters = ", ".join(
                            inputs + (["*"] + options if options else [])
                        )
                        input_map = "{" + ", ".join(f"{p!r}:{p}" for p in inputs) + "}"
                        config_map = (
                            "{" + ", ".join(f"{p!r}:{p}" for p in options) + "}"
                        )
                        expr = expr.replace(
                            ",data,config", "," + input_map + "," + config_map
                        )
                elif kind == "output":
                    edges.sort(key=lambda e: (e["ui"].get("result_order", 0), e["id"]))
                    columns = ", ".join(
                        f"{e['ui']['result_label']!r}: {upstream(e)}" for e in edges
                    )
                    args = "data=" + (
                        upstream(edges[0]) if len(edges) == 1 else "{" + columns + "}"
                    )
                    expr = f"ctx.output({key!r},data)"
                else:
                    args, expr = f"data=values[{key!r}]", f"ctx.{kind}({key!r},data)"
                signature = (
                    "data, config" if kind == "node" and not bindings else "data"
                )
                logged = "data" if kind in ("node", "variables") else "{'value':data}"
                config = "config" if signature.endswith("config") else "{}"
                if named:
                    signature, logged, config = parameters, input_map, config_map
                lines.extend(
                    [
                        "    @prefect.task(cache_policy=NO_CACHE, retries=0, persist_result=False, log_prints=True)",
                        f"    def step_{symbol}({signature}):",
                        f"        ctx.log_call({key!r},{node['name']!r},{logged},{config})",
                        f"        result = {expr}",
                        f"        ctx.log_result({key!r},result)",
                        "        return result",
                    ]
                )
                calls.append(f"value_{symbol} = ctx.step({key!r},step_{symbol},{args})")
        lines.append(
            "    @prefect.flow(name=ctx.display_name(scope_id), flow_run_name=ctx.display_name(scope_id), validate_parameters=False, retries=0, log_prints=True)"
        )
        lines.append(
            "    def workflow("
            + ("inputs, " if nested else "")
            + "values, configuration):"
        )
        lines.extend(
            "        " + line
            for line in [
                "ctx.begin_flow(scope_id)",
                *calls,
                "return ctx.package_outputs(scope_id)"
                if nested
                else "return ctx.finish()",
            ]
        )
        lines.extend(
            [
                "    return workflow(inputs,*ctx.scope_parameters(scope_id),wait_for=dependencies,return_state=True)"
                if nested
                else "    return workflow(ctx.values,ctx.configuration)",
                "",
            ]
        )

    scope_code(graph["root"], "execute", False)
    return "\n".join(lines)


def adapter_code(symbol, policy, definition):
    def adapt(value, mode):
        return (
            f"[{value}]"
            if mode == "wrap"
            else f"one({value})"
            if mode == "unwrap"
            else value
        )

    inputs = ", ".join(
        f"{p!r}: None if {p!r} in disabled else "
        + adapt(f"row[{p!r}]", policy["inputs"].get(p))
        for p in sorted(definition["inputs"])
    )
    outputs = ", ".join(
        f"{p!r}: " + adapt(f"result[{p!r}]", policy["outputs"].get(p))
        for p in sorted(definition["outputs"])
    )
    lines = [
        f"    def adapt_{symbol}(inputs,call_module,disabled):",
        "        def one(items):",
        "            value, = items",
        "            return value",
        "        def call(row):",
        f"            result = call_module({{{inputs}}})",
        f"            return {{{outputs}}}",
    ]
    if policy["mode"] == "call":
        return [*lines, "        return call(inputs)"]
    ports = sorted(policy["over"])
    lines.append(
        f"        lengths = [len(inputs[p]) for p in {ports!r} if p not in disabled]"
    )
    if policy["length"] == "strict":
        lines.extend(
            [
                "        if len(set(lengths)) > 1:",
                "            raise ValueError('Mapped inputs must have equal lengths')",
            ]
        )
    return [
        *lines,
        f"        rows = [call({{**inputs, **{{p: None if p in disabled else inputs[p][i] for p in {ports!r}}}}}) for i in range(min(lengths, default=1))]",
        f"        return {{p: [row[p] for row in rows] for p in {sorted(definition['outputs'])!r}}}",
    ]
