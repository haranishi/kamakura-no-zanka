#!/bin/zsh
# 動きの見た目の確認: 序幕を窓つきで起動し、人の入力（キー・パッドの軸）で 歩き → 屈み歩き → 走り → 転がり → 立ち止まり を流して、場面ごとに画を撮る。
# 使い方: Tools/motion_look.sh <ラベル> [解像度=1920x1080]
# 窓が開くので、本人の作業中に流さない: Tools/when_idle.sh 5 240 Tools/motion_look.sh <ラベル>
# 結果: Saved/Evidence/shot_<ラベル>_<秒>.png（左上の表示に速さ・歩き/屈み/走りが出る）と、ログ Evidence/tests/story_<ラベル>.log の ZANKA_WHERE。
# 台本の時刻はプロセスの起動からの実時間。起動直後の準備の幕（約 1〜2 秒、初回は長い）の間は動けないので、初回は撮れないことがある。
set -u
label="${1:?ラベル}"; res="${2:-1920x1080}"
seq1="zanka.at 5 zanka.keyseq E:0.15 wait:0.9 W:3 C:0.15 W:3.5 C:0.15 wait:0.6 Gamepad_LeftY=1:4 where:0"
roll="zanka.at 15 zanka.keyseq SpaceBar:0.1"
where="zanka.at 8 zanka.keyseq where:0,zanka.at 11.8 zanka.keyseq where:0,zanka.at 14.4 zanka.keyseq where:0,zanka.at 15.6 zanka.keyseq where:0"
ZK_NOBOT=1 ZK_EXTRA_CMDS="$seq1,$roll,$where" exec "${0:A:h}/story_test.sh" "$label" 30 "$res" "8,11.8,14.4,15.25,15.6,15.95,18.5"
