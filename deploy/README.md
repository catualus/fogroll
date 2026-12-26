# Deploying fogroll.catualus.dev

The site is static files served by nginx on the VPS, behind Cloudflare's proxy, set up like
`fogline.catualus.dev`. GitHub Actions builds and publishes it; nothing on the server builds.

## How it fits together

1. **Data sync** (`.github/workflows/sync.yml`) runs daily. When the game data changes, it opens
   a pull request on the `sync/data` branch that updates `data/lock.json` (versions, counts and
   a hash of the data; no game data), with the sync report as its description.
2. **Merging** it, or any push to `main` that touches the site, runs **Deploy**
   (`.github/workflows/deploy.yml`). Its first job rebuilds the data the lock names and stops if
   the result doesn't match the lock, so only reviewed data ships, then fetches icons (only new or
   changed ones; the rest come from the Actions cache). Every check and the build then run side by
   side, and a last job publishes. Only that job can read the deploy secrets, and it runs none of
   the project's code or packages.
3. **Publishing** uploads the build with rsync into `/var/www/fogroll/staging`, then runs
   `activate <commit>`, which hard-links staging into `releases/<time>-<commit>` and swaps the
   `current` link to it in one rename. nginx serves `current`. For content-named files (scripts,
   data, icons) it also looks in `previous`, so a page opened before a deploy keeps working.
   The newest 5 releases are kept.
4. If the sync fails three runs in a row, it opens an issue.

The deploy key can't open a shell. Its `authorized_keys` line forces every connection through
[`fogroll-deploy`](fogroll-deploy), which allows only an rsync upload into the staging folder
(via `rrsync`, write-only, with symlinks made harmless so an upload can't point nginx at other
files on the server) and `activate` with a 40-character commit id.

**Updating the script** after a change to `deploy/fogroll-deploy`: fetch it from that commit as
below, compare its hash, then `sudo install -m 755 deploy/fogroll-deploy /usr/local/bin/`.

**Updating nginx's rules** after a change to `deploy/nginx/fogroll.catualus.dev.conf`: the same, with
the commands that give nginx the `/relay/` route below. A deploy never changes them.

## One-time setup on the VPS

Run these as your own user with sudo. The commands below expect the three files in `deploy/`
under the current folder. Without a checkout on the server, fetch them from a commit you trust
(use its full id), and read the script before installing it:

```sh
commit=PUT-THE-FULL-COMMIT-ID-HERE   # e.g. from `git rev-parse HEAD` on your PC
mkdir -p ~/fogroll-setup/deploy/nginx && cd ~/fogroll-setup
base="https://raw.githubusercontent.com/catualus/fogroll/$commit/deploy"
for f in fogroll-deploy nginx/fogroll-headers.conf nginx/fogroll.catualus.dev.conf; do
  curl -fsSL -o "deploy/$f" "$base/$f"
done
sha256sum deploy/fogroll-deploy deploy/nginx/*   # compare with `sha256sum` of your own checkout
less deploy/fogroll-deploy
```

**1. The deploy user and folders.** A system user with no password, whose only way in is the key
below:

```sh
sudo adduser --system --group --shell /bin/sh --home /var/lib/fogroll-deploy fogroll-deploy
sudo install -d -o fogroll-deploy -g fogroll-deploy -m 755 \
  /var/www/fogroll /var/www/fogroll/staging /var/www/fogroll/releases
sudo install -m 755 deploy/fogroll-deploy /usr/local/bin/fogroll-deploy
command -v rrsync   # should print /usr/bin/rrsync (part of the rsync package)
```

**2. The deploy key.** Make it on your PC, not on the server, so the private half only goes to
GitHub:

```sh
ssh-keygen -t ed25519 -N "" -C fogroll-deploy -f fogroll-deploy
```

Then on the server, putting the one line from `fogroll-deploy.pub` (it starts with
`ssh-ed25519`) between the quotes on the first line:

