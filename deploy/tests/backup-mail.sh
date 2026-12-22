#!/usr/bin/env bash
# Tests of notify.sh, backup-mail.sh and the cron lines with e-mail alerts (plan step 5.92). No mail server needed: NOTIFY_SENDMAIL_CMD writes the message into a file instead.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEPLOY="$(dirname "$HERE")"
[ ! -f "$DEPLOY/.env" ] || { echo "deploy/.env exists: this test must not run on a real server" >&2; exit 2; }
WORK="$(mktemp -d)"; trap 'rm -rf "$WORK"' EXIT
pass=0
ok() { pass=$((pass + 1)); echo "ok   $*"; }
die() { echo "FAIL $*" >&2; exit 1; }
export NOTIFY_SENDMAIL_CMD="cat >> $WORK/sent"
export CRON_FILE="$WORK/cron.d/lifedrop-backup" LOGROTATE_FILE="$WORK/logrotate.d/lifedrop-backup"
unset BACKUP_ALERT_EMAIL AGE_RECIPIENT OFFSITE_RCLONE_REMOTE

# No address: nothing is sent and the command runs as it is
echo "hello" | "$DEPLOY/notify.sh" "subject"
[ ! -s "$WORK/sent" ] || die "a message was sent without an address"
out="$("$DEPLOY/backup-mail.sh" echo plain)"; [ "$out" = plain ] || die "the command output is not passed on"
[ ! -s "$WORK/sent" ] || die "a message was sent without an address (backup-mail)"
ok "without BACKUP_ALERT_EMAIL nothing is sent and the command runs as before"

export BACKUP_ALERT_EMAIL="owner@example.com"
# A message has the address, an encoded subject and the text
echo "some text" | "$DEPLOY/notify.sh" "PROBLEM: x"
grep -q "^To: owner@example.com" "$WORK/sent" || die "no To header"
grep -q "^Subject: =?UTF-8?B?" "$WORK/sent" || die "no encoded subject"
subject="$(sed -n 's/^Subject: =?UTF-8?B?\(.*\)?=$/\1/p' "$WORK/sent" | head -1 | base64 -d)"
grep -q "PROBLEM: x" <<<"$subject" || die "the subject is not what was given ($subject)"
grep -q "^some text" "$WORK/sent" || die "no text"
ok "notify.sh writes To, an encoded subject and the text"

# A good command: silent; with --always: an OK message with the output. A failing one: exit code kept, message with the last lines
: > "$WORK/sent"
"$DEPLOY/backup-mail.sh" true; [ ! -s "$WORK/sent" ] || die "a good run sent a message without --always"
"$DEPLOY/backup-mail.sh" --always echo "all is fine" > /dev/null
grep -q "all is fine" "$WORK/sent" && grep -q "OK: echo" <(sed -n 's/^Subject: =?UTF-8?B?\(.*\)?=$/\1/p' "$WORK/sent" | head -1 | base64 -d) || die "--always sent no OK message"
: > "$WORK/sent"
set +e; "$DEPLOY/backup-mail.sh" bash -c 'echo "disk full"; exit 7' > /dev/null; code=$?; set -e
[ "$code" = 7 ] || die "the exit code was not kept ($code)"
grep -q "FAILED with code 7" "$WORK/sent" && grep -q "disk full" "$WORK/sent" || die "a failed run sent no message with the output"
ok "failure: message and exit code kept; --always: OK message too; a plain good run is silent"

# A mail program that fails does not change the result
export NOTIFY_SENDMAIL_CMD="false"
"$DEPLOY/backup-mail.sh" --always true > /dev/null 2>&1 || die "a broken mail program broke the job"
set +e; "$DEPLOY/backup-mail.sh" bash -c 'exit 3' > /dev/null 2>&1; code=$?; set -e
[ "$code" = 3 ] || die "a broken mail program changed the exit code ($code)"
export NOTIFY_SENDMAIL_CMD="cat >> $WORK/sent"
ok "a mail program that fails changes nothing about the job"

# An address that is not one plain address is refused (no header injection)
: > "$WORK/sent"
BACKUP_ALERT_EMAIL=$'a@b.c\nBcc: x@y.z' "$DEPLOY/notify.sh" "s" < /dev/null 2>/dev/null
BACKUP_ALERT_EMAIL="a@b.c, d@e.f" "$DEPLOY/notify.sh" "s" < /dev/null 2>/dev/null
[ ! -s "$WORK/sent" ] || die "an odd address was used"
ok "an address with a line break, a space or a comma is not used"

# The cron file runs the jobs through backup-mail.sh only when the address is set
"$DEPLOY/install-cron.sh" > "$WORK/out" 2>&1 || { cat "$WORK/out" >&2; die "install failed"; }
grep -q "^10 3 \* \* \* root $DEPLOY/backup-mail.sh $DEPLOY/backup.sh >> /var/log/lifedrop-backup.log" "$CRON_FILE" || die "the nightly line does not use backup-mail.sh"
grep -q "^30 8 \* \* 1 root $DEPLOY/backup-mail.sh --always $DEPLOY/backup-status.sh >> " "$CRON_FILE" || die "the weekly line does not use backup-mail.sh --always"
bad="$(grep -vE '^\s*(#|$|[A-Z]+=)' "$CRON_FILE" | awk '$6 != "root" || NF < 7' | wc -l)"; [ "$bad" = 0 ] || die "invalid cron line"
unset BACKUP_ALERT_EMAIL
"$DEPLOY/install-cron.sh" > "$WORK/out" 2>&1
! grep -q "backup-mail.sh" "$CRON_FILE" || die "backup-mail.sh is used without an address"
grep -q "NOTE: no e-mail alerts" "$WORK/out" || die "no note about the missing address"
ok "the cron lines use backup-mail.sh only with an address, and say so otherwise"
echo "All $pass checks passed."
