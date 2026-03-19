#!/usr/bin/env bash
# NGP Daily Push — Commits and pushes all changes to GitHub.
# Run manually or via LaunchAgent/cron. Safe to run multiple times per day.

set -e
cd "$(dirname "$0")/.."
REPO_ROOT="$(pwd)"
LOG_FILE="${REPO_ROOT}/.daily-push.log"

log() {
  echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*" | tee -a "$LOG_FILE"
}

log "=== NGP daily-push started ==="

# Ensure we're in the NGP repo
if [[ ! -f "$REPO_ROOT/.git/config" ]]; then
  log "ERROR: Not a git repo. Aborting."
  exit 1
fi

# Fetch to detect remote changes (don't fail if offline)
git fetch origin 2>/dev/null || true

# Check for uncommitted changes
if git diff --quiet && git diff --staged --quiet; then
  # Nothing to commit — try push anyway (in case previous push failed)
  if git status -sb | grep -q '\[ahead'; then
    log "No local changes; pushing existing commits..."
    git push origin main 2>&1 | tee -a "$LOG_FILE" || { log "Push failed (network?). Will retry next run."; exit 1; }
  else
    log "Nothing to commit or push. Repo is clean."
  fi
  log "=== daily-push finished (clean) ==="
  exit 0
fi

# Stage all (respects .gitignore)
git add -A
# Re-check after add (in case .gitignore excluded everything)
if git diff --staged --quiet; then
  log "No trackable changes after add. Skipping commit."
  log "=== daily-push finished ==="
  exit 0
fi

# Commit with timestamp
MSG="chore: daily sync $(date '+%Y-%m-%d %H:%M')"
git commit -m "$MSG" 2>&1 | tee -a "$LOG_FILE"

# Push (retry once on failure)
if ! git push origin main 2>&1 | tee -a "$LOG_FILE"; then
  log "Push failed. Retrying in 5s..."
  sleep 5
  git push origin main 2>&1 | tee -a "$LOG_FILE" || { log "Push failed after retry."; exit 1; }
fi

log "=== daily-push finished (pushed) ==="
