#!/bin/sh
# Pulls what the build needs into vendor/ (git, no GitHub API, no token for public repos).
#
#   sh scripts/fetch-sources.sh            kose_seer_ce only (the site then loads other game
#                                          files from Reseer on demand, through the worker)
#   sh scripts/fetch-sources.sh --reseer   also Reseer's gameres/root, to put every game file
#                                          on the site (several GB: over GitHub Pages' 1 GB guideline)
#
# Both repositories are pinned to the commits this site was built and tested against;
# override with the variables below. Only the folders the build uses are checked out
# (sparse, blobless), so the downloads stay as small as git allows.
set -eu

KOSE_REPO=${KOSE_REPO:-https://github.com/wangyenshu/kose_seer_ce.git}
KOSE_COMMIT=${KOSE_COMMIT:-4ccf74757a11cd88e3e20d2fed98db073d42e3b4}
# kose's asset-cache.cjs verifies its downloads against this Reseer commit.
RESEER_REPO=${RESEER_REPO:-https://github.com/wangyenshu/Reseer.git}
RESEER_COMMIT=${RESEER_COMMIT:-fe0ebe0a94e21f819648d70eaed7505882d031e7}
RESEER_PATHS=${RESEER_PATHS:-gameres/root}

ROOT=$(cd "$(dirname "$0")/.." && pwd)
VENDOR="$ROOT/vendor"
mkdir -p "$VENDOR"

# fetch <dir> <repo> <commit> <paths...>: a sparse, blobless checkout of one commit.
fetch() {
  dir=$1 repo=$2 commit=$3
  shift 3
  if [ -L "$dir" ]; then
    echo "$dir is a link to your own checkout: left as it is"
    return
  fi
  if [ -d "$dir/.git" ] && [ "$(git -C "$dir" rev-parse HEAD 2>/dev/null)" = "$commit" ]; then
    git -C "$dir" sparse-checkout set --no-cone "$@"
    echo "$dir already at $commit"
    return
  fi
  rm -rf "$dir"
  git init -q "$dir"
  git -C "$dir" remote add origin "$repo"
  git -C "$dir" config core.sparseCheckout true
  git -C "$dir" sparse-checkout set --no-cone "$@"
  # GitHub serves a commit by its id; --filter fetches file contents only for the checked-out paths.
  git -C "$dir" fetch -q --depth 1 --filter=blob:none origin "$commit"
  # No Git LFS: the files the build uses are plain blobs (kose's .gitattributes marks *.png
  # for LFS, but its client images were committed without it, which makes git-lfs complain).
  git -C "$dir" -c advice.detachedHead=false -c filter.lfs.process= -c filter.lfs.smudge=cat \
    -c filter.lfs.required=false checkout -q FETCH_HEAD
  echo "$dir: $(git -C "$dir" rev-parse --short HEAD)"
}

echo "kose_seer_ce → vendor/kose"
# app/package.json marks kose's compiled server as CommonJS for the bundler, and
# with package-lock.json lets the server be installed for 联机模式 (docs/MULTIPLAYER.md).
fetch "$VENDOR/kose" "$KOSE_REPO" "$KOSE_COMMIT" \
  /deploy/baseline/app/dist/ /deploy/baseline/app/config/ /deploy/baseline/client/ \
  /deploy/baseline/app/package.json /deploy/baseline/app/package-lock.json /LICENSE

if [ "${1:-}" = "--reseer" ]; then
  echo "Reseer ($RESEER_PATHS) → vendor/reseer"
  # shellcheck disable=SC2086
  fetch "$VENDOR/reseer" "$RESEER_REPO" "$RESEER_COMMIT" $(for p in $RESEER_PATHS; do printf '/%s/ ' "$p"; done)
fi

du -sh "$VENDOR"/* 2>/dev/null || true
