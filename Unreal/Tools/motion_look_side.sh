#!/bin/zsh
# 横から見た動きの確認: 序幕を窓つきで起動し、カメラをほぼ水平に下げて、主人公を画面の横へ歩かせる（歩き → 屈み歩き → 走り）。
# 各動きの間は 0.25 秒おきに画を撮るので、約 2 周期ぶんが 8 コマで見える（足の接地・屈みの深さ・腕の振り）。
# 使い方: Tools/motion_look_side.sh <ラベル> [解像度=1920x1080]
# 窓が開くので、本人の作業中に流さない: Tools/when_idle.sh 5 240 Tools/motion_look_side.sh <ラベル>
# 結果: Saved/Evidence/shot_<ラベル>_<秒>.png と、ログ Evidence/tests/story_<ラベル>.log の ZANKA_WHERE（位置と速さの記録）。
# 台本の時刻はプロセスの起動からの実時間。語りを抜けるのに決定(E)を 3 回押す（motion_look.sh と同じ）。
# 環境変数: ZK_CAM_PITCH（既定 -3 度。0 が水平、負が見下ろし）
set -u
label="${1:?ラベル}"; res="${2:-1920x1080}"
open_seq="E:0.12 wait:0.7 E:0.12 wait:0.7 E:0.15 wait:0.9"
# 語りを抜けたあと 0.5 秒おいて、右（D）へ 2.6 秒歩く → C で屈む → 右へ 3.2 秒屈み歩き → C で立つ → パッドの左スティックを右へ 3.2 秒（走り）。
seq1="zanka.at 5 zanka.keyseq ${open_seq} wait:0.5 where:0 D:2.6 where:0 C:0.15 D:3.2 where:0 C:0.15 wait:0.6 Gamepad_LeftX=1:3.2 where:0"
cam="zanka.at 8.0 zanka.cam ${ZK_CAM_PITCH:--3}"
shots=""
for base in 8.80 12.00 16.00; do
  for k in 0 1 2 3 4 5 6 7; do shots+="$(printf '%.2f' $((base + k * 0.25))),"; done
done
ZK_NOBOT=1 ZK_EXTRA_CMDS="${cam},${seq1}" exec "${0:A:h}/story_test.sh" "$label" 24 "$res" "${shots%,}"
