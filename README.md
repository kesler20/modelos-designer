# modelOS

modelOS is a local React workflow designer with a Python server and deterministic Prefect workflow compiler. Author typed Python nodes, connect them on the canvas, and inspect each simulation in Prefect.

## Install and launch

Install [uv](https://docs.astral.sh/uv/getting-started/installation/) once per machine.
On Windows use `winget install --id astral-sh.uv -e`. On macOS or Linux with
Homebrew use `brew install uv`. Linux users can also use the standalone installer
linked above. Open a new terminal and run

```shell
uv tool install modelos-designer
uv tool update-shell
```

Open a new shell if uv updated your PATH. From your workflow project directory run

```shell
modelos serve
```

Open http://127.0.0.1:3001/dsd. Use `--port` to change the port or
`--project` to select a different project directory. Each project keeps its
workflows, schemas and node sources in its own `.modelos` directory. A new
workspace starts with Add Node and Multiply Node. Node inspection imports
project Python code with your user permissions.

The launcher starts a local Prefect service and shuts it down on exit. Set
`PREFECT_API_URL` to use an existing service. Simulate compiles and runs a
workflow. Debug opens the current run in Prefect.

## Update

Stop Designer, run `uv tool upgrade modelos-designer`, then run `modelos serve`
from the same project. Upgrading the tool preserves the project workspace.
uv selects Python automatically. To choose a specific supported interpreter, use
`uv tool install --force --python 3.12 modelos-designer`. The release matrix
verifies CPython 3.11 through 3.14 on Windows, Linux and macOS.

## Author nodes with a coding agent

From the project directory, install the modelOS skill for the agent you use.

```shell
modelos skill install claude
modelos skill install codex
```

Generate from prompt saves JSON under `.modelos/requests`. Ask your agent to process that request or configure your own agent to watch the directory. The skill explains typed inputs, configuration, outputs and review. modelOS derives the interface from the Python source.

```shell
modelos node register --request REQUEST_ID --file candidate.py
modelos node register --name Average --file .modelos/sources/math/average.py
modelos node register --request REQUEST_ID --approve
```

The first two commands stage a proposal. Approve it in the designer or use the third command after reviewing the source. Registration adds the definition to the library. Add a canvas instance from the library to wire it into a workflow.

## Develop and release

For Designer development, clone `https://github.com/kesler20/modelos-designer.git`
once per machine and work on `main`. Pull before starting on a different
machine. For workflow development, start Designer in the project that owns
the workflow. Its `.modelos/` directory belongs to that project. Updating
Designer or pulling its source does not transfer workflows between machines.

The package includes compiled browser assets and the shared workflow validation contracts. Maintainers need Node.js and pnpm to rebuild these after editing TypeScript or React.

```shell
pnpm install --frozen-lockfile
pnpm --dir frontend install --frozen-lockfile
node scripts/build-release.mjs
uv build
```

The wheel and source distribution are written to `dist`. Both install with pip using their local file paths. The distribution name is `modelos-designer`.

After building, test your source changes from the checkout with
`uv run modelos serve --project PATH_TO_SCRATCH_PROJECT`. The global
`modelos` command continues to run the released version.

Every push to `main` builds and smoke-tests the wheel and source distribution.
For a release, run `uv version X.Y.Z` with the new version, commit
`pyproject.toml` and `uv.lock`, and push to `main`. After verification,
the third GitHub Actions job publishes both tested archives to PyPI.
Other machines pick up the release with `uv tool upgrade modelos-designer`.
See the [release workflow](https://github.com/kesler20/modelos-designer/actions/workflows/package.yml)
and the [published versions](https://pypi.org/project/modelos-designer/#history).

## Licence

modelOS is distributed under the [MIT licence](LICENSE). Bundled dependencies retain their own licences, collected in the [third-party notices](modelos_designer/assets/THIRD-PARTY-NOTICES.txt).
