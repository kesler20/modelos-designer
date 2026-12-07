# Designer release decisions

The public repository owns the Designer source, Python package and release pipeline on main. Private workflows belong to their project workspace. The schema designer independently owns its relational document and editor components.

The release workflow verifies the same wheel and source distribution that it publishes when the package version increases. The global installation is shared by the standalone and cliOS launchers. See the [consolidation plan](../decision_log/2026-12-07-consolidate-designer.md).
