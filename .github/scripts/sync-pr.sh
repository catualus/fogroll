#!/usr/bin/env bash
# Opens, updates or closes the daily sync's pull request, as sync-plan.sh decided. This job may write to
# the repository, so it runs git and gh only, no packages, and takes what the sync made as plain
# files. Run by .github/workflows/sync.yml from the repository root.
#
#   $1             a folder with lock.json and, to propose it, title.txt and body.md
#   ACTION PR SEEN what sync-plan.sh wrote
#   GH_TOKEN GITHUB_REPOSITORY
set -euo pipefail

BRANCH=sync/data
LOCK=data/lock.json
BOT_EMAIL="41898282+github-actions[bot]@users.noreply.github.com"
IN=$1

if [ "$ACTION" = comment ]; then
  hash=$(jq -r '.snapshotHash' "$IN/lock.json")
  version=$(jq -r '.gameVersion' "$IN/lock.json")
  if [[ ! $hash =~ ^[0-9a-f]{64}$ || ! $version =~ ^[0-9.]+$ ]]; then
    echo "::error::The lock's hash or version isn't in the expected form."
    exit 1
  fi
  if gh pr view "$PR" --json comments -q '.comments[].body' | grep -F "${hash:0:12}" >/dev/null; then
    echo "Already told the open pull request about this data."
    exit 0
  fi
  gh pr comment "$PR" --body "The game data changed again upstream (now game $version, \`${hash:0:12}\`). This branch has commits from a person, so the sync won't overwrite it: run \`pnpm sync\` on this branch and push the new \`$LOCK\`."
  exit 0
fi

if [ "$ACTION" = withdraw ]; then
  # GitHub closes a pull request whose branch goes. The branch must: a closed one that's still there
  # means a person turned that data down, and it wouldn't be proposed again (sync-plan.sh).
  gh auth setup-git
  git push --quiet --force-with-lease="$BRANCH:$SEEN" origin ":$BRANCH"
  gh pr comment "$PR" --body "Closed by the daily data sync: upstream has gone back to the data the site already has, so there's nothing to merge. If it changes again, a new pull request follows."
  exit 0
fi

title=$(head -n 1 "$IN/title.txt" | cut -c 1-200)
git config user.name "github-actions[bot]"
git config user.email "$BOT_EMAIL"
git switch --quiet -C "$BRANCH"
cp "$IN/lock.json" "$LOCK"
git add "$LOCK"
git commit --quiet -m "$title"
# Checkout kept no credentials; git asks gh, which reads GH_TOKEN from this step only.
gh auth setup-git
# Only over the commit sync-plan.sh saw: one pushed since then isn't lost.
git push --quiet --force-with-lease="$BRANCH:$SEEN" origin "$BRANCH"

if [ -n "$PR" ]; then
  gh api --method PATCH "repos/$GITHUB_REPOSITORY/pulls/$PR" \
    -f title="$title" -F body=@"$IN/body.md" --silent
else
  gh pr create --base main --head "$BRANCH" --title "$title" --body-file "$IN/body.md"
fi
