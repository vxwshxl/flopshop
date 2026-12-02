#!/usr/bin/env bash
# Deploy what is on GitHub `main` to okhrang.core (flopshop.okhrang.com). Usage: deploy/deploy.sh
#
# Order is always: commit → push → deploy. The server builds the pushed commit, never local
# files. Production env lives in /srv/flopshop/.env on the server and is never copied from here.
set -euo pipefail

HOST="${FLOPSHOP_HOST:-root@187.126.117.188}"
DIR="/srv/flopshop"
BRANCH="main"
cd "$(dirname "$0")/.."

if [[ -n "$(git status --porcelain)" ]]; then
  echo "✗ Uncommitted changes — commit and push first." >&2; exit 1
fi
git fetch -q origin "$BRANCH"
if [[ "$(git rev-parse HEAD)" != "$(git rev-parse "origin/$BRANCH")" ]]; then
  echo "✗ HEAD is not what's on origin/$BRANCH — push first." >&2; exit 1
fi
echo "• Deploying $(git rev-parse --short HEAD)"

# Builds in a second checkout and swaps in the finished .next, so the live site never serves a
# half-written build. The previous build stays as .next-prev for a quick rollback:
#   mv .next .next-bad && mv .next-prev .next && pm2 reload flopshop
ssh "$HOST" bash -se <<REMOTE
set -euo pipefail
cd $DIR
BUILD=/srv/flopshop-build
git fetch -q origin $BRANCH
[[ -d \$BUILD ]] || git worktree add -q --detach \$BUILD origin/$BRANCH
cd \$BUILD
git reset -q --hard origin/$BRANCH
ln -sfn $DIR/.env .env
pnpm install --frozen-lockfile --reporter=silent
rm -rf .next
NODE_OPTIONS="--max-old-space-size=3072" pnpm build > /tmp/flopshop-build.log 2>&1 || { tail -40 /tmp/flopshop-build.log; exit 1; }
cd $DIR
git reset -q --hard origin/$BRANCH
pnpm install --frozen-lockfile --reporter=silent
rm -rf .next-prev
[[ -d .next ]] && mv .next .next-prev
mv \$BUILD/.next .next
pm2 startOrReload ecosystem.config.cjs --update-env >/dev/null
pm2 save >/dev/null
sleep 3
curl -fsS -o /dev/null -w "• Health: %{http_code}\n" http://127.0.0.1:3050/
# Warm the server so the first real visitor doesn't pay the cold start.
for p in / /login /cart /admin /delivery; do curl -s -o /dev/null http://127.0.0.1:3050\$p; done
echo "• Live: \$(git rev-parse --short HEAD)"
REMOTE
