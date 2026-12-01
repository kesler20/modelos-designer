---
name: modelos
description: Author or stage a Python node for the local modelOS workflow designer, including pending canvas requests.
---

Work from the project directory containing `.modelos`. Read pending node requests at `.modelos/requests/*/request.json`. Select the queued request matching the user's instruction. A listening agent can poll the same files. For multiple consumers, claim the request through `POST /v1/requests/{id}/claim` on the running designer before starting work.

Write one Python module with a synchronous, typed `main`. Positional-or-keyword parameters are inputs and keyword-only parameters are configuration. Type the return value. Use a TypedDict for named output ports. Document the node's inputs, outputs and side effects. Keep module import free of side effects since modelOS imports it to inspect the signature.

Stage the module for the canvas request with `modelos node register --request REQUEST_ID --file candidate.py`. For a direct chat request, use `modelos node register --name "Display name" --file candidate.py`. Keep the returned request ID and report the inspected interface. For direct source registration in place, create the file beneath `.modelos/sources`.

The user reviews source and ports before approving in the designer or explicitly requesting `modelos node register --request REQUEST_ID --approve`. Workflow compilation, generated scripts and registry JSON are owned by modelOS.
