# Deploying

`dist/` is a plain static site. Any static host works if it serves the page
over `https` (or from `localhost`), because the page needs a service worker.

## GitHub Pages

The workflow `.github/workflows/gh-pages.yml` builds the self-contained site
and pushes it to the branch `gh-pages`. It runs only when started by hand.

1. Push this repository to GitHub. `vendor/` and `dist/` are ignored.
2. Run the workflow from the Actions tab: "Build and publish to gh-pages" >
   Run workflow. The first run creates the branch `gh-pages` if it does not
   exist.
3. In the repository settings, set Pages > Build and deployment > Source to
   "Deploy from a branch", branch `gh-pages`, folder `/ (root)`. This is needed
   once.

The site is then at `https://<user>.github.io/<repo>/`. GitHub publishes the
branch after each push with its own "pages build and deployment" workflow.

The workflow runs:

```sh
npm ci
sh scripts/fetch-sources.sh --reseer
node scripts/build.mjs --no-remote
```

and then replaces the contents of `gh-pages` with `dist/`:

- The branch is force-pushed and holds only the latest build, so it does not
  grow with each run.
- GitHub accepts at most 2 GiB in one push, so the files are committed in
  parts of at most 400 MB. The parts go to a temporary branch,
  `gh-pages-upload`, and the last one to `gh-pages`, which therefore never
  holds a partial site. The temporary branch is deleted at the end.
- A refused push is tried again, up to four times, with waits of 30, 60 and
  120 seconds.

Input:

| Input | Default | Effect |
| --- | --- | --- |
| `reseer_repo` | `https://github.com/wangyenshu/Reseer.git` | Repository Reseer is fetched from. It must contain `RESEER_COMMIT`; `hex3f/Reseer` does not. |

The workflow needs write access to the repository's contents, which it asks
for itself (`permissions: contents: write`). If the repository restricts the
default token (Settings > Actions > General > Workflow permissions), allow
read and write.

### Size

The site is several GB: Reseer's `gameres/root` alone has 35,464 files.
GitHub documents a limit of 1 GB for a published Pages site and recommends
keeping repositories small; a branch of this size may be refused, or GitHub
may ask you to reduce it. aola-revival publishes a site of about 5 GB the
same way. If GitHub refuses it, build without Reseer (`node scripts/build.mjs`
after `sh scripts/fetch-sources.sh`): the site is then about 160 MB and the
service worker fetches the other game files from Reseer on GitHub when the
game asks for them (see below).

### Private repositories

GitHub Pages can publish from a private repository only on a paid plan
(Pro, Team or Enterprise). The published site is public in either case,
unless the organisation uses Enterprise Cloud with private Pages.
`robots.txt` and a `noindex` meta tag ask search engines not to index it.

### Builds without Reseer

A build without `--reseer` and `--no-remote` carries only kose's client
files. Game files that are not on the site are fetched from
`raw.githubusercontent.com/wangyenshu/Reseer/<commit>/gameres/root/` and cached
in the browser. The commit is fixed, so the files cannot change, but such a
site stops loading new areas if that repository becomes private or is
deleted. The workflow does not build this way; it is for other hosts or a
manual deploy.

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
