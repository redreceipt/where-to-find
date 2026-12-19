#!/bin/sh
# Deploy origin/main once its GitHub checks pass (wheretofind-deploy.timer).
set -eu
cd "$(dirname "$0")/.."
git fetch -q origin main
new=$(git rev-parse origin/main)
git merge-base --is-ancestor "$new" HEAD && exit 0
curl -fsS "https://api.github.com/repos/redreceipt/where-to-find/commits/$new/check-runs" | node -e '
const runs = JSON.parse(require("fs").readFileSync(0, "utf8")).check_runs;
process.exit(runs.length && runs.every(r => r.conclusion === "success") ? 0 : 1);' || { echo "waiting on checks for $new"; exit 0; }
git merge -q --ff-only "$new"
sudo cp deploy/*.service deploy/*.timer /etc/systemd/system/ && sudo systemctl daemon-reload
sudo systemctl restart wheretofind
echo "deployed $new"
