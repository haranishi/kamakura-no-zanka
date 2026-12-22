#!/bin/zsh
# 序幕の通し試験: 窓つきで起動し、物語の試験用ボット（zanka.walkbot.story）が道を往復する。会話中は止まって「押す」を送り続ける。
# 使い方: Tools/story_test.sh <ラベル> [最大秒=480] [解像度=1920x1080] [撮る秒（カンマ区切り）]
# 保存の記録は試験用の zanka_test.json を使い、消してから始める（残っていると「つづきから」の幕が出て、ボットが進めない）。遊んでいる人の記録には触らない。
# 環境変数: ZK_SAVE_FIXTURE=保存の記録の見本 / ZK_LEGS=down,back（歩く道の順）/ ZK_EXTRA_CMDS=追加の命令 / ZK_NOBOT=1（ボットを起動しない。人の入力を流す試験用で、zanka.keyseq などを ZK_EXTRA_CMDS で渡す）。
#   ZK_MAP=/Game/Zanka/Maps/LightLab（開く地図。既定は序幕）/ ZK_HUD=0（ZK_NOBOT のときの zanka.hud の値。既定 1）/ ZK_FIXED_FPS=60（-benchmark -fps=N の固定刻み。実時間より遅くなる代わりに、1 画面ごとの撮影でも時間が飛ばない。連続画像の撮影用。窓なしの story_headless.sh と出来事の時刻が揃うので、そのログから撮る秒を決められる）。
#   ZK_LAUNCH=offscreen（窓を作らずに撮る。本人の作業中でも流せる）/ ZK_ARGS=エンジンへ渡す引数。
# 結果: ログの ZANKA_STORY 行（台詞・字幕・目的・保存）と ZANKA_STORY_COMPLETED / ZANKA_STORY_BOT_DONE。画は Saved/Evidence/shot_<ラベル>_<秒>.png。
set -u
source "${0:A:h}/ue_env.sh" || exit 1
source "${0:A:h}/_lock.sh"; zk_lock "story_test.sh" || exit 5
zk_assert_no_editor || exit 3
label="${1:?ラベル}"; maxsec="${2:-480}"; res="${3:-1920x1080}"; times="${4:-12,22,34,50,70,90,120,150,180,210,240,270,300,330,360}"
# 保存の記録: 既定は消す。ZK_SAVE_FIXTURE=<ファイル> があればそれを置いて、「つづきから」を自動で選ぶ（途中から試すとき）。
save="$ZK_PROJECT:h/Saved/SaveGames/zanka_test.json"; mkdir -p "${save:h}"; rm -f "$save"
auto=""
if [[ -n "${ZK_SAVE_FIXTURE:-}" ]]; then cp "$ZK_SAVE_FIXTURE" "$save" || exit 2; auto="zanka.story.auto 1,"; fi
legs="${ZK_LEGS:-down,back}"; legargs=""; for l in ${(s:,:)legs}; do legargs+=" $ZK_UNREAL_DIR/Generated/kamakura-escape/route_${l}_cm.json"; done
log="$ZK_EVIDENCE/tests/story_${label}.log"; mkdir -p "${log:h}"; : > "$log"
id="story_${label}_$$"
shots=""; for t in ${(s:,:)times}; do shots+=",zanka.shot.at $t ${label}_${t}"; done
botcmd="zanka.at 3 zanka.walkbot.story${legargs}"; [[ "${ZK_NOBOT:-0}" == "1" ]] && botcmd="zanka.hud ${ZK_HUD:-1}"
fixed=(); [[ -n "${ZK_FIXED_FPS:-}" ]] && fixed=(-benchmark "-fps=${ZK_FIXED_FPS}")
zk_open_app "$ZK_PROJECT" "${ZK_MAP:-/Game/Zanka/Maps/Kamakura_Escape}" -game -windowed "-ResX=${res%x*}" "-ResY=${res#*x}" -ForceRes \
  -NoSplash -nosound -DisablePython -ZankaSave=zanka_test "${fixed[@]}" ${=ZK_ARGS:-} "-WalkTestId=$id" "-ABSLOG=$log" \
  "-ExecCmds=zanka.hud 1,zanka.story.log 1,${auto}${ZK_EXTRA_CMDS:+$ZK_EXTRA_CMDS,}${botcmd}${shots}"
sleep 3
pid="$(pgrep -f "UnrealEditor.*-WalkTestId=$id" | head -1)"
[[ -n "$pid" ]] || { print -u2 "起動したプロセスが見つからない"; exit 4; }
elapsed=0
while kill -0 $pid 2>/dev/null; do
  if grep -q "ZANKA_STORY_BOT_DONE" "$log"; then sleep 8; break; fi
  if grep -q "ZANKA_REC_DONE" "$log"; then sleep 4; break; fi
  sleep 3; elapsed=$((elapsed+3))
  if (( elapsed >= maxsec )); then print "タイムアウト（${elapsed}秒）"; break; fi
done
kill $pid 2>/dev/null; sleep 1; kill -9 $pid 2>/dev/null
print "ログ: $log  （${elapsed}秒）"
grep -E "ZANKA_STORY|ZANKA_SHOT|ZANKA_REC|Fatal|appError|LogZanka: (Error|Warning)" "$log" | sed -e 's/^\[[^]]*\]\[[^]]*\]//' | cut -c1-240 | head -120
