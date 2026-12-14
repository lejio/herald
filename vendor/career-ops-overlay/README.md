# Project X career-ops overlay

Source of truth for PX-specific files applied onto the pinned `vendor/career-ops` submodule.

| File | Purpose |
|------|---------|
| `modes/px-fit.md` | Slim fit eval mode (Codex + ChatGPT) |
| `modes/oferta.md` | PX work-auth / EAD wording for full oferta path |
| `openai-eval.mjs` | Upstream eval CLI + `--mode-file` / slim fit |
| `patches/px-overlay.diff` | Diff vs upstream pin (documentation / review) |

## Apply

```bash
npm run sync:career-ops
```

Bridge resolves `modes/px-fit.md` from this overlay at **runtime** (Codex prompt + ChatGPT `--mode-file` absolute path). `openai-eval.mjs` must be **synced into** `vendor/career-ops` before ChatGPT evaluate — it cannot run from the overlay folder (relative imports to career-ops modules).

## Edit workflow

1. Change files here (not inside `vendor/career-ops`).
2. `npm run sync:career-ops`
3. Re-run evaluate / smoke tests.

Do not commit edits inside the submodule except when intentionally bumping the pin.
