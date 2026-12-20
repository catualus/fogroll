# Deploying fogroll.catualus.dev

The site is static files served by nginx on the VPS, behind the Cloudflare tunnel, set up like
`fogline.catualus.dev`. GitHub Actions builds and publishes it; nothing on the server builds.

## How it fits together

1. **Data sync** (`.github/workflows/sync.yml`) runs daily. When the game data changes, it opens
   a pull request on the `sync/data` branch that updates `data/lock.json` (versions, counts and
   a hash of the data; no game data), with the sync report as its description.
2. **Merging** it, or any push to `main`, runs **Deploy** (`.github/workflows/deploy.yml`). It
   rebuilds the data the lock names and stops if the result doesn't match the lock, so only
   reviewed data ships. Then it fetches icons, runs every check, builds, and publishes.
3. **Publishing** uploads the build with rsync into `/var/www/fogroll/staging`, then runs
   `activate <commit>`, which hard-links staging into `releases/<time>-<commit>` and swaps the
   `current` link to it in one rename. nginx serves `current`. For content-named files (scripts,
   data, icons) it also looks in `previous`, so a page opened before a deploy keeps working.
   The newest 5 releases are kept.
4. If the sync fails three runs in a row, it opens an issue.

The deploy key can't open a shell. Its `authorized_keys` line forces every connection through
[`fogroll-deploy`](fogroll-deploy), which allows only an rsync upload into the staging folder
(via `rrsync`, write-only) and `activate` with a 40-character commit id.

## One-time setup on the VPS

Run these as your own user with sudo, from a checkout of this repository (or copy the three
files in `deploy/` over first).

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

Then on the server, with the contents of `fogroll-deploy.pub` in place of `<public key>`:

```sh
sudo install -d -o fogroll-deploy -g fogroll-deploy -m 700 /var/lib/fogroll-deploy/.ssh
echo 'restrict,command="/usr/local/bin/fogroll-deploy" <public key>' |
  sudo install -o fogroll-deploy -g fogroll-deploy -m 600 /dev/stdin \
  /var/lib/fogroll-deploy/.ssh/authorized_keys
```

`sshd_config` has no `AllowUsers` list, so nothing else is needed for the user to log in.

**3. The address.** Add `fogroll.catualus.dev` to the Cloudflare tunnel the same way as
`fogline.catualus.dev` (to `https://127.0.0.1:8443`), then issue its certificate the same way:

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
Run workflow. The deploy's last step fetches the live site and fails if it isn't serving the new
build.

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
