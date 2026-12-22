#!/bin/zsh
# 地図を窓なしで開き、出発点から道をぜんぶ走って、止まる所と落ちる所が無いか確かめる。
# 使い方: Tools/maps_test.sh <地図>…   例: Tools/maps_test.sh suwa toge   （1 枚の上限は ZK_MAX_S=600 秒。空いていれば 1〜2 分、Mac が忙しいと 5 分を超える）
# 合格: 出発点の近くに立ち、道の終わりまで進み、引っかかり（stuck）と落下（return）が 0 で、町の人の体と重ならない。通し版でも足が止まる急な坂と柵だけは分けて数える（maps_report.py）。
# 序幕は、物語を進めず敵も出さずに、道だけを走る。遊んでいる人の保存の記録には触れない（zanka_maps_test.json を使う）。
# 記録: Evidence/tests/maps_<地図>.log の ZANKA_WALKBOT 行と ZANKA_SAFE_RETURN 行。見た目と速さは測れない。
set -u
(( $# )) || { print -u2 "使い方: maps_test.sh <地図>…"; exit 2; }
for map in "$@"; do
  [[ "$map" =~ '^[a-z0-9]+(-[a-z0-9]+)*$' ]] || { print -u2 "地図の名前が不正: $map"; exit 2; }
done
source "${0:A:h}/ue_env.sh" || exit 1
source "${0:A:h}/_lock.sh" || exit 1
zk_lock "maps_test.sh" || exit 5
zk_assert_no_editor || exit 3
save="$ZK_PROJECT:h/Saved/SaveGames/zanka_maps_test.json"
pid=""
trap '[[ -n "$pid" ]] && kill -9 "$pid" 2>/dev/null; zk_unlock' EXIT
trap 'exit 130' INT TERM HUP
bad=0
for map in "$@"; do
  level="${(C)map//-/_}"
  log="$ZK_EVIDENCE/tests/maps_${map}.log"; mkdir -p "${log:h}"; : > "$log"
  python3 -I "$ZK_UNREAL_DIR/Scripts/export_route.py" --map "$map" > /dev/null || { bad=1; continue; }
  route="$ZK_UNREAL_DIR/Generated/$map/route_roads_cm.json"
  rm -f "$save"
  "$ZK_EDITOR" "$ZK_PROJECT" "/Game/Zanka/Maps/$level" -game -nullrhi -nosplash -nosound -unattended "${ZK_AWAKE[@]}" -NoSettingsDialog -DisablePython \
    -ZankaSave="${save:t:r}" -benchmark -fps=60 "-ABSLOG=$log" "-ExecCmds=zanka.story.encounters 0,zanka.at 3 zanka.where,zanka.at 3.5 zanka.walkbot.start $route 1" > /dev/null 2>&1 &
  pid=$!
  start=$SECONDS
  while kill -0 "$pid" 2>/dev/null && ! grep -qE "ZANKA_WALKBOT_DONE|WalkBot requires" "$log" && (( SECONDS - start < ${ZK_MAX_S:-600} )); do sleep 1; done
  sleep 1; kill -9 "$pid" 2>/dev/null; wait "$pid" 2>/dev/null; pid=""
  python3 -I "$ZK_UNREAL_DIR/Tools/maps_report.py" "$map" "$log" "$ZK_UNREAL_DIR/Generated/$map" $(( SECONDS - start )) || bad=1
done
exit $bad
