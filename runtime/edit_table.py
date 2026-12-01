"""Read and edit a bounded dataset view while keeping rows outside the view."""
import csv
import json
import pathlib
import sys
import typing

from tabular_data import json_cell, read_table


def workbook_for_edit(source: pathlib.Path):
    """Open a workbook only when saving can preserve every formula result."""
    import openpyxl

    workbook = openpyxl.load_workbook(source)
    if any(cell.data_type == "f" for sheet in workbook for row in sheet.iter_rows() for cell in row):
        workbook.close()
        raise ValueError("This XLSX contains formulas. Edit it in Excel to preserve calculated values.")
    return workbook


def edit_table(source: pathlib.Path, destination: pathlib.Path, patch: dict[str, typing.Any]) -> None:
    """Apply changed cells and column labels, preserving the first sheet's peers in XLSX."""
    frame = read_table(source)
    headers = patch["columns"]
    if len(headers) != len(frame.columns) or len(set(headers)) != len(headers) or any(not name.strip() for name in headers):
        raise ValueError("Use a unique nonempty name for each existing column")
    cells = patch["cells"]
    for cell in cells:
        if not (0 <= cell["row"] < len(frame) and 0 <= cell["column"] < len(headers)):
            raise ValueError("Cell is outside the data table")
    extension = source.suffix.lower()
    if extension in (".csv", ".tsv"):
        delimiter = "\t" if extension == ".tsv" else ","
        with source.open(encoding="utf-8-sig", newline="") as stream:
            records = list(csv.reader(stream, delimiter=delimiter, strict=True))
        data = [record for record in records[1:] if record]
        if len(data) != len(frame):
            raise ValueError("Could not align the editable rows with the source records")
        for cell in cells:
            value = cell["value"]
            data[cell["row"]][cell["column"]] = "" if value is None else value
        records[0] = headers
        encoding = "utf-8-sig" if source.read_bytes().startswith(b"\xef\xbb\xbf") else "utf-8"
        with destination.open("w", encoding=encoding, newline="") as stream:
            csv.writer(stream, delimiter=delimiter).writerows(records)
        return
    if extension == ".xlsx":
        workbook = workbook_for_edit(source)
        sheet = workbook.worksheets[0]
        for index, name in enumerate(headers, 1):
            sheet.cell(1, index).value = name
            sheet.cell(1, index).data_type = "s"
        for cell in cells:
            value = cell["value"]
            entry = sheet.cell(cell["row"] + 2, cell["column"] + 1)
            entry.value = value
            if isinstance(value, str):
                entry.data_type = "s"
        workbook.save(destination)
        workbook.close()
        return
    for column in {cell["column"] for cell in cells}:
        frame[frame.columns[column]] = frame.iloc[:, column].astype(object)
    for cell in cells:
        frame.iat[cell["row"], cell["column"]] = cell["value"]
    frame.columns = headers
    if extension == ".parquet":
        frame.to_parquet(destination, index=None)
    elif extension == ".feather":
        frame.to_feather(destination)
    else:
        raise ValueError("Convert legacy XLS to XLSX to edit this table")


def main() -> None:
    """Print editable rows or write a candidate dataset for validation."""
    source = pathlib.Path(sys.argv[1])
    if len(sys.argv) == 5:
        patch = json.loads(pathlib.Path(sys.argv[3]).read_text(encoding="utf-8"))
        edit_table(source, pathlib.Path(sys.argv[4]), patch)
        return
    frame = read_table(source)
    limit, offset = int(sys.argv[2]), int(sys.argv[3])
    rows = [[json_cell(cell) for cell in row] for row in frame.iloc[offset:offset + limit].itertuples(index=False, name=None)]
    reason = None
    if source.suffix.lower() == ".xlsx":
        try:
            workbook_for_edit(source).close()
        except ValueError as error:
            reason = str(error)
    if source.suffix.lower() == ".xls":
        reason = "Convert legacy XLS to XLSX to edit this table."
    print(json.dumps({"columns": list(frame.columns), "rows": rows, "total": len(frame), "readOnlyReason": reason}, allow_nan=False))


if __name__ == "__main__":
    main()
