#!/usr/bin/env bash
# Draft a social post about what you shipped, from your git history.
#
# Collects the commit subjects since a date, hands them to Claude Code in
# headless mode, and lets it use Antwork's MCP tools to save a draft in the
# voice of one of your connected accounts. It saves a draft only: the
# allowed tools cannot publish or schedule.
#
#   ./post-what-shipped.sh                        # commits from the last 7 days
#   ./post-what-shipped.sh "2 weeks ago" linkedin # since a date, for a network
#   DRY_RUN=1 ./post-what-shipped.sh              # print the prompt, call nothing
#
# Needs Claude Code with Antwork connected (see README.md). Run it from inside
# the repository whose commits you want to post about.
set -euo pipefail

since="${1:-7 days ago}"
network="${2:-linkedin}"

if ! git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  echo "Run this inside a git repository." >&2
  exit 1
fi

repo="$(basename "$(git rev-parse --show-toplevel)")"
commits="$(git log --since="$since" --no-merges --pretty='- %s' | head -n 50)"

if [ -z "$commits" ]; then
  echo "No commits in $repo since $since: nothing to post about."
  exit 0
fi

prompt="Here are the commits in the $repo repository since $since:

$commits

Write one $network post about what shipped, for people who use the product rather
than its developers: lead with the change that matters most to them and skip
refactors, chores and test-only commits. Use Antwork: list_social_accounts to
find the $network account (if there are several, use the first active one),
get_post_context for its voice, then create_post to save the draft.
Answer with the draft's text and its editUrl. Do not publish or schedule it."

if [ "${DRY_RUN:-}" = "1" ]; then
  printf '%s\n' "$prompt"
  exit 0
fi

if ! command -v claude >/dev/null 2>&1; then
  echo "Claude Code (the claude command) is not installed: https://docs.claude.com/en/docs/claude-code" >&2
  exit 1
fi

# Only these tools run without a prompt; publish_post and schedule_post are not among them.
claude -p "$prompt" \
  --allowedTools "mcp__antwork__list_social_accounts,mcp__antwork__get_post_context,mcp__antwork__create_post"
