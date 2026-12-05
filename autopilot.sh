#!/usr/bin/env bash
# Runs Claude Code in a loop until docs/PROGRESS.md says "STATUS: DONE" or the code freeze
# (Dec 6, 2026, 5:00 pm IST). Each iteration is a fresh session that resumes from docs/PROGRESS.md,
# so a crash, context limit or usage-limit pause never loses progress.
#
# Usage (inside tmux so closing the terminal doesn't kill it):
#   tmux new -s nyaya
#   ./autopilot.sh
#   (detach: Ctrl-b then d · reattach: tmux attach -t nyaya)
set -u
cd "$(dirname "$0")"

FREEZE="2026-12-06 17:00 +0530"
END_EPOCH=$(date -d "$FREEZE" +%s 2>/dev/null || date -j -f "%Y-%m-%d %H:%M %z" "$FREEZE" +%s)
mkdir -p logs/autopilot
i=0

while [ "$(date +%s)" -lt "$END_EPOCH" ]; do
  if head -n 1 docs/PROGRESS.md 2>/dev/null | grep -q "STATUS: DONE"; then
    echo "[autopilot] PROGRESS.md says DONE. Stopping."
    break
  fi

  i=$((i + 1))
  start=$(date +%s)
  echo "[autopilot] iteration $i started $(date)"

  claude -p --dangerously-skip-permissions \
    --append-system-prompt-file AUTOPILOT.md \
    "Autopilot iteration $i. Follow AUTOPILOT.md §0: pull, read docs/PROGRESS.md, CLAUDE.md and docs/AGENTIC-MARKETS-PLAN.md, then keep working through the plan in priority order. Use parallel subagents for separate areas, a fresh reviewer subagent on every feature, commit and push to origin main after every feature, and run a full Playwright E2E pass as a real user after every 5-6 features. No mock data anywhere. Testnet only. Update docs/PROGRESS.md and docs/STATUS.md after every task. Don't stop to ask questions: decide, log the decision, continue." \
    > "logs/autopilot/run-$i.log" 2>&1

  took=$(( $(date +%s) - start ))
  echo "[autopilot] iteration $i ended after ${took}s (log: logs/autopilot/run-$i.log)"

  # A run that ends within a minute usually means a usage limit or startup error: back off.
  if [ "$took" -lt 60 ]; then
    echo "[autopilot] short run, backing off 10 minutes"
    sleep 600
  else
    sleep 10
  fi
done

echo "[autopilot] finished at $(date). Code freeze reached or DONE."
