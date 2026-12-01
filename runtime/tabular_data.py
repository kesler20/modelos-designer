import csv
import datetime
import decimal
import enum
import json
import math
import pathlib
import sys
import typing

import pandas as pd


class TabularFormat(enum.StrEnum):
    CSV = ".csv"
    TSV = ".tsv"
    XLSX = ".xlsx"
    XLS = ".xls"
    PARQUET = ".parquet"
    FEATHER = ".feather"


def read_table(source: pathlib.Path) -> pd.DataFrame:
    """Load one local table with explicit format and unambiguous column names."""
    file_format = TabularFormat(source.suffix.lower())
    if file_format in (TabularFormat.CSV, TabularFormat.TSV):
        separator = "\t" if file_format == TabularFormat.TSV else ","
        with source.open(encoding="utf-8-sig", newline="") as stream:
            rows = csv.reader(stream, delimiter=separator, strict=True)
            headers = next(rows, [])
            for index, row in enumerate(rows, 1):
                if len(row) != len(headers):
                    raise ValueError(f"Data row {index} has {len(row)} fields, expected {len(headers)}")
        frame = pd.read_csv(source, sep=separator, dtype_backend="numpy_nullable")
    elif file_format in (TabularFormat.XLS, TabularFormat.XLSX):
        raw = pd.read_excel(source, sheet_name=0, header=None, nrows=1)
        headers = raw.iloc[0].tolist() if len(raw) else []
        # Read headers separately because pandas otherwise repairs duplicates silently.
        frame = pd.read_excel(source, sheet_name=0, dtype_backend="numpy_nullable")
    elif file_format == TabularFormat.PARQUET:
        frame = pd.read_parquet(source)
        headers = list(frame.columns)
    else:
        frame = pd.read_feather(source)
        headers = list(frame.columns)
    if not headers or any(not isinstance(name, str) or not name.strip() for name in headers) or len(set(headers)) != len(headers):
        raise ValueError("Data source needs unique, nonempty string column names")
    return frame


def json_cell(value: typing.Any) -> typing.Any:
    """Normalize dataframe scalars into finite JSON without losing integer precision."""
    if isinstance(value, (list, tuple)):
        return [json_cell(item) for item in value]
    if isinstance(value, dict):
        if any(not isinstance(key, str) for key in value):
            raise ValueError("Nested table records require string keys")
        return {key: json_cell(item) for key, item in value.items()}
    if value is None or value is pd.NA or value is pd.NaT:
        return None
    if hasattr(value, "tolist"):
        return json_cell(value.tolist())
    if isinstance(value, (datetime.datetime, datetime.date, datetime.time)):
        return value.isoformat()
    if isinstance(value, decimal.Decimal):
        return str(value)
    if isinstance(value, float) and not math.isfinite(value):
        return None
    if type(value) is int and abs(value) > 9007199254740991:
        raise ValueError("Dataset integers must fit the JSON safe-integer range")
    if not isinstance(value, (str, int, float, bool)):
        raise ValueError(f"Unsupported tabular cell type {type(value).__name__}")
    return value


def column_shape(values: list[typing.Any]) -> str:
    """Infer one column's compact element shape from every normalized cell."""
    shapes = {"null" if item is None else "boolean" if type(item) is bool else "integer" if type(item) is int else "number" if type(item) is float else "string" if isinstance(item, str) else "json" for item in values}
    if shapes and shapes <= {"integer", "number"}:
        return "number" if "number" in shapes else "integer"
    return next(iter(shapes)) if len(shapes) == 1 else "json"


def dataset_source(columns: dict[str, list[typing.Any]]) -> str:
    """Emit a self-contained typed entrypoint for an immutable parsed table."""
    annotations = {"integer": "int", "number": "float", "string": "str", "boolean": "bool", "null": "None", "json": "typing.Any"}
    fields = ", ".join(f"{name!r}: list[{annotations[column_shape(values)]}]" for name, values in columns.items())
    matrix_port = "data"
    while matrix_port in columns:
        matrix_port = "_" + matrix_port
    fields += f", {matrix_port!r}: list[list[typing.Any]]"
    payload = json.dumps(columns, ensure_ascii=True, allow_nan=False, separators=(",", ":"))
    return f'''import json
import typing
import typing_extensions

Table = typing_extensions.TypedDict("Table", {{{fields}}})


def main() -> Table:
    """Read the embedded table without external I/O.

    Returns
    -------
    Table
        Named column lists and a row matrix in source column order.
    """
    columns = json.loads({payload!r})
    return typing.cast(Table, {{**columns, {matrix_port!r}: [list(row) for row in zip(*columns.values())]}})
'''


def main() -> None:
    """Inspect a table for deterministic node generation or a bounded browser preview."""
    frame = read_table(pathlib.Path(sys.argv[1]))
    if len(sys.argv) > 2:
        limit = int(sys.argv[2])
        if limit < 1:
            raise ValueError("Preview count must be positive")
        frame = frame.head(limit)
        columns = {name: [json_cell(value) for value in frame[name].tolist()] for name in frame.columns}
        pd.DataFrame(columns).to_csv(sys.stdout, index=False)
        return
    columns = {name: [json_cell(value) for value in frame[name].tolist()] for name in frame.columns}
    matrix_port = "data"
    while matrix_port in columns:
        matrix_port = "_" + matrix_port
    print(json.dumps({"source": dataset_source(columns), "rows": len(frame), "matrix_port": matrix_port, "columns": list(columns)}, allow_nan=False))


if __name__ == "__main__":
    main()
