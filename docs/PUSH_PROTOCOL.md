# NGP Push Protocol — Never Miss a Push

This protocol ensures your NGP project is pushed to GitHub **every day you make progress**, no matter what.

## Quick Setup (One-Time)

**macOS:**
```bash
./scripts/setup-daily-push.sh
```
Installs a LaunchAgent that runs at **6:00 PM** and **11:00 PM** every day.

**Linux (cron):**
```bash
crontab -e
# Add: 0 18,23 * * * /path/to/ngp/scripts/daily-push.sh
```

## What It Does

1. **Stages** all changes (respects `.gitignore`)
2. **Commits** with message: `chore: daily sync YYYY-MM-DD HH:MM`
3. **Pushes** to `origin main`
4. **Retries** once if push fails (e.g., network)
5. **Logs** to `.daily-push.log`

## Manual Push (When You Finish Work)

```bash
./scripts/daily-push.sh
```

Run this whenever you want to push immediately, e.g. at end of day.

## Protocol Checklist

| When | Action |
|------|--------|
| **End of day** | Run `./scripts/daily-push.sh` or rely on 6 PM / 11 PM auto-run |
| **Before leaving** | Quick `./scripts/daily-push.sh` if you made changes |
| **After setup** | Verify: `tail -20 .daily-push.log` |

## Verify It's Running

```bash
# Check if LaunchAgent is loaded
launchctl list | grep ngp.daily-push

# View recent log
tail -30 .daily-push.log
```

## Disable / Re-enable

```bash
# Disable
launchctl unload ~/Library/LaunchAgents/com.ngp.daily-push.plist

# Re-enable
launchctl load ~/Library/LaunchAgents/com.ngp.daily-push.plist
```

## Troubleshooting

| Issue | Fix |
|-------|-----|
| Push fails (network) | Script retries once. Next scheduled run will push. |
| "Permission denied" | `chmod +x scripts/daily-push.sh` |
| Moved repo | Re-run `./scripts/setup-daily-push.sh` |
| Large file rejected | Add to `.gitignore`, then `git rm --cached <file>` |

## Files

- `scripts/daily-push.sh` — Main script
- `scripts/setup-daily-push.sh` — One-time installer
- `~/.daily-push.log` — Log (in repo root)
- `~/Library/LaunchAgents/com.ngp.daily-push.plist` — LaunchAgent config
