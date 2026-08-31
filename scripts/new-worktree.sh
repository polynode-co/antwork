#!/usr/bin/env bash
#
# Create an isolated worktree for one session's work.
#
#   ./scripts/new-worktree.sh fix/my-thing
#   ./scripts/new-worktree.sh fix/my-thing --from origin/main
#
# Why bother: several Claude Code and Cursor sessions share this checkout, and
# the main tree has one HEAD. When any session runs `git checkout`, every other
# session's next commit lands on that branch instead of its own. A worktree has
# its own HEAD, so a checkout elsewhere cannot reach it.
#
# The two steps that are easy to get wrong, and that this handles:
#
#   node_modules must be a real directory, not a symlink. Turbopack refuses a
#   symlink pointing outside the project root — "Symlink [project]/node_modules
#   is invalid, it points out of the filesystem root" — and `next dev` panics on
#   boot. `cp -al` hardlinks instead: one real directory sharing the original's
#   disk blocks. About 45s and effectively no extra disk for a 1.2GB tree. Most
#   of the existing worktrees symlink it, which is why they can type-check but
#   cannot run the app.
#
#   .env is gitignored, so a fresh worktree has no configuration at all. A
#   symlink is fine here; nothing resolves module paths through it.
#
# Re-run after changing dependencies: hardlinks share file contents, not the
# list of files, so a new package will not appear on its own.

set -euo pipefail

branch=${1:-}
base=origin/dev
if [ "${2:-}" = "--from" ] && [ -n "${3:-}" ]; then base=$3; fi

if [ -z "$branch" ]; then
  echo "usage: $0 <branch-name> [--from <base-ref>]" >&2
  echo "example: $0 fix/media-scroll" >&2
  exit 1
fi

root=$(git rev-parse --show-toplevel)
cd "$root"

slug=$(printf '%s' "$branch" | tr '/' '-')
wt=".claude/worktrees/$slug"

if [ -e "$wt" ]; then
  echo "error: $wt already exists. Remove it first:" >&2
  echo "  rm -rf $wt/node_modules && git worktree remove $wt" >&2
  exit 1
fi

echo "fetching $base ..."
git fetch origin --quiet

echo "creating worktree $wt on $branch (from $base) ..."
git worktree add -b "$branch" "$wt" "$base"

if [ -f .env ]; then
  ln -s ../../../.env "$wt/.env"
  echo "linked .env"
fi

# The agent-service has its own gitignored .env, and it is NOT optional the way
# a missing root .env is loud. `GOOGLE_CLOUD_PROJECT` lives in it, and
# `firestore/client.py:_ensure_app` falls back to Application Default
# Credentials when that value is empty — so a worktree without this file points
# the agent at whichever project the developer's gcloud last authenticated for.
# The loud version is "Cloud Firestore API has not been used in project
# <someone else's>"; the quiet version is a gcloud pointed at
# antwork-app-prd-01, reading and writing PRODUCTION from a laptop.
#
# One extra `../` in the target: this one sits a directory deeper than the root
# .env, so the symlink resolves from `$wt/agent-service/`.
if [ -f agent-service/.env ]; then
  ln -s ../../../../agent-service/.env "$wt/agent-service/.env"
  echo "linked agent-service/.env"
else
  echo "no agent-service/.env — the agent will fall back to your gcloud ADC project" >&2
fi

if [ -d node_modules ]; then
  echo "hardlinking node_modules (this takes ~45s and almost no disk) ..."
  cp -al node_modules "$wt/node_modules"
  echo "linked node_modules"
else
  echo "no node_modules to link — run 'npm install' inside the worktree" >&2
fi

# Every worktree needs its own port, or the second dev server dies with
# EADDRINUSE. Offset by however many worktrees already exist.
port=$(( 3000 + $(git worktree list | wc -l | tr -d ' ') ))

cat <<EOF

  ready: $wt

    cd $wt
    npx next dev -p $port

  when you are done:

    rm -rf $wt/node_modules   # do this first, 'worktree remove' is slow over 1.2GB
    git worktree remove $wt

EOF
