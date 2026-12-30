#!/usr/bin/env bash
# Decides what the daily sync's pull request needs, after `pnpm sync` has rewritten
# data/lock.json. Only reads: sync-pr.sh acts on it, in a job that runs no packages. Run by
# .github/workflows/sync.yml from the repository root, with GH_TOKEN set.
#
# Writes to GITHUB_OUTPUT:
#   action  none, propose, comment (someone's commits are on the branch), or withdraw (the data is
#           main's again, so what the open pull request proposes is out of date)
#   pr      the open pull request's number, or empty
#   seen    the commit the branch is at, or empty
#
# The PR lives on one branch, sync/data. It is rebuilt from main each time, unless someone has
# pushed their own commits to it (override fixes); then it only gets a comment, so their work is
# never overwritten.
set -euo pipefail

BRANCH=sync/data
LOCK=data/lock.json
BOT_EMAIL="41898282+github-actions[bot]@users.noreply.github.com"

decide() {
  echo "$2"
  printf 'action=%s\npr=%s\nseen=%s\n' "$1" "${pr:-}" "${seen:-}" >>"$GITHUB_OUTPUT"
  exit 0
}

main=false
if git diff --quiet HEAD -- "$LOCK"; then main=true; fi

seen=$(git ls-remote --heads origin "refs/heads/$BRANCH" | cut -f1)
# Not a fork's branch of the same name.
pr=$(gh pr list --head "$BRANCH" --base main --state open --json number,isCrossRepository \
  -q 'map(select(.isCrossRepository | not))[0].number // empty')

if [ "$main" = true ] && [ -z "$pr" ]; then
  decide none "The data matches main; nothing to propose."
fi

same=false
if [ -n "$seen" ]; then
  git fetch --quiet --depth=1 origin "refs/heads/$BRANCH"
  if git diff --quiet FETCH_HEAD -- "$LOCK"; then same=true; fi
fi

if [ -n "$pr" ]; then
  if [ "$same" = true ]; then
    decide none "The open pull request already has this data; nothing to do."
  fi
  # GitHub knows which commits are the PR's own, however far main has moved since; this checkout
  # holds only main's last one. Merges of main into the branch are nobody's work to keep.
  authors=$(gh api --paginate "repos/$GITHUB_REPOSITORY/pulls/$pr/commits" \
    --jq '.[] | select(.parents | length == 1) | .commit.author.email')
  if [ "$(grep -cvxF "$BOT_EMAIL" <<<"$authors" || true)" -gt 0 ]; then
    decide comment "The pull request has commits from a person; it gets a comment instead."
  fi
  if [ "$main" = true ]; then
    decide withdraw "The data matches main again; the open pull request is out of date."
  fi
  decide propose "The open pull request needs the new data."
fi

# A branch left from a merged or closed pull request is rebuilt, but the same data isn't
# proposed again once someone has closed it.
if [ "$same" = true ]; then
  closed=$(gh pr list --head "$BRANCH" --base main --state closed \
    --json headRefOid,mergedAt,isCrossRepository \
    -q '.[] | select(.mergedAt == null and (.isCrossRepository | not)) | .headRefOid')
  if grep -qxF "$seen" <<<"$closed"; then
    decide none "This data's pull request was closed without merging; not proposing it again."
  fi
fi
decide propose "New data to propose."
