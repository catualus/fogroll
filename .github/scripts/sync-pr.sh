#!/usr/bin/env bash
# Opens or updates the daily sync's pull request, after `pnpm sync` has rewritten data/lock.json.
# Run by .github/workflows/sync.yml from the repository root, with GH_TOKEN set.
#
# The PR lives on one branch, sync/data. It is rebuilt from main each time, unless someone has
# pushed their own commits to it (override fixes); then it only gets a comment, so their work is
# never overwritten.
set -euo pipefail

BRANCH=sync/data
LOCK=data/lock.json
OUT="${RUNNER_TEMP:-/tmp}/sync-pr"
BOT_EMAIL="41898282+github-actions[bot]@users.noreply.github.com"

if git diff --quiet HEAD -- "$LOCK"; then
  echo "The data matches main; nothing to propose."
  exit 0
fi

if git ls-remote --exit-code --heads origin "$BRANCH" >/dev/null; then
  git fetch --quiet origin "$BRANCH"
  if git diff --quiet FETCH_HEAD -- "$LOCK"; then
    echo "The open sync branch already has this data; nothing to do."
    exit 0
  fi
  others=$(git log --format=%ae HEAD..FETCH_HEAD | grep -cvF "$BOT_EMAIL" || true)
  if [ "$others" -gt 0 ]; then
    hash=$(node -p "require('./$LOCK').snapshotHash")
    version=$(node -p "require('./$LOCK').gameVersion")
    if gh pr view "$BRANCH" --json comments -q '.comments[].body' 2>/dev/null | grep -qF "$hash"; then
      echo "Already told the open PR about this data."
      exit 0
    fi
    gh pr comment "$BRANCH" --body "The game data changed again upstream (now game $version, \`${hash:0:12}\`). This branch has commits from a person, so the sync won't overwrite it: run \`pnpm sync\` on this branch and push the new \`$LOCK\`."
    exit 0
  fi
fi

# Only now, with something new to propose, read the wiki for icons of the new content. A missing
# perk icon or portrait fails this step, but the PR still opens and lists it. Run without the
# token: it needs none.
env -u GH_TOKEN pnpm icons || echo "::warning::Some perk icons or portraits are missing; the PR lists them."

git show "HEAD:$LOCK" >"$RUNNER_TEMP/previous-lock.json" 2>/dev/null || echo null >"$RUNNER_TEMP/previous-lock.json"
node packages/sync/src/pr-cli.ts "$RUNNER_TEMP/previous-lock.json" "$OUT"
title=$(cat "$OUT/title.txt")

git config user.name "github-actions[bot]"
git config user.email "$BOT_EMAIL"
git switch --quiet -C "$BRANCH"
git add "$LOCK"
git commit --quiet -m "$title"
# Checkout kept no credentials; git asks gh, which reads GH_TOKEN from this step only.
gh auth setup-git
git push --quiet --force origin "$BRANCH"

if [ "$(gh pr view "$BRANCH" --json state -q .state 2>/dev/null || true)" = "OPEN" ]; then
  gh pr edit "$BRANCH" --title "$title" --body-file "$OUT/body.md"
else
  gh pr create --base main --head "$BRANCH" --title "$title" --body-file "$OUT/body.md"
fi
