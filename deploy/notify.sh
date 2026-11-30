#!/usr/bin/env bash
# Sends one e-mail (plan step 5.92): notify.sh "<subject>"   with the text on standard input. The address is BACKUP_ALERT_EMAIL in deploy/.env (nothing is sent when it is empty).
# It uses msmtp (docs/BACKUP-OFFSITE.md, "ایمیل هشدار"), or sendmail / mail when the server has them. NOTIFY_SENDMAIL_CMD can name another command that reads the whole message (headers
# and text) from standard input: the checks use it. Best effort: a message that cannot be sent is written to standard error and to the system log, and the exit code is still 0, so a mail
# problem never turns a good backup into a failed one.
. "$(dirname "$0")/lib.sh"
subject="${1:?usage: notify.sh \"subject\" < text}"
to="${BACKUP_ALERT_EMAIL:-}"
body="$(cat)"
[ -n "$to" ] || exit 0
case "$to" in *[[:space:]]*|*"<"*|*">"*|*","*) echo "notify: BACKUP_ALERT_EMAIL must be one plain address" >&2; exit 0 ;; esac
host="$(hostname 2>/dev/null || echo server)"
message="$(printf 'To: %s\nSubject: =?UTF-8?B?%s?=\nContent-Type: text/plain; charset=UTF-8\n\n%s\n' "$to" "$(printf '%s' "LifeDrop [$host] $subject" | base64 -w0)" "$body")"

send() {
  if [ -n "${NOTIFY_SENDMAIL_CMD:-}" ]; then bash -c "$NOTIFY_SENDMAIL_CMD"
  elif command -v msmtp >/dev/null 2>&1; then msmtp -t
  elif command -v sendmail >/dev/null 2>&1; then sendmail -t
  else return 1; fi
}

if printf '%s\n' "$message" | send; then exit 0; fi
echo "notify: could not send the e-mail \"$subject\" to $to (no mail program set up? see docs/BACKUP-OFFSITE.md)" >&2
logger -t lifedrop-backup "could not send the alert e-mail: $subject" 2>/dev/null || true
exit 0
