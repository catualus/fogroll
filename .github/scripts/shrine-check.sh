#!/usr/bin/env bash
# Deploys the site once the week's new Shrine of Secrets is out, so it isn't left without one for
# longer than it takes. Run by .github/workflows/shrine.yml, several times each Tuesday: most runs
# end at the first or second question here. Deploying is deploy.yml's work; this only starts it.
#
# Needs GH_TOKEN and GH_REPO. NOW, in seconds, stands in for the time when trying it out.
set -euo pipefail

WEEK=604800
DAY=86400
MAX_TRIES=3
now=${NOW:-$(date +%s)}

# The shrine changes on Tuesdays at 15:00 UTC; the first one of Unix time was 1970-01-06.
opened=$((now - (now - 486000) % WEEK))
if [ $((now - opened)) -gt $((2 * DAY)) ]; then
  echo "The shrine hasn't changed yet; the next one opens on Tuesday at 15:00 UTC."
  exit 0
fi

# deploy.yml saves this entry once a site with this week's shrine is live.
key="shrine-$(date -u -d "@$((opened + WEEK - 1))" +%F)"
if gh cache list --key "$key" --json key -q '.[].key' | grep -xF "$key" >/dev/null; then
  echo "The site already has this week's shrine."
  exit 0
fi

# How many deploys haven't finished, and how many were started like this since the shrine changed.
deploys=$(gh run list --workflow deploy.yml --limit 30 --json status,event,createdAt -q "
  (map(select(.status != \"completed\")) | length | tostring) + \" \" +
  (map(select(.event == \"workflow_dispatch\" and (.createdAt | fromdate) >= $opened))
    | length | tostring)")
read -r unfinished tries <<<"$deploys"
if [ "$unfinished" -gt 0 ]; then
  echo "A deploy is on its way, which asks for the shrine too; the next check sees how it went."
  exit 0
fi
if [ "$tries" -ge "$MAX_TRIES" ]; then
  echo "::warning::$tries deploys since the shrine changed haven't put it on the site; see their logs."
  exit 0
fi

# Node, as the rest of the sync asks with it too; the runner comes with one.
if ! ends=$(node -e '
  fetch("https://dbd.tricky.lol/api/shrine", {
    headers: { "user-agent": "Fogroll-sync/0.1 (open-source DBD randomizer; weekly shrine)" },
    signal: AbortSignal.timeout(30_000),
  })
    .then((response) => response.json())
    .then(({ end }) => {
      if (!Number.isInteger(end)) throw new Error("no end time");
      console.log(end);
    })
    .catch((error) => {
      console.error(error.message);
      process.exitCode = 1;
    });
'); then
  echo "::warning::Couldn't ask for the shrine; the next check tries again."
  exit 0
fi
if [ "$ends" -le $((now + DAY)) ]; then
  echo "Upstream still has last week's shrine; the next check asks again."
  exit 0
fi

gh workflow run deploy.yml --ref main
echo "This week's shrine is out: started a deploy."
