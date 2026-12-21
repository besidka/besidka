---
paths:
  - '.github/**'
  - 'scripts/ci/**'
  - 'scripts/pr.mjs'
---

# GitHub Actions

Read `.github/workflows/README.md` for what each workflow does and the security
model. Pin every third-party action in a workflow with secrets to a full commit
SHA, never use `pull_request_target`, and keep `pr-check.yml` free of path
filters: its results are required on `main`.

**Token usage**: Always use `${{ github.token }}` instead of `${{ secrets.GITHUB_TOKEN }}`:

```yaml
# Correct - recommended syntax
env:
  GH_TOKEN: ${{ github.token }}
  GITHUB_TOKEN: ${{ github.token }}

# Wrong - deprecated syntax
env:
  GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}
```

Both refer to the same automatically-generated token, but `github.token` is GitHub's current recommendation for:
- Clearer semantics (context value, not a user-configured secret)
- Shorter, more readable syntax
- Consistency with official documentation

**Permissions**: Token permissions are controlled by the workflow's `permissions` block, not the syntax used to access it.
