# Deploying

`dist/` is a plain static site. Any static host works if it serves the page
over `https` (or from `localhost`), because the page needs a service worker.

## GitHub Pages

1. Push this repository to GitHub. `vendor/` and `dist/` are ignored.
2. In the repository settings, set Pages > Build and deployment > Source to
   GitHub Actions.
3. Run the workflow "Build and publish" from the Actions tab, or push to
   `main`.

The workflow installs dependencies, runs `scripts/fetch-sources.sh`, builds
and deploys `dist/`. The site is then at `https://<user>.github.io/<repo>/`.

Workflow inputs (when run by hand):

| Input | Effect |
| --- | --- |
| `self_contained` | Fetch Reseer's `gameres/root` and build with `--no-remote`. |
| `reseer_repo` | Repository Reseer is fetched from. Default `wangyenshu/Reseer`. |

### Size

The default build is about 160 MB. GitHub Pages limits a published site to
1 GB, so `self_contained` builds (several GB) are not suitable for it.

### Private repositories

GitHub Pages can publish from a private repository only on a paid plan
(Pro, Team or Enterprise). The published site is public in either case,
unless the organisation uses Enterprise Cloud with private Pages.
`robots.txt` and a `noindex` meta tag ask search engines not to index it.

### What the default site still loads from GitHub

Game files that are not on the site are fetched from
`raw.githubusercontent.com/hex3f/Reseer/<commit>/gameres/root/` and cached in
the browser. The commit is fixed, so the files cannot change, but the site
stops loading new areas if that repository becomes private or is deleted.
To avoid this, use a self-contained build, or point `--remote` at a copy of
`gameres/root` that you control.

## Other hosts

For a self-contained build, check the host's limits on total size and on the
number of files (the site has over 37,000). A server of your own (nginx,
Caddy) has no such limits. No server-side configuration is needed beyond
serving files; the service worker handles the game's absolute paths.

When the site is served from the root of a domain, the service worker is
still used for remote game files, but path rewriting has no effect.

## Updating

A new build changes the service worker's URL (`sw.js?v=<build id>`), so
browsers pick up the new version on the next visit. Game files fetched from
Reseer stay cached under the Reseer commit; changing `RESEER_COMMIT` starts a
new cache.
