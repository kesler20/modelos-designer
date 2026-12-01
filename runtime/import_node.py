import typing
import inspect
import json
import sys
import pathlib

import pydantic
import typing_extensions

import python_module_client


def compact_shape(schema: dict[str, typing.Any], definitions: dict[str, typing.Any], references: tuple[str, ...] = (), strict: bool = False) -> object:
    """Convert supported finite JSON schemas into the compact DSL grammar."""
    unsupported = {"enum", "const", "format", "minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum",
                   "multipleOf", "minLength", "maxLength", "pattern", "minItems", "maxItems", "uniqueItems",
                   "prefixItems", "minProperties", "maxProperties"}.intersection(schema)
    if unsupported:
        raise ValueError(f"Compact schemas cannot represent annotation constraints {sorted(unsupported)}")
    if "$ref" in schema:
        reference = schema["$ref"].split("/")[-1]
        if reference in references:
            raise ValueError("Recursive annotations cannot describe a finite compact schema")
        return compact_shape(definitions[reference], definitions, (*references, reference), strict)
    kind = schema.get("type")
    if kind in ("integer", "number"):
        return kind
    if kind in ("string", "boolean", "null"):
        return kind
    if kind == "array":
        return [compact_shape(schema.get("items", {}), definitions, references, strict)]
    if kind == "object" and "properties" in schema:
        if strict and set(schema.get("required", [])) != set(schema["properties"]):
            raise ValueError("Every nested object field must be required. Optional or defaulted fields cannot be represented")
        if strict and schema.get("additionalProperties") not in (None, False):
            raise ValueError("Objects with arbitrary keys cannot be represented by named-field schemas")
        return {name: compact_shape(field, definitions, references, strict) for name, field in schema["properties"].items()}
    if kind == "object" and isinstance(schema.get("additionalProperties"), dict) and schema["additionalProperties"]:
        raise ValueError("Typed dictionaries with arbitrary keys are not a compact named-field schema")
    if not schema or kind == "object":
        if strict and kind == "object":
            raise ValueError("Objects with arbitrary keys require an explicit TypedDict or Pydantic field schema")
        return "json"
    raise ValueError(f"Unsupported JSON-only interface schema {schema}")


def model_contract(model: type[pydantic.BaseModel]) -> tuple[dict[str, typing.Any], dict[str, typing.Any]]:
    """Read the explicit field contracts and literal configuration defaults."""
    schema = model.model_json_schema()
    shape = compact_shape(schema, schema.get("$defs", {}))
    defaults = {name: field.default for name, field in model.model_fields.items() if not field.is_required() and field.default_factory is None}
    return shape, defaults


def validate_annotation(annotation: typing.Any, ancestors: tuple[typing.Any, ...] = ()) -> None:
    """Reject Python types whose native semantics exceed compact JSON shapes."""
    if annotation is inspect.Signature.empty:
        raise ValueError("Every main parameter and its return value require type annotations")
    if any(annotation is primitive for primitive in (int, float, str, bool, type(None), typing.Any)):
        return
    if any(annotation is ancestor for ancestor in ancestors):
        raise ValueError("Recursive annotations cannot describe a finite compact schema")
    descendants = (*ancestors, annotation)
    origin = typing.get_origin(annotation)
    if origin in (list, typing.Required, typing_extensions.Required):
        arguments = typing.get_args(annotation)
        if len(arguments) != 1:
            raise ValueError("List annotations require exactly one element type")
        validate_annotation(arguments[0], descendants)
        return
    if typing_extensions.is_typeddict(annotation):
        if getattr(annotation, "__optional_keys__", frozenset()):
            raise ValueError("Optional TypedDict fields are not supported by required-field schemas")
        for field in typing.get_type_hints(annotation, include_extras=True).values():
            validate_annotation(field, descendants)
        return
    if inspect.isclass(annotation) and issubclass(annotation, pydantic.BaseModel):
        for field in annotation.model_fields.values():
            validate_annotation(field.annotation, descendants)
        return
    raise ValueError(f"Unsupported compact JSON annotation {annotation!r}. Use float, str, bool, None, Any, list, TypedDict or Pydantic models")


def annotation_shape(annotation: typing.Any) -> object:
    """Inspect a faithful compact JSON annotation without guessing absent types."""
    validate_annotation(annotation)
    schema = pydantic.TypeAdapter(annotation).json_schema()
    return compact_shape(schema, schema.get("$defs", {}), strict=True)


def inspect_contract(function: typing.Callable, symbol: str) -> dict[str, typing.Any]:
    """Read a selected entrypoint's calling convention and JSON boundary shapes."""
    annotations = typing.get_type_hints(function, include_extras=True)
    if symbol == "main":
        inputs = {}
        config = {}
        defaults = {}
        for name, parameter in inspect.signature(function).parameters.items():
            if parameter.kind not in (inspect.Parameter.POSITIONAL_OR_KEYWORD, inspect.Parameter.KEYWORD_ONLY):
                raise ValueError("main supports named inputs and keyword-only configuration, without positional-only or variadic parameters")
            shape = annotation_shape(annotations.get(name, inspect.Signature.empty))
            if parameter.kind == inspect.Parameter.POSITIONAL_OR_KEYWORD:
                if parameter.default is not inspect.Parameter.empty:
                    raise ValueError(f"Input {name} cannot have a default. Put configuration after *")
                inputs[name] = shape
            else:
                config[name] = shape
                if parameter.default is not inspect.Parameter.empty:
                    pydantic.TypeAdapter(annotations[name]).validate_python(parameter.default, strict=True)
                    json.dumps(parameter.default, allow_nan=False)
                    defaults[name] = parameter.default
        result_annotation = annotations.get("return", inspect.Signature.empty)
        result_shape = annotation_shape(result_annotation)
        named_outputs = typing_extensions.is_typeddict(result_annotation) or (inspect.isclass(result_annotation) and issubclass(result_annotation, pydantic.BaseModel))
        outputs = result_shape if named_outputs else {"result": result_shape}
        return {"inputs": inputs, "config": config, "defaults": defaults, "outputs": outputs,
                "call_style": "named", "return_style": "fields" if named_outputs else "value"}
    if symbol != "execute":
        raise ValueError("Node entrypoint must be main, or explicit legacy execute")
    contracts = {}
    defaults = {}
    for field, annotation_name in [("inputs", "inputs"), ("config", "config"), ("outputs", "return")]:
        model = annotations.get(annotation_name)
        if not inspect.isclass(model) or not issubclass(model, pydantic.BaseModel):
            raise ValueError("Imported nodes must annotate inputs, config and outputs with Pydantic models")
        contracts[field], current_defaults = model_contract(model)
        if field == "config":
            defaults = current_defaults
    return {**contracts, "defaults": defaults, "call_style": "structured", "return_style": "fields"}


def main() -> None:
    """Print a deterministic signature contract for the requested source entrypoint."""
    source = pathlib.Path(sys.argv[1]).resolve()
    symbol = sys.argv[2] if len(sys.argv) > 2 else "main"
    function = python_module_client.PythonModuleClient(source.parent).load(f"{source.name}:{symbol}")
    print(json.dumps(inspect_contract(function, symbol), allow_nan=False, sort_keys=True))


if __name__ == "__main__":
    main()
