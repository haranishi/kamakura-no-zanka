#!/bin/zsh
# エディタを画面つきで開く（MCP の口は 8000 番）。使い方: Tools/launch_editor.sh [/Game/マップ]
# 他の UE エディタが 8000 番を使っていないことを先に確認する。
source "${0:A:h}/ue_env.sh" || exit 1
if lsof -nP -iTCP:8000 -sTCP:LISTEN > /dev/null 2>&1; then
  print -u2 "8000番はすでに使われています（別の UE エディタが開いている可能性）。"; exit 4
fi
open -g -n -a "$ZK_EDITOR_APP" --args "$ZK_PROJECT" ${1:+"$1"} -ModelContextProtocolStartServer
print "起動しました。約40秒〜数分で 127.0.0.1:8000 が開きます。"
