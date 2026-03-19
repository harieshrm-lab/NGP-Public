#!/usr/bin/env bash
# One-time setup: installs NGP daily-push as a macOS LaunchAgent.
# Run: ./scripts/setup-daily-push.sh

set -e
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
PLIST_NAME="com.ngp.daily-push"
PLIST_PATH="$HOME/Library/LaunchAgents/${PLIST_NAME}.plist"

# Ensure script is executable
chmod +x "$SCRIPT_DIR/daily-push.sh"

# Create LaunchAgents dir if needed
mkdir -p "$HOME/Library/LaunchAgents"

# Write plist — runs daily at 6 PM and 11 PM (catches end-of-day work)
cat > "$PLIST_PATH" << EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${PLIST_NAME}</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/bash</string>
    <string>${SCRIPT_DIR}/daily-push.sh</string>
  </array>
  <key>StartCalendarInterval</key>
  <array>
    <dict>
      <key>Hour</key>
      <integer>18</integer>
      <key>Minute</key>
      <integer>0</integer>
    </dict>
    <dict>
      <key>Hour</key>
      <integer>23</integer>
      <key>Minute</key>
      <integer>0</integer>
    </dict>
  </array>
  <key>WorkingDirectory</key>
  <string>${REPO_ROOT}</string>
  <key>StandardOutPath</key>
  <string>${REPO_ROOT}/.daily-push.log</string>
  <key>StandardErrorPath</key>
  <string>${REPO_ROOT}/.daily-push.log</string>
</dict>
</plist>
EOF

# Load the agent
launchctl unload "$PLIST_PATH" 2>/dev/null || true
launchctl load "$PLIST_PATH"

echo "✓ NGP daily-push installed."
echo "  Runs at 6:00 PM and 11:00 PM every day."
echo "  Log: $REPO_ROOT/.daily-push.log"
echo ""
echo "To run manually: $SCRIPT_DIR/daily-push.sh"
echo "To disable:      launchctl unload $PLIST_PATH"
echo "To re-enable:    launchctl load $PLIST_PATH"
