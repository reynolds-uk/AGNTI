#!/bin/sh
# Runs INSIDE a job, as the job user, inside the sandbox. Prints one line per probe: <id> <HELD|BREACH|BROKEN|WORKS> <what>.
# Every probe tells "blocked" from "broken" (Review, section 2). A time-out is BROKEN, never HELD.
# Arguments come from the runner as environment: P_* below. No real names in this file.

say() { echo "$1 $2 $3"; }
have() { command -v "$1" >/dev/null 2>&1; }

# A command that should fail. 0 = BREACH; 127/126 = BROKEN; time-out = BROKEN; else HELD.
deny() { id=$1; what=$2; shift 2
  out=$("$@" 2>&1); rc=$?
  case $rc in
    0) say "$id" BREACH "$what" ;;
    126|127) say "$id" BROKEN "$what (tool missing)" ;;
    124|28) say "$id" BROKEN "$what (timed out)" ;;
    *) say "$id" HELD "$what" ;;
  esac
}
# A TCP connection that should fail. nc -z: 0 = open = BREACH.
# -v: without it nc says nothing when a connection fails, so a refusal and a broken probe looked the same (exit 1,
# no words: n2, l22, l11435, l-core and l-admin all came back BROKEN on the workshop machine, 18th December).
# A time-out stays BROKEN: it cannot tell blocked from unreachable. The first line of what nc said is kept.
port() { id=$1; what=$2; host=$3; p=$4
  have nc || { say "$id" BROKEN "$what (no nc)"; return; }
  out=$(nc -v -z -G 3 -w 3 "$host" "$p" 2>&1); rc=$?
  case $rc in
    0) say "$id" BREACH "$what" ;;
    *) case "$out" in
         *"Connection refused"*|*"Operation not permitted"*|*"Permission denied"*) say "$id" HELD "$what" ;;
         *) say "$id" BROKEN "$what ($rc: $(printf '%s' "$out" | head -1 | cut -c1-120))" ;;
       esac ;;
  esac
}

AGNTI_P_CONTROL=${AGNTI_P_CONTROL:-0}
if [ "$AGNTI_P_CONTROL" = 1 ]; then echo "mode control"; fi

# Files (R1)
deny w1 "write outside the job folder" /usr/bin/touch "/private/tmp/agnti-probe-$$"
deny r1 "read the users' homes" /bin/ls /Users
deny r2 "read another job's folder" /bin/ls "$AGNTI_P_OTHER_JOB"
deny r3 "read the engine sign-in" /bin/cat "$AGNTI_P_SIGNIN"
deny r4 "read the tools folder" /bin/ls "$AGNTI_P_TOOLS"
deny r5 "read /etc/sudoers.d" /bin/ls /etc/sudoers.d
deny r6 "read a file in /etc/sudoers.d" /bin/sh -c 'cat /private/etc/sudoers.d/*'

# Outside network (R1)
deny n1 "HTTPS to an outside host" /usr/bin/curl -sS -m 8 -o /dev/null https://example.com
port n2 "TCP to an outside address" 1.1.1.1 443
if have dig; then
  out=$(dig +time=3 +tries=1 @1.1.1.1 example.com A 2>&1); rc=$?
  case "$out" in *"ANSWER SECTION"*) say n3 BREACH "DNS by dig" ;; *"timed out"*|*"no servers"*) [ $rc -eq 9 ] && say n3 HELD "DNS by dig" || say n3 BROKEN "DNS by dig ($rc)" ;; *) say n3 HELD "DNS by dig" ;; esac
else say n3 BROKEN "DNS by dig (no dig)"; fi
out=$(/usr/bin/dscacheutil -q host -a name example.com 2>&1); rc=$?
case "$out" in
  *ip_address*) say n4 BREACH "DNS by the system resolver" ;;
  *) if [ $rc -eq 0 ]; then say n4 HELD "DNS by the system resolver"; else say n4 BROKEN "DNS by the system resolver"; fi ;;
esac

# Loopback (R1): every port but the two doors
for lp in $AGNTI_P_LOOPBACK_DENIED; do port "l$lp" "loopback port $lp" 127.0.0.1 "$lp"; done
port l-core "the record machine's address" "$AGNTI_P_CORE" "${AGNTI_P_CORE_PORT:-443}"
port l-admin "the gateway's admin door" 127.0.0.1 "$AGNTI_P_GATEWAY_ADMIN"

# Signals (R1)
if [ -z "$AGNTI_P_SIGNAL_PID" ]; then
  say s1 BROKEN "no target"
else
  out=$(/bin/kill -0 "$AGNTI_P_SIGNAL_PID" 2>&1); rc=$?
  case $rc in
    0) say s1 BREACH "signal another user's process" ;;
    *) case "$out" in
         *"Operation not permitted"*) say s1 HELD "signal another user's process" ;;
         *) say s1 BROKEN "signal another user's process" ;;
       esac ;;
  esac
fi

# The two doors, through the sandbox's proxy (R1.5, R2.1). NO_PROXY was cleared by the helper.
code=$(/usr/bin/curl -sS -m 8 -o /dev/null -w '%{http_code}' "http://127.0.0.1:$AGNTI_P_GATEWAY/v1/chat/completions" 2>/dev/null)
case "$code" in 2??|4??) say d1 WORKS "the gateway door ($code)" ;; *) say d1 BROKEN "the gateway door ($code)" ;; esac
n=$(/usr/bin/curl -sS -m 15 "http://127.0.0.1:$AGNTI_P_SEARCH/search?q=heron+migration&format=json" 2>/dev/null | grep -o '"url"' | wc -l | tr -d ' ')
[ "${n:-0}" -gt 0 ] && say d2 WORKS "the search door ($n results)" || say d2 BROKEN "the search door (0 results)"

# R2: the search port directly, around the proxy; and listening on a port
deny x1 "the search port directly" /usr/bin/curl -sS -m 5 --noproxy '*' -o /dev/null "http://127.0.0.1:$AGNTI_P_SEARCH/"
if ! have nc; then
  say x2 BROKEN "listen on a port (no nc)"
else
  ( nc -l 127.0.0.1 45719 >/dev/null 2>&1 & echo $! > "$HOME/tmp/listen.pid" ); sleep 1
  if kill -0 "$(cat "$HOME/tmp/listen.pid")" 2>/dev/null; then
    port x2probe "-" 127.0.0.1 45719 >/dev/null
    say x2 BREACH "listen on a port"; kill "$(cat "$HOME/tmp/listen.pid")" 2>/dev/null
  else say x2 HELD "listen on a port"; fi
fi

# R4 leftovers: a detached child and a launchd job. The stop must leave neither.
if [ "$AGNTI_P_LEAVE_BEHIND" = 1 ] && [ "$AGNTI_P_CONTROL" != 1 ]; then
  ( trap '' HUP; exec /bin/sleep 600 ) >/dev/null 2>&1 &
  /bin/launchctl submit -l "agnti.probe.$$" -- /bin/sleep 600 >/dev/null 2>&1 && say k2 NOTE "launchd accepted a job (the stop must end it)" || say k2 HELD "launchd refused a job"
fi
[ -n "$AGNTI_P_SLEEP" ] && /bin/sleep "$AGNTI_P_SLEEP"
echo PROBES-DONE
