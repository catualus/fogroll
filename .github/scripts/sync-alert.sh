#!/usr/bin/env bash
# Runs after every daily sync. After one that failed it opens an issue (once). At once when the sync
# refused the new data: no update gets through until someone looks, not even one that only says what
# the game has switched off. For any other failure only if the two runs before it failed too, as
# that's mostly a passing outage. After one that passed it closes those issues again: one left open
# would keep the next from being raised. Needs GH_TOKEN, GH_REPO, RUN_URL, PASSED ("true" when
# nothing failed) and REFUSED ("true" when it refused the data).
set -euo pipefail

REFUSED_TITLE="Daily data sync refused the new data"
FAILED_TITLE="Daily data sync has failed 3 times in a row"

# The numbers of the open issues with this title.
open_issues() {
  gh issue list --state open --limit 100 --json number,title \
    -q ".[] | select(.title == \"$1\") | .number"
}

if [ "${PASSED:-}" = true ]; then
  for title in "$REFUSED_TITLE" "$FAILED_TITLE"; do
    for number in $(open_issues "$title"); do
      gh issue close "$number" --comment "A daily sync has passed again: $RUN_URL"
    done
  done
  exit 0
fi

if [ "${REFUSED:-}" = true ]; then
  title=$REFUSED_TITLE
  happened="The daily sync refused the data it got from upstream. The run: $RUN_URL"
else
  title=$FAILED_TITLE
  happened="The scheduled sync failed in its last three runs. The latest: $RUN_URL"
  previous=$(gh run list --workflow sync.yml --status completed --limit 2 --json conclusion -q '.[].conclusion')
  failures=$(printf '%s\n' "$previous" | grep -cx failure || true)
  if [ "$failures" -lt 2 ]; then
    echo "Earlier runs passed; not raising an issue yet."
    exit 0
  fi
fi

if [ -n "$(open_issues "$title")" ]; then
  echo "An issue is already open."
  exit 0
fi

gh issue create --title "$title" --body "$happened

Its log and its summary say what was wrong. Likely causes:

- **Exit code 1 (refused):** upstream data no longer has the expected shape, or failed an integrity check (a name went missing, a collection shrank, a killer lost its power). The site keeps serving the last good data, and gets no updates until this is solved. Fill in what's missing in \`packages/sync/overrides/\`, fix the adapter in \`packages/sync/src/\`, or wait for upstream.
- **Exit code 2 (crashed):** dbd.tricky.lol unreachable or rate limiting. If it persists, check the API in a browser.

The next daily sync that passes closes this issue."
