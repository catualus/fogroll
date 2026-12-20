#!/usr/bin/env bash
# Runs after a failed daily sync. If the two runs before it failed too, opens an issue (once):
# three failures in a row usually mean upstream changed its format, not a passing outage.
# Needs GH_TOKEN, GH_REPO and RUN_URL.
set -euo pipefail

TITLE="Daily data sync has failed 3 times in a row"

previous=$(gh run list --workflow sync.yml --status completed --limit 2 --json conclusion -q '.[].conclusion')
failures=$(printf '%s\n' "$previous" | grep -cx failure || true)
if [ "$failures" -lt 2 ]; then
  echo "Earlier runs passed; not raising an issue yet."
  exit 0
fi

if [ -n "$(gh issue list --state open --search "in:title \"$TITLE\"" --json number -q '.[].number')" ]; then
  echo "An issue is already open."
  exit 0
fi

gh issue create --title "$TITLE" --body "The scheduled sync failed in its last three runs. The latest: $RUN_URL

Its job summary holds the sync report. Likely causes:

- **Exit code 1 (blocked):** upstream data no longer has the expected shape, or failed an integrity check (a collection shrank, a killer lost its power). The site keeps serving the last good data. Fix the adapter in \`packages/sync/src/\` or wait for upstream.
- **Exit code 2 (crashed):** dbd.tricky.lol unreachable or rate limiting. If it persists, check the API in a browser.

Close this issue once a run passes."
