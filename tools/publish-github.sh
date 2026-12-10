#!/bin/sh
# Publishes the files of the current commit to GitHub as one commit by el1sc.
# Day-to-day commits (including automatic sync commits) stay in the private history;
# GitHub only gets these. Run from Git Bash: sh tools/publish-github.sh "What changed"
set -e
cd "$(dirname "$0")/.."
msg="$1"
[ -n "$msg" ] || { echo 'usage: sh tools/publish-github.sh "What changed"' >&2; exit 1; }
[ -z "$(git status --porcelain)" ] || echo "Note: uncommitted changes are not included." >&2

git fetch -q github
tree=$(git rev-parse 'HEAD^{tree}')
parent=$(git rev-parse -q --verify refs/remotes/github/main || true)
if [ -n "$parent" ] && [ "$(git rev-parse "$parent^{tree}")" = "$tree" ]; then
  echo "GitHub already has these files."
  exit 0
fi

export GIT_AUTHOR_NAME=el1sc GIT_COMMITTER_NAME=el1sc
export GIT_AUTHOR_EMAIL=289089521+el1sc@users.noreply.github.com
export GIT_COMMITTER_EMAIL=289089521+el1sc@users.noreply.github.com
commit=$(git commit-tree "$tree" ${parent:+-p "$parent"} -m "$msg")
git push github "$commit:refs/heads/main"
