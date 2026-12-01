$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$pythonConfig = Get-Content -LiteralPath (Join-Path $projectRoot '.runtime/python.json') -Raw | ConvertFrom-Json
$env:PREFECT_HOME = Join-Path $env:LOCALAPPDATA 'modelOS/prefect'
$env:PREFECT_SERVER_ANALYTICS_ENABLED = 'false'
$env:PREFECT_API_URL = 'http://127.0.0.1:4201/api'
$env:PREFECT_SERVER_UI_API_URL = 'http://127.0.0.1:4201/api'
& $pythonConfig.python -m prefect server start --host 127.0.0.1 --port 4201
