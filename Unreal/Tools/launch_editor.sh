#!/bin/zsh
# エディタを画面つきで開く（MCP の口は 8000 番）。使い方: Tools/launch_editor.sh [/Game/マップ]
# 起動後に「命令箱の係」(Scripts/Editor/inbox_listener.py) を -ExecCmds で読ませる。これで ue_run.py が、マウス・キー入力・前面化なしで動く。
# （-ExecutePythonScript は「実行したらエディタを終了する」ので使わない。2026-12-21に実測）
# 他の UE エディタが 8000 番を使っていないことを先に確認する。
source "${0:A:h}/ue_env.sh" || exit 1
if lsof -nP -iTCP:8000 -sTCP:LISTEN > /dev/null 2>&1; then
  print -u2 "8000番はすでに使われています（別の UE エディタが開いている可能性）。"; exit 4
fi
# -ExecCmds の値は空白で分割されるおそれがある（2026-12-21 のレビュー）。空白を含むパスでは係が読まれないので、先に止める。
case "$ZK_UNREAL_DIR" in *" "*) print -u2 "Unreal/ のパスに空白があります。命令箱の係を読ませられないので、空白の無い場所から使ってください。"; exit 5;; esac
open -g -n -a "$ZK_EDITOR_APP" --args "$ZK_PROJECT" ${1:+"$1"} -ModelContextProtocolStartServer "-ExecCmds=py $ZK_UNREAL_DIR/Scripts/Editor/inbox_listener.py"
print "起動しました。約40秒〜数分で 127.0.0.1:8000 が開きます。"
