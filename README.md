# Linear document map

`linear-docs.json` maps every file in `docs/` on `main` to its Linear document.
`.github/workflows/linear-docs-sync.yml` reads and updates it.

Do not merge or delete this branch. Without the map, the next sync creates
every Linear document again.
