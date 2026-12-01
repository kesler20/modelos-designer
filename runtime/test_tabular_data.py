import csv
import datetime
import pathlib
import tempfile
import unittest

import pandas as pd

import import_node
import python_module_client
import tabular_data


class TabularDataTests(unittest.TestCase):
    def test_formats_produce_inspectable_typed_entrypoints(self) -> None:
        """Supported tables yield deterministic named list outputs and exact data."""
        with tempfile.TemporaryDirectory() as folder:
            root = pathlib.Path(folder)
            frame = pd.DataFrame({"values": [1, 2], "label": ["a", "b"]})
            for extension in ("csv", "tsv", "xlsx", "parquet", "feather"):
                with self.subTest(extension=extension):
                    source = root / f"table.{extension}"
                    if extension in ("csv", "tsv"):
                        frame.to_csv(source, sep="\t" if extension == "tsv" else ",", index=False)
                    elif extension == "xlsx":
                        frame.to_excel(source, index=False)
                    elif extension == "parquet":
                        frame.to_parquet(source, index=False)
                    else:
                        frame.to_feather(source)
                    table = tabular_data.read_table(source)
                    columns = {name: [tabular_data.json_cell(value) for value in table[name].tolist()] for name in table.columns}
                    generated = tabular_data.dataset_source(columns)
                    self.assertEqual(generated, tabular_data.dataset_source(columns))
                    module = root / "generated.py"
                    module.write_text(generated, encoding="utf-8")
                    function = python_module_client.PythonModuleClient(root).load("generated.py:main")
                    contract = import_node.inspect_contract(function, "main")
                    self.assertEqual(contract["outputs"], {"values": ["integer"], "label": ["string"], "data": [["json"]]})
                    self.assertEqual(function(), {"values": [1, 2], "label": ["a", "b"], "data": [[1, "a"], [2, "b"]]})
                    self.assertEqual(contract["inputs"], {})

    def test_tabular_validation_rejects_ambiguous_data(self) -> None:
        """Duplicate headers, missing cells and non-tabular sources cannot publish."""
        with tempfile.TemporaryDirectory() as folder:
            source = pathlib.Path(folder) / "bad.csv"
            for content in ("a,a\n1,2\n", "a,\n1,2\n", "a,b\n1\n", 'a,b\n"1,2\n'):
                with self.subTest(content=content):
                    source.write_text(content, encoding="utf-8")
                    with self.assertRaises((ValueError, pd.errors.ParserError, csv.Error)):
                        tabular_data.read_table(source)
            for extension in ("json", "png", "jpg", "pdf"):
                with self.assertRaises(ValueError):
                    tabular_data.read_table(pathlib.Path(folder) / f"data.{extension}")

    def test_normalized_values_obey_json_shapes(self) -> None:
        """Nulls remain nullable Any columns and safe integers retain exact precision."""
        self.assertEqual(tabular_data.column_shape([1, None]), "json")
        self.assertEqual(tabular_data.column_shape([1, 2.5]), "number")
        self.assertEqual(tabular_data.column_shape([]), "json")
        self.assertEqual(tabular_data.json_cell(9007199254740991), 9007199254740991)
        self.assertIsNone(tabular_data.json_cell(float("nan")))
        self.assertEqual(tabular_data.json_cell(datetime.date(2026, 11, 7)), "2026-11-07")
        with self.assertRaises(ValueError):
            tabular_data.json_cell(9007199254740992)

    def test_matrix_port_does_not_replace_a_column_named_data(self) -> None:
        """The general matrix has a distinct stable port even when data is a column."""
        with tempfile.TemporaryDirectory() as folder:
            root = pathlib.Path(folder)
            columns = {"data": [1, 2], "_data": [3, 4]}
            (root / "matrix.py").write_text(tabular_data.dataset_source(columns), encoding="utf-8")
            function = python_module_client.PythonModuleClient(root).load("matrix.py:main")
            self.assertEqual(function(), {"data": [1, 2], "_data": [3, 4], "__data": [[1, 3], [2, 4]]})


if __name__ == "__main__":
    unittest.main()
