#!/usr/bin/env bash
# Runs after a failed daily sync, and opens an issue (once). At once when the sync refused the new
# data: no update gets through until someone looks, not even one that only says what the game has
# switched off. For any other failure only if the two runs before it failed too, as that's mostly a
# passing outage. Needs GH_TOKEN, GH_REPO, RUN_URL and REFUSED ("true" when it refused the data).
set -euo pipefail

if [ "${REFUSED:-}" = true ]; then
  title="Daily data sync refused the new data"
  happened="The daily sync refused the data it got from upstream. The run: $RUN_URL"
else
  title="Daily data sync has failed 3 times in a row"
  happened="The scheduled sync failed in its last three runs. The latest: $RUN_URL"
  previous=$(gh run list --workflow sync.yml --status completed --limit 2 --json conclusion -q '.[].conclusion')
  failures=$(printf '%s\n' "$previous" | grep -cx failure || true)
  if [ "$failures" -lt 2 ]; then
    echo "Earlier runs passed; not raising an issue yet."
    exit 0
  fi
fi

if [ -n "$(gh issue list --state open --search "in:title \"$title\"" --json number -q '.[].number')" ]; then
  echo "An issue is already open."
  exit 0
fi

gh issue create --title "$title" --body "$happened

Its job summary holds the sync report. Likely causes:

- **Exit code 1 (refused):** upstream data no longer has the expected shape, or failed an integrity check (a collection shrank, a killer lost its power). The site keeps serving the last good data, and gets no updates until this is solved. Fix the adapter in \`packages/sync/src/\` or wait for upstream.
- **Exit code 2 (crashed):** dbd.tricky.lol unreachable or rate limiting. If it persists, check the API in a browser.

Close this issue once a run passes."
