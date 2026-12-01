"""Inspect and extend the shared modelOS utility class."""
import ast
import contextlib
import inspect
import json
import pathlib
import sys
import textwrap

from import_node import inspect_contract
from python_module_client import PythonModuleClient


def utility_class(source):
    classes = [node for node in ast.parse(source.lstrip("\ufeff")).body
               if isinstance(node, ast.ClassDef) and node.name == "ModelOSUtilities"]
    if len(classes) != 1:
        raise ValueError("Expected exactly one top-level ModelOSUtilities class")
    return classes[0]


def indent_method(code, indent):
    literal_lines = set()
    for node in ast.walk(ast.parse(code)):
        if isinstance(node, ast.JoinedStr) or isinstance(node, ast.Constant) and isinstance(node.value, (str, bytes)):
            literal_lines.update(range(node.lineno + 1, node.end_lineno + 1))
    lines = [line if number in literal_lines or not line.strip() else indent + line
             for number, line in enumerate(code.splitlines(), 1)]
    return indent + "@staticmethod\n" + "\n".join(lines)


def append(source, entries):
    cls = utility_class(source)
    names = {name for item in cls.body for name in declared_names(item)}
    module_names = {}
    for item in ast.parse(source.lstrip("\ufeff")).body:
        for name in declared_names(item):
            module_names[name] = ast.dump(item)
    additions = []
    methods = []
    rendered = []
    lines = source.splitlines(keepends=True)
    if cls.body[0].lineno == cls.lineno:
        raise ValueError("Put the class body on its own indented line before adding methods")
    first_line = lines[cls.body[0].lineno - 1]
    indent = first_line[:len(first_line) - len(first_line.lstrip())]
    for entry in entries:
        code = textwrap.dedent(entry["code"]).strip()
        tree = ast.parse(code.lstrip("\ufeff"))
        if entry.get("migration"):
            functions = [item for item in tree.body if isinstance(item, ast.FunctionDef) and item.name == "main"]
            if len(functions) != 1:
                raise ValueError("Migration requires one synchronous main method")
            method = functions[0]
            for item in tree.body:
                if item is method or isinstance(item, ast.Expr) and isinstance(item.value, ast.Constant) and isinstance(item.value.value, str):
                    continue
                declared = declared_names(item)
                if not declared or isinstance(item, ast.ImportFrom) and (item.level or item.module == "__future__"):
                    raise ValueError("Merge this module's dependencies manually before migration")
                conflicts = [name for name in declared if name in module_names and module_names[name] != ast.dump(item)]
                if conflicts:
                    raise ValueError("Resolve dependency conflicts manually: " + ", ".join(conflicts))
                if any(name not in module_names for name in declared):
                    additions.append(ast.unparse(item))
                module_names.update({name: ast.dump(item) for name in declared})
            method.name = entry["name"]
            if any(isinstance(item, ast.Name) and item.id == "main" for item in ast.walk(method)):
                raise ValueError("Resolve references to the standalone main function manually")
            code = ast.unparse(method)
        else:
            if len(tree.body) != 1 or not isinstance(tree.body[0], ast.FunctionDef):
                raise ValueError("Enter exactly one synchronous typed method definition")
            method = tree.body[0]
            if not ast.get_docstring(method):
                raise ValueError("Add a NumPy docstring describing this utility, its parameters, return value and side effects")
        if method.decorator_list or method.name.startswith("_") or method.name in names:
            raise ValueError(f"Method {method.name} must be public, unique and have no decorators")
        names.add(method.name)
        methods.append(method.name)
        rendered.append(indent_method(code, indent))
    newline = "\r\n" if "\r\n" in source else "\n"
    lines.insert(cls.end_lineno, ("\n\n" + "\n\n".join(rendered) + "\n").replace("\n", newline))
    if additions:
        # Insert after module docstring and future imports, before the utility class.
        start = min([cls.lineno, *(item.lineno for item in cls.decorator_list)])
        lines.insert(start - 1, ("\n".join(additions) + "\n\n").replace("\n", newline))
    return "".join(lines), methods


def declared_names(item):
    if isinstance(item, (ast.Import, ast.ImportFrom)):
        return [alias.asname or alias.name.split(".")[0] for alias in item.names if alias.name != "*"]
    if isinstance(item, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
        return [item.name]
    if isinstance(item, (ast.Assign, ast.AnnAssign)):
        targets = item.targets if isinstance(item, ast.Assign) else [item.target]
        if all(isinstance(target, ast.Name) for target in targets):
            return [target.id for target in targets]
    return []


def discover(file, source):
    cls = utility_class(source)
    with contextlib.redirect_stdout(sys.stderr):
        utility = PythonModuleClient(file.parent).load(f"{file.name}:ModelOSUtilities")
        contracts, errors = {}, {}
        declared = [item for item in cls.body if isinstance(item, (ast.FunctionDef, ast.AsyncFunctionDef)) and not item.name.startswith("_")]
        for method in declared:
            name = method.name
            try:
                if sum(item.name == name for item in declared) != 1:
                    raise ValueError("Duplicate method")
                value = inspect.getattr_static(utility, name)
                if (not isinstance(value, staticmethod) or isinstance(method, ast.AsyncFunctionDef)
                        or inspect.iscoroutinefunction(value.__func__) or inspect.isasyncgenfunction(value.__func__)
                        or inspect.isgeneratorfunction(value.__func__)):
                    raise ValueError("Expected a synchronous static method")
                contracts[name] = inspect_contract(value.__func__, "main")
            except Exception as error:
                errors[name] = str(error)
        return contracts, errors


def main():
    request = json.loads(pathlib.Path(sys.argv[1]).read_text(encoding="utf-8"))
    file = pathlib.Path(sys.argv[2])
    source, methods = request["source"], []
    if request["entries"]:
        source, methods = append(source, request["entries"])
    file.write_text(source, encoding="utf-8", newline="")
    contracts, errors = discover(file, source)
    print(json.dumps(dict(source=source, methods=methods, contracts=contracts, errors=errors), allow_nan=False))


if __name__ == "__main__":
    main()
