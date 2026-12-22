#!/bin/zsh
# Tools/combat_headless.sh <ラベル> [最大秒]。ZK_PASSIVE=1 なら無操作、ZK_FPS=30 なら固定 30 コマ。
set -u
label="${1:-}"
maxsec="${2:-300}"
fps="${ZK_FPS:-60}"
passive="${ZK_PASSIVE:-0}"
if (( $# > 2 || ${#label} > 64 )) || [[ -z "$label" || "$label" == *[^[:alnum:]_.-]* ||
    "$maxsec" != <1-> || ( "$fps" != 30 && "$fps" != 60 ) || ( "$passive" != 0 && "$passive" != 1 ) ]]; then
  print -u2 '使い方  Tools/combat_headless.sh <ラベル> [最大秒]  ZK_PASSIVE=0|1  ZK_FPS=30|60'
  exit 2
fi
source "${0:A:h}/ue_env.sh" || exit 1
source "${0:A:h}/_lock.sh" || exit 1
zk_lock "combat_headless.sh" || exit 5
zk_assert_no_editor || exit 3

log="$ZK_EVIDENCE/tests/combat_headless_${label}.log"
mkdir -p "${log:h}" || exit 1
: > "$log" || exit 1
pid=""
zk_combat_cleanup() {
  if [[ -n "$pid" ]] && kill -0 "$pid" 2>/dev/null; then
    kill "$pid" 2>/dev/null
    sleep 2
    if kill -0 "$pid" 2>/dev/null; then kill -9 "$pid" 2>/dev/null; fi
    wait "$pid" 2>/dev/null
  fi
  zk_unlock
}
trap zk_combat_cleanup EXIT
trap 'exit 130' INT TERM HUP
combat_args=()
goal='ZANKA_COMBAT_PLAYER_DOWN'
if [[ "$passive" == 0 ]]; then
  combat_args+=("-ExecCmds=zanka.at 0.25 zanka.combat.bot 1")
  goal='ZANKA_COMBAT_COMPLETED kills=6 player_hp=[1-9][0-9]*'
fi
"$ZK_EDITOR" "$ZK_PROJECT" /Game/Zanka/Maps/Combat_Arena -game -nullrhi -nosplash -nosound -unattended "${ZK_AWAKE[@]}" -NoSettingsDialog -DisablePython \
  -benchmark "-fps=$fps" "-ABSLOG=$log" "${combat_args[@]}" &
pid=$!
elapsed=0
while kill -0 "$pid" 2>/dev/null; do
  grep -Eq "$goal|Fatal error:|LogZanka: Error:" "$log" && break
  if (( elapsed >= maxsec )); then
    print -u2 "タイムアウト（${elapsed}秒）"
    break
  fi
  sleep 1
  (( elapsed += 1 ))
done
print "ログ  $log  （固定 ${fps} コマ）"
grep -E 'ZANKA_COMBAT_(GROUP|BOT|HIT|PLAYER_DOWN|COMPLETED)|Fatal|appError|LogZanka: (Error|Warning)' "$log" | head -100
if grep -Eq 'Fatal error:|LogZanka: Error:' "$log"; then exit 1; fi
grep -q 'ZANKA_COMBAT_HIT ' "$log" && grep -Eq "$goal" "$log" || exit 1
