# modelOS

modelOS is a local React workflow designer with a Python server and deterministic Prefect workflow compiler. Author typed Python nodes, connect them on the canvas, and inspect each simulation in Prefect.

## Install and run

Use a Python 3.13 virtual environment. From the release checkout, install the built wheel or install the checkout directly.

```shell
python -m pip install .
```

Change to the directory where you want your workflows and run the designer.

```shell
modelos serve
```

Visit http://127.0.0.1:3001/dsd to open the workflow designer. Use `--port` to change the port or `--project` to select a workspace. A new project starts with Add Node and Multiply Node. Existing projects open their own `.modelos` workspace. Node modules are local Python programs and signature inspection imports them with the permissions of the user running the designer.

The launcher starts a local Prefect service and shuts it down on exit. Set `PREFECT_API_URL` to use an existing Prefect server. Simulate compiles an outdated workflow and runs it. Debug opens the current run in Prefect.

## macOS

From the source checkout on a Mac with Python 3.13, create a virtual environment and install the prebuilt designer.

```sh
python3.13 -m venv ~/.venvs/modelos
~/.venvs/modelos/bin/python -m pip install .
```

Change to your workflow project, then run `~/.venvs/modelos/bin/modelos serve`. Open `http://127.0.0.1:3001/dsd` in your browser. The same wheel is used on Apple Silicon and Intel, and pip selects native dependencies for the Mac.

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

## Build the distributions

The package includes compiled browser assets and the shared workflow validation contracts. Maintainers need Node.js and pnpm to rebuild these after editing TypeScript or React.

```shell
pnpm install --frozen-lockfile
pnpm --dir frontend install --frozen-lockfile
node scripts/build-release.mjs
uv build
```

The wheel and source distribution are written to `dist`. Both install with pip using their local file paths. The distribution name is `modelos-designer`.

## Licence

modelOS is distributed under the [MIT licence](LICENSE). Bundled dependencies retain their own licences, collected in the [third-party notices](modelos_designer/assets/THIRD-PARTY-NOTICES.txt).
