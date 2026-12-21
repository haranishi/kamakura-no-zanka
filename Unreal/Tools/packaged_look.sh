#!/bin/zsh
# 配布ビルド（ステージ済みの Zanka.app）を窓つきで起動し、序幕の出だしを歩かせて、画と速さを取る。窓が開くので本人の作業中に流さない:
#   Tools/when_idle.sh 5 240 Tools/packaged_look.sh <ラベル>
# 使い方: Tools/packaged_look.sh <ラベル> [app のパス] [解像度=1920x1080]
# 結果: 標準出力のログ Evidence/tests/packaged_<ラベル>.log（ZANKA_PERF_RESULT・ZANKA_WHERE・ZANKA_STORY）と、配布版の Saved/Evidence/shot_pkg_*.png。
# 配布版は -ABSLOG を受けないので、標準出力をファイルへ受ける。止めるのは、自分で起動した id のプロセスだけ。
set -u
label="${1:?ラベル}"; app="${2:-}"; res="${3:-1920x1080}"
source "${0:A:h}/ue_env.sh" || exit 1
source "${0:A:h}/_lock.sh" || exit 1
zk_lock "packaged_look.sh" || exit 5
zk_assert_no_editor || exit 3
[[ -n "$app" ]] || app="$ZK_PROJECT_DIR/Saved/StagedBuilds/Mac/Zanka.app"
bin="$app/Contents/MacOS/Zanka"
[[ -x "$bin" ]] || { print -u2 "配布版が無い: $bin"; zk_unlock; exit 2; }
log="$ZK_EVIDENCE/tests/packaged_${label}.log"; mkdir -p "${log:h}"; : > "$log"
id="pkg_${label}_$$"
pid=""
cleanup() {
  if [[ -n "$pid" ]] && kill -0 "$pid" 2>/dev/null; then kill "$pid" 2>/dev/null; sleep 2; kill -9 "$pid" 2>/dev/null; wait "$pid" 2>/dev/null; fi
  zk_unlock
}
trap cleanup EXIT
trap 'exit 130' INT TERM HUP
cmds="zanka.hud 1,zanka.story.log 1,zanka.shot.at 10 pkg_10,zanka.shot.at 30 pkg_30,zanka.shot.at 45 pkg_45"
cmds+=",zanka.at 12 zanka.keyseq E:0.15 wait:0.9 W:6 where:0 Gamepad_LeftY=1:10 where:0"
cmds+=",zanka.at 16 zanka.perf.start 25 pkg,zanka.at 60 quit"
"$bin" -windowed "-ResX=${res%x*}" "-ResY=${res#*x}" -ForceRes -NoSplash -nosound "-ZankaLookId=$id" \
  -stdout -FullStdOutLogOutput "-ExecCmds=$cmds" > "$log" 2>&1 &
pid=$!
elapsed=0
while kill -0 "$pid" 2>/dev/null; do
  sleep 3; elapsed=$((elapsed+3))
  if (( elapsed >= 150 )); then print "タイムアウト（${elapsed}秒）"; break; fi
done
print "ログ: $log  （${elapsed}秒）"
grep -E "ZANKA_PERF_RESULT|ZANKA_WHERE|ZANKA_STORY (warmup|save|objective)|ZANKA_SHOT|Fatal|appError|LogZanka: (Error|Warning)" "$log" | sed -e 's/^\[[^]]*\]\[[^]]*\]//' | cut -c1-240 | head -40
