import importlib.util
import inspect
import sys
import typing
import uuid
import pathlib


class PythonModuleClient:
    def __init__(self, code_root: pathlib.Path):
        self.__root = code_root.resolve()

    def load(self, reference: str) -> typing.Callable[..., typing.Any]:
        relative, symbol = reference.rsplit(":", 1)
        source = (self.__root / relative).resolve()
        if not source.is_relative_to(self.__root):
            raise ValueError("Code reference leaves the run snapshot")
        spec = importlib.util.spec_from_file_location(f"modelos_{uuid.uuid4().hex}", source)
        if spec is None or spec.loader is None:
            raise ValueError(f"Cannot load {reference}")
        module = importlib.util.module_from_spec(spec)
        sys.modules[spec.name] = module
        # Read source directly so rapid same-size edits cannot reuse timestamp-cached bytecode.
        exec(compile(source.read_bytes(), str(source), "exec"), module.__dict__)
        if symbol.startswith("ModelOSUtilities."):
            name = symbol.removeprefix("ModelOSUtilities.")
            if not name.isidentifier() or name.startswith("_"):
                raise ValueError("Invalid utility method")
            method = inspect.getattr_static(module.ModelOSUtilities, name)
            if not isinstance(method, staticmethod):
                raise ValueError("Utility entrypoint must be a static method")
            return method.__func__
        return getattr(module, symbol)
