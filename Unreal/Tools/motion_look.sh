#!/bin/zsh
# 動きの見た目の確認: 序幕を窓つきで起動し、人の入力（キー・パッドの軸）で 歩き → 屈み歩き → 走り → 転がり → 立ち止まり を流して、場面ごとに画を撮る。
# 使い方: Tools/motion_look.sh <ラベル> [解像度=1920x1080]
# 窓が開くので、本人の作業中に流さない: Tools/when_idle.sh 5 240 Tools/motion_look.sh <ラベル>
# 結果: Saved/Evidence/shot_<ラベル>_<秒>.png（左上の表示に速さ・歩き/屈み/走りが出る）と、ログ Evidence/tests/story_<ラベル>.log の ZANKA_WHERE。
# 台本の時刻はプロセスの起動からの実時間。起動直後の準備の幕（約 1〜2 秒、初回は長い）の間は動けないので、初回は撮れないことがある。
set -u
label="${1:?ラベル}"; res="${2:-1920x1080}"
# 序幕の語りは3行で、決定（E）を3回押さないと主人公が動けない（会話中は動きを止める決まり）。語りを抜けるのに約1.7秒かかる。
open_seq="E:0.12 wait:0.7 E:0.12 wait:0.7 E:0.15 wait:0.9"
seq1="zanka.at 5 zanka.keyseq ${open_seq} W:3 C:0.15 W:3.5 C:0.15 wait:0.6 Gamepad_LeftY=1:4 where:0"
# 語りを抜けた後の時刻は、前の版（語りを1回で抜けた想定）より約0.64秒遅れる。
off=0.64
t() { printf "%.2f" "$(( $1 + off ))"; }
roll="zanka.at $(t 15) zanka.keyseq SpaceBar:0.1"
where="zanka.at $(t 8) zanka.keyseq where:0,zanka.at $(t 11.8) zanka.keyseq where:0,zanka.at $(t 14.4) zanka.keyseq where:0,zanka.at $(t 15.6) zanka.keyseq where:0"
shots="$(t 8),$(t 11.8),$(t 14.4),$(t 15.25),$(t 15.6),$(t 15.95),$(t 18.5)"
ZK_NOBOT=1 ZK_EXTRA_CMDS="$seq1,$roll,$where" exec "${0:A:h}/story_test.sh" "$label" 30 "$res" "$shots"
