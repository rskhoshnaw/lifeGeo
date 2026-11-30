#!/usr/bin/env bash
# Runs a command and tells BACKUP_ALERT_EMAIL how it went (plan step 5.92):
#   backup-mail.sh <command> [arguments]            e-mail only when the command fails (the last lines of its output are in the message)
#   backup-mail.sh --always <command> [arguments]   e-mail either way: "OK" or "PROBLEM" with the full output (the weekly check)
# The output of the command goes on to the log as before and its exit code is kept, so cron and the logs behave as without this script. Without BACKUP_ALERT_EMAIL it only runs the command.
. "$(dirname "$0")/lib.sh"
always=0
if [ "${1:-}" = "--always" ]; then always=1; shift; fi
[ "$#" -gt 0 ] || { echo "usage: backup-mail.sh [--always] <command> [arguments]" >&2; exit 2; }
name="$(basename "$1")"
out="$(mktemp)"; trap 'rm -f "$out"' EXIT
set +e
"$@" > "$out" 2>&1
code=$?
set -e
cat "$out"
if [ -n "${BACKUP_ALERT_EMAIL:-}" ]; then
  if [ "$code" != 0 ]; then
    { echo "$name FAILED with code $code at $(date -u +%FT%TZ)."; echo; tail -n 40 "$out"; } | "$DEPLOY_DIR/notify.sh" "PROBLEM: $name failed"
  elif [ "$always" = 1 ]; then
    { echo "$name finished well at $(date -u +%FT%TZ)."; echo; cat "$out"; } | "$DEPLOY_DIR/notify.sh" "OK: $name"
  fi
fi
exit "$code"
