#!/bin/zsh
# 動きの通し動画: 序幕を窓つきで起動し、歩く・止まる・走る・曲がる・折り返す・屈む・斬る・転がるを順に流して、
# 固定の刻み（60 Hz）で 1 画面おきに撮り、30 コマ/秒の動画（mp4）にする。
# 実時間より遅くなる（撮りながら進める）代わりに、画面の時間が飛ばない＝本人が見る滑らかさを再現できる（静止画の連写では見えない）。
# 使い方: Tools/motion_reel.sh <ラベル> [解像度=1280x720]
# 窓が開くので、本人の作業中に流さない: Tools/when_idle.sh 1 30 Tools/motion_reel.sh <ラベル>（本人が離れると言った時は直接でよい）
# 環境変数: ZK_REEL（流す章。空白区切り。既定は walk run turn rev crouch sword roll。cancel＝斬りの途中で前転）/ ZK_CAM_PITCH（既定 -3）/ ZK_CAM_YAW（既定 0。主人公の右が東＝画面の右）
#   ZK_REEL_PRE=<命令,命令…> を最初に流す（例: 画質の段 zanka.q.tier 2）。
#   既定の画質の段は 2（なめらか・内部の解像度が約半分）。標準で撮るなら ZK_REEL_PRE="zanka.q.tier 0"（lab1〜5 は標準の段で撮った）。
#   ZK_REEL_MAP=story なら序幕の地図（斜面があり、足の補正が混ざる）。既定は平らな LightLab（地面の高さの影響なしで動きだけを見る）。
# 結果: Saved/Evidence/rec_<ラベル>/f00000.png… と Saved/Evidence/reel_<ラベル>.mp4、ログ Evidence/tests/story_<ラベル>.log（ZANKA_REC_TRACE が 1 刻み 1 行）。
set -u
label="${1:?ラベル}"; res="${2:-1280x720}"
here="${0:A:h}"
open_seq="E:0.12 wait:0.7 E:0.12 wait:0.7 E:0.15 wait:0.9"
typeset -A part
part[walk]="D:2.5 wait:1.6"
part[run]="LeftShift+D:3 wait:1.6"
part[turn]="LeftShift+D:1.5 LeftShift+W:1.5 LeftShift+A:1.5 wait:1.5"
part[rev]="LeftShift+D:1.4 LeftShift+A:1.4 wait:1.5"
part[crouch]="C:0.1 wait:0.6 D:2.2 wait:0.8 C:0.1 wait:0.8"
part[sword]="LeftMouseButton:0.08 wait:0.85 LeftMouseButton:0.08 wait:3.3"
part[roll]="SpaceBar:0.1 wait:1.4"
# 斬りの途中で前転して中断する（刀が手から鞘へ、宙を飛ばず戻るかを見る）。
part[cancel]="LeftMouseButton:0.08 wait:0.3 SpaceBar:0.1 wait:2.4"
parts=(${=ZK_REEL:-walk run turn rev crouch sword roll})
body=""; secs=0.5
for name in $parts; do
  [[ -n "${part[$name]:-}" ]] || { print -u2 "知らない章: $name"; exit 2; }
  body+=" ${part[$name]}"
  for tok in ${=part[$name]}; do secs=$(( secs + ${tok##*:} )); done
done
if [[ "${ZK_REEL_MAP:-lab}" == "story" ]]; then
  # 序幕: 語りを抜けて制御が戻るのは約 7.7 秒（5 + 2.7）。0.5 秒おいてから章を流し、制御が戻る少し前から撮る。
  export ZK_MAP=/Game/Zanka/Maps/Kamakura_Escape
  seq1="zanka.at 5 zanka.keyseq ${open_seq} wait:0.5${body}"; t_cam=8.0; t_rec=8.1; yaw="${ZK_CAM_YAW:+ ${ZK_CAM_YAW}}"
else
  # LightLab: 語りはなく、世界が立ち上がって 2 秒後から入力できる。
  export ZK_MAP=/Game/Zanka/Maps/LightLab
  seq1="zanka.at 2 zanka.keyseq wait:0.5${body}"; t_cam=1.5; t_rec=1.6; yaw=" ${ZK_CAM_YAW:-0}"
fi
cam="zanka.at ${t_cam} zanka.cam ${ZK_CAM_PITCH:--3}${yaw}"
rec="zanka.at ${t_rec} zanka.rec $(printf '%.1f' $(( secs + 0.9 ))) ${label} 2 0"
[[ -e "${here:h}/Zanka/Saved/Evidence/rec_${label}" ]] && { print -u2 "同じラベルの撮影済みの画があります（消さずに止めます）: rec_${label}"; exit 2; }
ZK_NOBOT=1 ZK_HUD=0 ZK_FIXED_FPS=60 ZK_EXTRA_CMDS="${ZK_REEL_PRE:+${ZK_REEL_PRE},}${cam},${seq1},${rec}" "${here}/story_test.sh" "$label" 1500 "$res" "9999" || exit $?
dir="${here:h}/Zanka/Saved/Evidence/rec_${label}"
frames=$(ls "$dir"/f*.png 2>/dev/null | wc -l | tr -d ' ')
print "撮れた画: ${frames} 枚（${dir}）"
(( frames > 0 )) || exit 6
ffmpeg -y -loglevel error -framerate 30 -i "$dir/f%05d.png" -c:v libx264 -crf 17 -preset medium -pix_fmt yuv420p -movflags +faststart "${here:h}/Zanka/Saved/Evidence/reel_${label}.mp4" \
  && print "動画: ${here:h}/Zanka/Saved/Evidence/reel_${label}.mp4"
