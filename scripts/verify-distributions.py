"""Install and exercise the exact release artifacts in separate clean environments."""

import hashlib
import os
import subprocess
import sys
import tempfile
import venv
from pathlib import Path

root = Path(__file__).resolve().parents[1]
manifest = (root / "SHA256SUMS").read_text().splitlines()
wheel, = (root / "dist").glob("*.whl")
sdist, = (root / "dist").glob("*.tar.gz")
expected = {name: digest for digest, name in (line.split() for line in manifest)}
for artifact in (wheel, sdist):
    with artifact.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != expected["dist/" + artifact.name]:
            raise ValueError(f"Checksum mismatch for {artifact.name}")
    with tempfile.TemporaryDirectory() as folder:
        env = Path(folder) / "env"
        venv.create(env, with_pip=True)
        python = env / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
        subprocess.run([python, "-m", "pip", "install", str(artifact)], cwd=folder, check=True)
        subprocess.run([python, "-I", root / "tests/release_smoke.py"], cwd=folder, check=True)
