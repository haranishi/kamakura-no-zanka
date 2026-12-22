#!/bin/zsh
# 地図を窓なしで開き、出発点から道をぜんぶ走って、止まる所と落ちる所が無いか確かめる。
# 使い方: Tools/maps_test.sh <地図>…   例: Tools/maps_test.sh suwa toge   （1 枚の上限は ZK_MAX_S=180 秒）
# 合格: 出発点の近くに立ち、道の終わりまで進み、引っかかり（stuck）と落下（return）が 0。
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
pid=""
trap '[[ -n "$pid" ]] && kill -9 "$pid" 2>/dev/null; zk_unlock' EXIT
trap 'exit 130' INT TERM HUP
bad=0
for map in "$@"; do
  level="${(C)map//-/_}"
  log="$ZK_EVIDENCE/tests/maps_${map}.log"; mkdir -p "${log:h}"; : > "$log"
  python3 -I "$ZK_UNREAL_DIR/Scripts/export_route.py" --map "$map" > /dev/null || { bad=1; continue; }
  route="$ZK_UNREAL_DIR/Generated/$map/route_roads_cm.json"
  "$ZK_EDITOR" "$ZK_PROJECT" "/Game/Zanka/Maps/$level" -game -nullrhi -nosplash -nosound -unattended -NoSettingsDialog -DisablePython \
    -benchmark -fps=60 "-ABSLOG=$log" "-ExecCmds=zanka.at 3 zanka.where,zanka.at 3.5 zanka.walkbot.start $route 1" > /dev/null 2>&1 &
  pid=$!
  start=$SECONDS
  while kill -0 "$pid" 2>/dev/null && ! grep -q "ZANKA_WALKBOT_DONE" "$log" && (( SECONDS - start < ${ZK_MAX_S:-180} )); do sleep 1; done
  sleep 1; kill -9 "$pid" 2>/dev/null; wait "$pid" 2>/dev/null; pid=""
  python3 -I - "$map" "$log" "$ZK_UNREAL_DIR/Generated/$map/scene.json" $(( SECONDS - start )) <<'PY' || bad=1
import json, math, re, sys
name, log, scene, took = sys.argv[1:]
text = open(log, encoding='utf-8', errors='replace').read()
spawn = next(s for s in json.load(open(scene, encoding='utf-8'))['sites'] if s['id'] == 'spawn')
where = re.search(r'ZANKA_WHERE pos=\((-?\d+),(-?\d+),(-?\d+)\)', text)
off = math.dist((float(where[1]) / 100, float(where[2]) / 100), (spawn['north'], spawn['east'])) if where else math.inf
done = re.search(r'ZANKA_WALKBOT_DONE points=(\d+) stuck=(\d+)', text)
stuck = re.findall(r'ZANKA_WALKBOT_STUCK (.*)', text)
falls = re.findall(r'ZANKA_SAFE_RETURN (.*)', text)
ok = off < 3 and done and not stuck and not falls
print('%-16s %s  出発点とのずれ %.1fm  %s  引っかかり %d  落下 %d  （%s 秒）' % (name, '合格' if ok else '不合格', off,
      '道の終わりまで進んだ' if done else '終わりまで進んでいない', len(stuck), len(falls), took))
for line in (stuck + falls)[:8]:
    print('    ', line)
sys.exit(not ok)
PY
done
exit $bad
