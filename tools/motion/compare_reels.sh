#!/bin/zsh
# 2 本の動作確認の動画を左右に並べ、見出しを付けて 1 本にする（作り直し前後の見比べ用）。
# 使い方: tools/motion/compare_reels.sh <左.mp4> <右.mp4> <出力.mp4> "<左の見出し>" "<右の見出し>"
# 2 本とも `Unreal/Tools/motion_reel.sh` で同じ章立て（歩き・走り・曲がり…）で撮ったものを想定する。
# 長さが違うときは、短いほうの最後のコマを止めて長いほうに合わせる。見出しはヒラギノ角ゴシックで描く。
set -eu
left="${1:?左の動画}"; right="${2:?右の動画}"; out="${3:?出力}"; ltitle="${4:-前}"; rtitle="${5:-後}"
font="/System/Library/Fonts/ヒラギノ角ゴシック W6.ttc"
[[ -f "$font" ]] || { print -u2 "フォントが見つかりません: $font"; exit 2; }
for f in "$left" "$right"; do [[ -f "$f" ]] || { print -u2 "動画が見つかりません: $f"; exit 2; }; done
# 見出しの文字は一時ファイルに書いて渡す（引用符・コロンのエスケープを避ける）。
tmp="$(mktemp -d -t zk_compare)"
print -rn -- "$ltitle" > "$tmp/l.txt"; print -rn -- "$rtitle" > "$tmp/r.txt"
label="drawtext=fontfile='${font}':fontsize=34:fontcolor=white:box=1:boxcolor=black@0.55:boxborderw=10:x=16:y=14"
dur() { ffprobe -v error -show_entries format=duration -of csv=p=0 "$1"; }
longest="$(python3 -c "import sys; print(max(float(sys.argv[1]), float(sys.argv[2])))" "$(dur "$left")" "$(dur "$right")")"
ffmpeg -hide_banner -loglevel error -y -i "$left" -i "$right" -t "$longest" -filter_complex \
  "[0:v]scale=-2:720,tpad=stop_mode=clone:stop=-1,${label}:textfile='${tmp}/l.txt'[l];\
[1:v]scale=-2:720,tpad=stop_mode=clone:stop=-1,${label}:textfile='${tmp}/r.txt'[r];\
[l][r]hstack=inputs=2:shortest=0,format=yuv420p[v]" \
  -map "[v]" -c:v libx264 -crf 20 -preset medium -movflags +faststart -an "$out"
rm -rf "$tmp"
print "書き出し: $out"
