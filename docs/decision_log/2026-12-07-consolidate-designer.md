# Consolidate modelOS Designer and publish from main

Use one public repository and one permanent branch. Start from the public package, reconcile product edits from the development checkout, preserve the MIT licence and keep personal workspace data outside Git. Verify a complete hash-checked copy and open the latest schema and workflow before retiring the old checkout. Archive the old remote after a successful public installation and workspace recovery.

GitHub Actions runs Install and build, Smoke test and verify, then Package and publish. Install locked JavaScript dependencies and build a wheel and source distribution once. Verify both archives in clean installations on Linux, Windows and both macOS architectures, targeting standard CPython 3.11 through 3.14. A version increase on main publishes the verified archives through PyPI Trusted Publishing. A retry compares existing file digests and uploads only missing files.

Document global uv installation, launch and upgrades. The standalone command and cliOS launcher use the same installation. Preserve workspace selection, locks, service reuse and logs. Acceptance requires the hosted pipeline, installation from PyPI, workspace-preserving upgrade and a working recovered workspace.
