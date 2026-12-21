#!/bin/zsh
# 刀で斬る動きの目視確認: 序幕を窓つきで起動し、カメラを水平に近づけ、主人公を東へ向けて、斬り（A → B の連続）を 2 回出す。
# 1 回目は斬りの開始から 0.10 秒後、2 回目は 0.225 秒後から 0.25 秒おきに撮るので、合わせて 0.125 秒刻みで見える
# （窓の画は 0.25 秒より近いと間引かれるため、2 回に分けてずらす）。最後に構えの保持と解除も撮る。
# 使い方: Tools/sword_look.sh <ラベル> [解像度=1920x1080]
# 窓が開くので、本人の作業中に流さない: Tools/when_idle.sh 5 240 Tools/sword_look.sh <ラベル>
# 結果: Saved/Evidence/shot_<ラベル>_<秒>.png と、ログ Evidence/tests/story_<ラベル>.log（ZANKA_SWORD と ZANKA_WHERE）。
# 環境変数: ZK_CAM_PITCH（既定 -3 度。0 が水平、負が見下ろし）/ ZK_CAM_YAW（省略で向きは変えない。-45 で主人公の前方右から見る）
# 台本の時刻はプロセスの起動からの実時間。語りを抜けるのに決定(E)を 3 回押す（motion_look.sh と同じ）。
set -u
label="${1:?ラベル}"; res="${2:-1920x1080}"
open_seq="E:0.12 wait:0.7 E:0.12 wait:0.7 E:0.15 wait:0.9"
# 語りを抜けて 0.5 秒おき、右（D）へ 0.4 秒歩いて東を向く → 1.4 秒止まる → 斬り（左クリック）→ 0.9 秒後にもう一度（B につなぐ）→ 5.4 秒おいて同じ組をもう一度。
atk="LeftMouseButton:0.08 wait:0.9 LeftMouseButton:0.08"
seq1="zanka.at 5 zanka.keyseq ${open_seq} wait:0.5 D:0.4 wait:1.4 where:0 ${atk} wait:5.4 ${atk} wait:1.0 where:0"
yaw="${ZK_CAM_YAW:+ ${ZK_CAM_YAW}}"
cam="zanka.at 8.0 zanka.cam ${ZK_CAM_PITCH:--3}${yaw}"
# 1 回目の斬りの開始は約 10.1 秒、2 回目は約 16.9 秒（実測。台本の足し算より入力の処理で少し遅れる）。
shots=""
for k in 0 1 2 3 4 5 6 7 8 9; do shots+="$(printf '%.3f' $((10.09 + k * 0.25))),"; done
shots+="13.2,14.4,"
for k in 0 1 2 3 4 5 6 7 8 9; do shots+="$(printf '%.3f' $((16.675 + k * 0.25))),"; done
# 2 回目の B が終わるのは約 19.1 秒、構えの保持は約 21.6 秒まで。保持の終わりと立ち姿への戻りを 0.5 秒おきに撮る。
shots+="21.2,21.7,22.2,22.7,23.2,23.7,"
ZK_NOBOT=1 ZK_EXTRA_CMDS="${cam},${seq1}" exec "${0:A:h}/story_test.sh" "$label" 30 "$res" "${shots%,}"
