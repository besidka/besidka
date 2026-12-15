#!/usr/bin/env bash
# Validates the model catalog for the weekly models.dev drift check
# (.github/workflows/models-drift-check.yml): lint, typecheck and the model
# catalog unit tests, in that order, stopping at the first failure.
#
# Usage: scripts/validate-model-catalog.sh <log-file>
#
# Everything the checks print goes to <log-file> and to stderr, so the job
# log still shows it live. Only the exit code of the first failing check
# (0 when all pass) is printed to stdout, so a workflow can capture it into
# a step output without failing the step.

set -u

log_file="${1:?usage: scripts/validate-model-catalog.sh <log-file>}"

: > "$log_file"

run_check() {
  echo "\$ $*" | tee -a "$log_file" >&2
  "$@" 2>&1 | tee -a "$log_file" >&2

  return "${PIPESTATUS[0]}"
}

exit_code=0

run_check pnpm run lint || exit_code=$?

if [ "$exit_code" -eq 0 ]; then
  run_check pnpm run typecheck || exit_code=$?
fi

if [ "$exit_code" -eq 0 ]; then
  run_check pnpm exec vitest run \
    tests/unit/providers \
    tests/unit/scripts \
    tests/unit/utils/model.spec.ts \
    tests/unit/utils/cost-map.spec.ts \
    tests/unit/utils/models-picker.spec.ts \
    tests/unit/components/ChatInput/ModelsTrigger.spec.ts \
    tests/unit/components/ChatInput/ModelsTrigger.research.spec.ts \
    tests/unit/components/ChatInput/ModelsTrigger/Search.spec.ts \
    tests/unit/components/ChatInput/ModelsTrigger/ProviderRail.spec.ts \
    tests/unit/components/ChatInput/ModelsTrigger/ModelItem.spec.ts \
    tests/unit/components/ChatInput/ModelsTrigger/ModelDetail.spec.ts \
    tests/unit/components/ChatInput/ModelsTrigger/FilterDropdown.spec.ts \
    || exit_code=$?
fi

echo "$exit_code"
