#!/bin/zsh
# 品質の段の候補を、同じ道・同じ測り方で順に試し、フレーム・GPU 時間を並べる。
# 使い方: Tools/perf_matrix.sh [-r 回数] <名前=命令の列（カンマ区切り）>...
#   例: Tools/perf_matrix.sh -r 3 base= sp67="r.ScreenPercentage 67" n2="r.ScreenPercentage 67,r.Nanite.MaxPixelsPerEdge 2"
# 回数を増やすと、候補を交互に（A B C A B C …）測り直し、候補ごとの中央値を出す。1 回あたり約 70 秒。
# 窓の大きさが 1920x1080 でない回は「解像度ちがい」として結果から外す（過去に 900x506 で起動した回があった）。
# 標準の段は、重い所で描く画素を自動で減らしてコマの時間をそろえる。候補の重さの差が見えなくなるので、測る間は止める。
# 遊ぶときのままで測るなら、候補に r.DynamicRes.OperationMode 2 と書く。
# 結果は Evidence/perf_matrix_<時刻>.txt にも残す。測る間は、ほかの重い作業（ビルド・試験・委任先の実行）を動かさない。
set -u
source "${0:A:h}/ue_env.sh" || exit 1
rounds=1
if [[ "${1:-}" == "-r" ]]; then rounds="$2"; shift 2; fi
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
out="$ZK_EVIDENCE/perf_matrix_${stamp}.txt"
raw="$(mktemp -t zk_perf_raw)"
for r in {1..$rounds}; do
  for spec in "$@"; do
    name="${spec%%=*}"; cmds="${spec#*=}"; label="pm_${name}_r${r}"
    all="$cmds"; [[ "$cmds" == *DynamicRes.OperationMode* ]] || all="r.DynamicRes.OperationMode 0${cmds:+,$cmds}"
    ZK_EXTRA_CMDS="$all" "${0:A:h}/walk_test.sh" "$label" down 0 36 > /dev/null 2>&1
    json="$(ls -t "$ZK_PROJECT:h/Saved/Evidence/perf_${label}_"*.json 2>/dev/null | head -1)"
    csv="$(ls -t "$ZK_PROJECT:h/Saved/Profiling/CSV/"*.csv 2>/dev/null | head -1)"
    sum="$(python3 -I "${0:A:h}/csv_summary.py" "$csv" 4 2>&1)"
    print -r -- "$name"$'\t'"$r"$'\t'"$cmds"$'\t'"${json:-none}"$'\t'"$sum" >> "$raw"
    sleep "${ZK_COOLDOWN:-10}"
  done
done
python3 -I "${0:A:h}/perf_summary.py" "$raw" 1920 1080 | tee "$out"
print "結果: $out"
