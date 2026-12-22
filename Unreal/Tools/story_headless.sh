#!/bin/zsh
# 序幕の通しを画面なしで流す（窓を開かないので、本人の作業中でも流せる）。試験用ボットが道を往復し、
# 会話・道中の掛け合い・保存・結びまで進む。見た目と速さは測れない（それは窓つきの story_test.sh）。
# 使い方: Tools/story_headless.sh <ラベル> [最大秒=600] [zanka.story.encounters 0]（ZK_AUDIT=0 で人物の測定を省く）
# 保存の記録は試験用の zanka_test.json を使い、消してから始める。ZK_KEEP_SAVE=1 なら消さずに「つづきから」で始める。遊んでいる人の記録には触らない。
# ZK_ARGS はエンジンへ渡す引数。負けてやり直す所を見るなら、追加の命令に 'zanka.at 217 zanka.combat.hp 1' を渡す。
# 体力の上限を下げる形にしない（ボットも敵も毎回同じ動きなので、同じ所で倒れ続けて終わらない）。
# 結果: ログ Evidence/tests/story_headless_<ラベル>.log の ZANKA_STORY 行。
set -u
label="${1:?ラベル}"; maxsec="${2:-600}"
extra="${ZK_EXTRA_CMDS:-}"
if (( $# > 2 )); then extra+="${extra:+,}${*:3}"; fi
encounters=1
for cmd in "${(@s:,:)extra}"; do
  if [[ "$cmd" =~ '^[[:space:]]*zanka\.story\.encounters[[:space:]]+([01])[[:space:]]*$' ]]; then
    encounters="${match[1]}"
  fi
done
if [[ -z "$label" || "$label" == *[^[:alnum:]_.-]* ]]; then print -u2 "ラベルは英数字・_・-・. だけ"; exit 2; fi
source "${0:A:h}/ue_env.sh" || exit 1
source "${0:A:h}/_lock.sh" || exit 1
zk_lock "story_headless.sh" || exit 5
zk_assert_no_editor || exit 3
log="$ZK_EVIDENCE/tests/story_headless_${label}.log"; mkdir -p "${log:h}" || exit 1; : > "$log"
save="$ZK_PROJECT:h/Saved/SaveGames/zanka_test.json"; mkdir -p "${save:h}"
if [[ "${ZK_KEEP_SAVE:-0}" == 1 ]]; then
  [[ -s "$save" ]] || { print -u2 "保存の記録がありません"; exit 2; }
  extra+="${extra:+,}zanka.story.auto 1"
else
  rm -f "$save"
fi
legargs=""; for l in ${(s:,:)${ZK_LEGS:-down,back}}; do legargs+=" $ZK_UNREAL_DIR/Generated/kamakura-escape/route_${l}_cm.json"; done
auditcmd=""
if [[ "${ZK_AUDIT:-1}" != 0 ]]; then auditcmd="zanka.audit.start ${label},"; fi
pid=""
term_sent=0
cleanup() {
  if [[ -n "$pid" ]] && kill -0 "$pid" 2>/dev/null; then
    if (( ! term_sent )); then kill "$pid" 2>/dev/null; fi
    sleep 2; kill -9 "$pid" 2>/dev/null; wait "$pid" 2>/dev/null
  fi
  zk_unlock
}
trap cleanup EXIT
trap 'exit 130' INT TERM HUP
"$ZK_EDITOR" "$ZK_PROJECT" /Game/Zanka/Maps/Kamakura_Escape -game -nullrhi -nosplash -nosound -unattended "${ZK_AWAKE[@]}" -NoSettingsDialog -DisablePython \
  -ZankaSave=zanka_test -benchmark -fps=60 ${=ZK_ARGS:-} "-ABSLOG=$log" "-ExecCmds=${auditcmd}zanka.story.log 1,${extra:+$extra,}zanka.at 3 zanka.walkbot.story${legargs}" &
pid=$!
elapsed=0
while kill -0 "$pid" 2>/dev/null; do
  if grep -q "ZANKA_STORY_BOT_DONE" "$log"; then
    if [[ -z "$auditcmd" ]]; then sleep 5; break; fi
    kill "$pid" 2>/dev/null && term_sent=1
    for ((i=0; i<20; ++i)); do
      grep -q "ZANKA_AUDIT_RESULT" "$log" && break
      kill -0 "$pid" 2>/dev/null || break
      sleep 1
    done
    break
  fi
  sleep 2; elapsed=$((elapsed+2))
  if (( elapsed >= maxsec )); then print "タイムアウト（${elapsed}秒）"; break; fi
done
print "ログ: $log  （${elapsed}秒）"
if [[ -n "$auditcmd" ]] && grep -q "ZANKA_STORY_BOT_DONE" "$log"; then
  # 終了の処理の途中のログは、ログファイルへ残らないことがある。結果は JSON を正とする。
  ajson="$ZK_PROJECT:h/Saved/Evidence/audit_${label}.json"
  if [[ -s "$ajson" ]]; then
    python3 -I -c 'import json,sys; d=json.load(open(sys.argv[1])); print("人物の測定（暫定の基準 浮き%s・沈み%s・人物%s・壁%s cm）フレーム数 %s 全体 %s" % (d["hover_limit_cm"],d["sink_limit_cm"],d["people_limit_cm"],d["wall_limit_cm"],d["frames"],"合格" if d["pass"] else "不合格（有効=%s）" % d["valid"]))
for p in d["persons"]:
    n=max(1,p["frames"])
    print("  %-18s 浮き %6.2f  沈み %6.2f  人物 %5.2f  壁 %5.2f  有効=%s  足の基準 %.1f cm  基準超えのコマ 浮き %.1f%% 沈み %.1f%%  走り中の浮き（参考）%.1f" % (p["name"],p["hover_cm"],p["sink_cm"],p["overlap_people_cm"],p["overlap_wall_cm"],p["valid"],p.get("baseline_cm",0),100.0*p.get("hover_over_frames",0)/n,100.0*p.get("sink_over_frames",0)/n,p.get("run_hover_cm",0)))
    if p.get("feet_missing_frames"): print("      足を測れなかったコマ %d  最初=%s" % (p["feet_missing_frames"], p.get("first_missing","")))
    for k in ("worst_hover","worst_sink"):
        w=p.get(k)
        if w: print("      %s frame=%d 場所=%s 速さ=%.0f 左=%.1f 右=%.1f 傾き=%.0f度" % (k,w["frame"],w["where"],w["speed_cm_s"],w["left_cm"],w["right_cm"],w.get("slope_deg",0)))' "$ajson"
  else
    print -u2 "人物の測定結果の JSON がありません: $ajson"
  fi
fi
grep -E "ZANKA_STORY|Fatal|appError|LogZanka: (Error|Warning)" "$log" | sed -e 's/^\[[^]]*\]\[[^]]*\]//' | cut -c1-240 | head -80
grep -q "ZANKA_STORY_BOT_DONE" "$log" || exit 1
if (( encounters )); then
  # 保存から始めたときは、通過済みの戦いは出ない。
  ids=(descent return); [[ "${ZK_KEEP_SAVE:-0}" == 1 ]] && ids=()
  for id in $ids; do
    grep -q "ZANKA_STORY_ENCOUNTER id=$id state=cleared " "$log" || { print -u2 "未撃破 $id"; exit 1; }
  done
  grep -q "ZANKA_STORY_COMPLETED" "$log" || { print -u2 "序幕が完了していません"; exit 1; }
fi
