#!/bin/zsh
# 描画なしのエディタ（-nullrhi）で Python スクリプトを1本流し、終わったら閉じる。
# 使い方: Tools/ue_py.sh <スクリプト.py> [待つ最大秒=900]
# スクリプトは最後に print("ZANKA_PY_DONE") すること（それを合図にエディタを閉じる）。保存はスクリプト側で行う。
# コマンドラインの -run=pythonscript は FBX 取り込みで Slate が無く落ちるので、通常のエディタ起動を使う。
set -u
source "${0:A:h}/ue_env.sh" || exit 1
script="${1:A}"; maxwait="${2:-900}"
source "${0:A:h}/_lock.sh"; zk_lock "ue_py.sh ${script:t}" || exit 5
zk_assert_no_editor || exit 3
name="${script:t:r}"
log="$ZK_EVIDENCE/tests/ue_py_${name}.log"
mkdir -p "${log:h}"; : > "$log"
"$ZK_EDITOR" "$ZK_PROJECT" -nullrhi -nosplash -nosound -unattended "${ZK_AWAKE[@]}" -NoSettingsDialog -stdout -FullStdOutLogOutput "-ExecCmds=py $script" > "$log" 2>&1 &
pid=$!
elapsed=0
while kill -0 $pid 2>/dev/null; do
  if grep -q "ZANKA_PY_DONE" "$log"; then sleep 5; break; fi
  sleep 2; elapsed=$((elapsed+2))
  if (( elapsed >= maxwait )); then print "タイムアウト（${maxwait}秒）"; break; fi
done
kill $pid 2>/dev/null; sleep 1; kill -9 $pid 2>/dev/null
print "ログ: $log  （${elapsed}秒）"
grep -E "ZANKA_PY|LogPython: (Error|Warning)|Fatal|Traceback|appError" "$log" | cut -c1-400 | head -80
