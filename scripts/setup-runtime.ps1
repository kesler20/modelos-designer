$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$runtimeEnvironment = Join-Path $env:LOCALAPPDATA 'modelOS/python313'
$env:UV_PROJECT_ENVIRONMENT = $runtimeEnvironment
uv sync --project $projectRoot --python 3.13 --link-mode copy
if ($LASTEXITCODE -ne 0) { throw 'Python environment setup failed' }
New-Item -ItemType Directory -Force -Path (Join-Path $projectRoot '.runtime') | Out-Null
@{ python = Join-Path $runtimeEnvironment 'Scripts/python.exe' } | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $projectRoot '.runtime/python.json') -Encoding utf8