```sh
pubkey='PASTE THE LINE FROM fogroll-deploy.pub HERE'
case "$pubkey" in
  "ssh-ed25519 "*)
    sudo install -d -o fogroll-deploy -g fogroll-deploy -m 700 /var/lib/fogroll-deploy/.ssh
    # tee, not `install /dev/stdin`: under sudo on Ubuntu 24.04 install can't read the pipe.
    printf 'restrict,command="/usr/local/bin/fogroll-deploy" %s\n' "$pubkey" |
      sudo tee /var/lib/fogroll-deploy/.ssh/authorized_keys > /dev/null
    sudo chown fogroll-deploy:fogroll-deploy /var/lib/fogroll-deploy/.ssh/authorized_keys
    sudo chmod 600 /var/lib/fogroll-deploy/.ssh/authorized_keys
    sudo cat /var/lib/fogroll-deploy/.ssh/authorized_keys
    ;;
  *) echo "That isn't the line from fogroll-deploy.pub; nothing was changed." ;;
esac
```

The last command shows the line it wrote: `restrict,command="/usr/local/bin/fogroll-deploy"`
followed by your key.

`sshd_config` has no `AllowUsers` list, so nothing else is needed for the user to log in.

**3. The address.** In Cloudflare, DNS → Records for `catualus.dev`: an `A` record `fogroll` →
the VPS's IPv4 address, **Proxied**, like the one for `fogline`. Nothing else routes it: port 443
on the VPS is nginx's SNI router (`/etc/nginx/stream.d/fogline-443.conf`), which hands every name
except Fogline's TURN to the sites on `127.0.0.1:8443`. Then issue its certificate the same way
as Fogline's:

```sh
sudo certbot certonly --webroot -w /var/www/certbot -d fogroll.catualus.dev
```

**4. nginx.** The vhost reuses Fogline's Cloudflare real-IP list at
`/etc/nginx/fogline.d/cloudflare-realip.conf`.

```sh
sudo install -d /etc/nginx/fogroll.d
sudo install -m 644 deploy/nginx/fogroll-headers.conf /etc/nginx/fogroll.d/
sudo install -m 644 deploy/nginx/fogroll.catualus.dev.conf /etc/nginx/sites-available/
sudo ln -s ../sites-available/fogroll.catualus.dev.conf /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
```

Until the first deploy, the site answers 404: `current` doesn't exist yet.

**5. The relay.** Phone control and sync go through a small service,
[`apps/relay/relay.mjs`](../apps/relay/relay.mjs): one file, Node's standard library only. It does
two jobs:

- for phone control, it passes along messages the helper and phone have already encrypted;
- for sync, it keeps one encrypted copy per sync code, in the folder `SYNC_DIR` names.

It can't read either, and it keeps no logs. A sync copy is deleted 180 days after any device last
used it, or after 7 unused days if it was saved only once and space is running short. Without
`SYNC_DIR`, sync is off and the relay keeps no files at all.

The site deploy doesn't touch the relay: set it up once, and again only when `relay.mjs` changes.

It runs as the **Fogroll | Relay** server in the Pelican panel, a container with 256 MB and half a
core. The server uses the Node.js egg with the `nodejs_24` image and "User Uploaded Files" on. Its
allocation is `172.17.0.1:5004`, the Docker bridge address, which only this machine can reach. Its
startup command is:

```sh
echo "Server started successfully: starting the Fogroll relay"; exec env PORT=${SERVER_PORT} HOST=0.0.0.0 NODE_ENV=production SYNC_DIR=/home/container/sync /usr/local/bin/node /home/container/relay.mjs
```

The first line is for the panel. The egg counts a server as running once its console prints
"Server started successfully", and the relay itself doesn't print that. `exec` then hands the
container over to Node, so the panel's Stop reaches the relay directly. Sync copies go in the
server's own `sync` folder. The relay stops making new ones at 120 MB and stops any growing at
160 MB, inside the server's 200 MB disk limit; its other limits are at the top of `relay.mjs`.

The container listens on all of its own interfaces; Docker publishes only that bridge address.
Other containers on the bridge could reach it too. That's harmless: they could only fake the
visitor address the relay uses for its per-address limit.

