#!/bin/bash
# Setup or remove the daily Costco scraper schedule
#
# Usage:
#   ./setup-schedule.sh install    - Install daily 6 AM schedule
#   ./setup-schedule.sh uninstall  - Remove the schedule
#   ./setup-schedule.sh status     - Check if it's running

PLIST_NAME="com.pressed.costcoscraper"
PLIST_SOURCE="$(cd "$(dirname "$0")" && pwd)/com.pressed.costcoscraper.plist"
PLIST_DEST="$HOME/Library/LaunchAgents/$PLIST_NAME.plist"

case "$1" in
  install)
    # Make sure LaunchAgents directory exists
    mkdir -p "$HOME/Library/LaunchAgents"

    # Make sure results directory exists for logs
    mkdir -p "$(cd "$(dirname "$0")" && pwd)/results"

    # Copy plist to LaunchAgents
    cp "$PLIST_SOURCE" "$PLIST_DEST"

    # Load it
    launchctl load "$PLIST_DEST"

    echo "Installed! The scraper will run daily at 6:00 AM."
    echo "To run it right now for testing, use:"
    echo "  launchctl start $PLIST_NAME"
    echo ""
    echo "To check logs:"
    echo "  tail -f $(cd "$(dirname "$0")" && pwd)/results/scraper.log"
    ;;

  uninstall)
    if [ -f "$PLIST_DEST" ]; then
      launchctl unload "$PLIST_DEST" 2>/dev/null
      rm "$PLIST_DEST"
      echo "Uninstalled. The daily schedule has been removed."
    else
      echo "Not installed. Nothing to remove."
    fi
    ;;

  status)
    if launchctl list | grep -q "$PLIST_NAME"; then
      echo "ACTIVE - The scraper is scheduled."
      launchctl list "$PLIST_NAME"
    else
      echo "NOT ACTIVE - The scraper is not scheduled."
      echo "Run './setup-schedule.sh install' to set it up."
    fi
    ;;

  *)
    echo "Usage: ./setup-schedule.sh [install|uninstall|status]"
    echo ""
    echo "  install    - Schedule daily scraper at 6:00 AM"
    echo "  uninstall  - Remove the daily schedule"
    echo "  status     - Check if the schedule is active"
    ;;
esac
