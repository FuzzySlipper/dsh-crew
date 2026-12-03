#!/usr/bin/env bash
# Run dsh-crew's update.sh for the DSH settings page, recording its progress in
# STATE_DIR: update.log (the script's output) and run.json (state, times, exit
# code). dsh-crew-updater starts this in its own transient systemd user unit,
# so it outlives the dsh-web restart that update.sh ends with.
set -uo pipefail
STATE_DIR="${DSH_CREW_UPDATER_STATE:-$HOME/.local/state/dsh-crew-updater}"
UPDATE_SCRIPT="${DSH_CREW_UPDATE_SCRIPT:?DSH_CREW_UPDATE_SCRIPT is not set}"
UNIT="${DSH_CREW_UPDATER_UNIT:-}"
mkdir -p -- "$STATE_DIR"
started="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
write_state() {
  local tmp="$STATE_DIR/run.json.tmp"
  printf '{"state":"%s","unit":"%s","startedAt":"%s","endedAt":%s,"exitCode":%s}\n' \
    "$1" "$UNIT" "$started" "$2" "$3" >"$tmp"
  mv -f -- "$tmp" "$STATE_DIR/run.json"
}
write_state running null null
: >"$STATE_DIR/update.log"
"$UPDATE_SCRIPT" >>"$STATE_DIR/update.log" 2>&1
code=$?
ended="\"$(date -u +%Y-%m-%dT%H:%M:%SZ)\""
if (( code == 0 )); then write_state succeeded "$ended" "$code"; else write_state failed "$ended" "$code"; fi
exit "$code"