To put `relay.mjs` on it, use Files → Pull, with the file's raw address at a commit you trust:
`https://raw.githubusercontent.com/catualus/fogroll/<commit>/apps/relay/relay.mjs`. Then start it.
The console should say `Fogroll relay listening on port 5004`.

Give nginx the `/relay/` route by installing the vhost from the same commit. Compare its hash with
your checkout's first:

```sh
commit=PUT-THE-FULL-COMMIT-ID-HERE
mkdir -p ~/fogroll-setup && cd ~/fogroll-setup
curl -fsSL -o fogroll.catualus.dev.conf \
  "https://raw.githubusercontent.com/catualus/fogroll/$commit/deploy/nginx/fogroll.catualus.dev.conf"
sha256sum fogroll.catualus.dev.conf
sudo install -m 644 fogroll.catualus.dev.conf /etc/nginx/sites-available/
sudo nginx -t && sudo systemctl reload nginx
# Straight to nginx: Cloudflare turns away requests from the server's own address.
curl -s --resolve fogroll.catualus.dev:443:127.0.0.1 \
  https://fogroll.catualus.dev/relay/health   # ok
```

**Updating it** after a change to `relay.mjs`: pull the new file over the old one and restart the
server. Connected phones and helpers reconnect by themselves within seconds; sync copies stay.

**Without Pelican**, [`relay/fogroll-relay.service`](relay/fogroll-relay.service) runs the same file
under systemd on `127.0.0.1:8790`. It's locked down: a throwaway user, a read-only system except
its own state folder for sync copies (`/var/lib/fogroll-relay`), and localhost-only networking. It
needs Node 20 or later at `/usr/bin/node`. Install `relay.mjs` into
`/opt/fogroll-relay/` and the unit into `/etc/systemd/system/`, then run
`systemctl enable --now fogroll-relay`. Point the vhost's `proxy_pass` at
`http://127.0.0.1:8790`.

## One-time setup on GitHub

**1. Let the sync open pull requests:** Settings → Actions → General → Workflow permissions →
tick "Allow GitHub Actions to create and approve pull requests".

**2. The deploy secrets.** Settings → Environments → New environment `production` (add yourself
as a required reviewer if you want to approve each deploy). Add three environment secrets:

| Secret               | Value                                                                    |
| -------------------- | ------------------------------------------------------------------------ |
| `DEPLOY_SSH_KEY`     | The whole private key file `fogroll-deploy` from step 2 above            |
| `DEPLOY_TARGET`      | `fogroll-deploy@<the VPS's IP address>`                                  |
| `DEPLOY_KNOWN_HOSTS` | The output of `ssh-keyscan -t ed25519 <the VPS's IP address>` on your PC |

Check the `ssh-keyscan` line before saving it: its key must match
`/etc/ssh/ssh_host_ed25519_key.pub` on the server. Then delete the private key from your PC.

**3. Turn deploys on.** Settings → Secrets and variables → Actions → Variables → New repository
variable `DEPLOY_ENABLED` = `true`. Until then the Deploy workflow skips its job, so pushes
before the server is ready don't fail.

**4. First run.** Actions → Data sync → Run workflow (fills the caches), then Actions → Deploy →
Run workflow. The deploy's last step fetches the site from the server itself (Cloudflare turns
away requests from GitHub's runners) and fails if it isn't serving the new build. With no icon
cache yet, the first deploy spends about 7 minutes downloading icons; later ones take seconds.

## Day to day

- **A sync PR appears:** read its checklist and warnings, fix overrides if needed (run
  `pnpm sync` locally on the branch and push the new `data/lock.json`), merge.
- **A deploy fails with "doesn't match data/lock.json":** upstream changed and nobody has
  reviewed the new data yet. Run Data sync, merge its PR.
- **Roll back** to the release before:

  ```sh
  cd /var/www/fogroll
  sudo -u fogroll-deploy sh -c 'ln -sfn "$(readlink previous)" current.new && mv -Tf current.new current'
  ```

- **Scheduled workflows pause** after 60 days without a commit to the repository. GitHub emails
  a warning first; any push, or re-enabling the workflow, restarts it.
