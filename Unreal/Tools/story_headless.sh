#!/bin/zsh
# 序幕の通しを画面なしで流す（窓を開かないので、本人の作業中でも流せる）。試験用ボットが道を往復し、
# 会話・道中の掛け合い・保存・結びまで進む。見た目と速さは測れない（それは窓つきの story_test.sh）。
# 使い方: Tools/story_headless.sh <ラベル> [最大秒=600]
# 前の保存の記録を消してから始める。結果: ログ Evidence/tests/story_headless_<ラベル>.log の ZANKA_STORY 行。
set -u
label="${1:?ラベル}"; maxsec="${2:-600}"
if [[ -z "$label" || "$label" == *[^[:alnum:]_.-]* ]]; then print -u2 "ラベルは英数字・_・-・. だけ"; exit 2; fi
source "${0:A:h}/ue_env.sh" || exit 1
source "${0:A:h}/_lock.sh" || exit 1
zk_lock "story_headless.sh" || exit 5
zk_assert_no_editor || exit 3
log="$ZK_EVIDENCE/tests/story_headless_${label}.log"; mkdir -p "${log:h}" || exit 1; : > "$log"
save="$ZK_PROJECT:h/Saved/SaveGames/zanka_prologue.json"; mkdir -p "${save:h}"; rm -f "$save"
legargs=""; for l in ${(s:,:)${ZK_LEGS:-down,back}}; do legargs+=" $ZK_UNREAL_DIR/Generated/kamakura-escape/route_${l}_cm.json"; done
pid=""
cleanup() {
  if [[ -n "$pid" ]] && kill -0 "$pid" 2>/dev/null; then kill "$pid" 2>/dev/null; sleep 2; kill -9 "$pid" 2>/dev/null; wait "$pid" 2>/dev/null; fi
  zk_unlock
}
trap cleanup EXIT
trap 'exit 130' INT TERM HUP
"$ZK_EDITOR" "$ZK_PROJECT" /Game/Zanka/Maps/Kamakura_Escape -game -nullrhi -nosplash -nosound -unattended -NoSettingsDialog -DisablePython \
  -benchmark -fps=60 "-ABSLOG=$log" "-ExecCmds=zanka.story.log 1,zanka.at 3 zanka.walkbot.story${legargs}" &
pid=$!
elapsed=0
while kill -0 "$pid" 2>/dev/null; do
  if grep -q "ZANKA_STORY_BOT_DONE" "$log"; then sleep 5; break; fi
  sleep 2; elapsed=$((elapsed+2))
  if (( elapsed >= maxsec )); then print "タイムアウト（${elapsed}秒）"; break; fi
done
print "ログ: $log  （${elapsed}秒）"
grep -E "ZANKA_STORY|Fatal|appError|LogZanka: (Error|Warning)" "$log" | sed -e 's/^\[[^]]*\]\[[^]]*\]//' | cut -c1-240 | head -80
grep -q "ZANKA_STORY_BOT_DONE" "$log" || exit 1
