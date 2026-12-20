#!/bin/zsh
# C++ をビルドする。使い方: Tools/build.sh [Editor|Game]（省略時は Editor）。このプロジェクトのエディタを閉じてから流す（Mac はホットリロード不可）。
set -u
source "${0:A:h}/ue_env.sh" || exit 1
kind="${1:-Editor}"
case "$kind" in
  Editor) target="ZankaEditor" ;;
  Game)   target="Zanka" ;;
  *) print -u2 "使い方: build.sh [Editor|Game]"; exit 2 ;;
esac
source "${0:A:h}/_lock.sh"; zk_lock "build.sh $kind" || exit 5
zk_assert_no_editor || exit 3
mkdir -p "$ZK_EVIDENCE/tests"
log="$ZK_EVIDENCE/tests/build_${kind}.log"
print "ビルド開始: $target （UE_ROOT=$UE_ROOT）"
"$ZK_BUILD" "$target" Mac Development "-project=$ZK_PROJECT" -NoHotReload -NoMutex > "$log" 2>&1
code=$?
print "終了コード: $code （ログ: $log）"
grep -E "error:|Error:|ERROR|Result:" "$log" | head -40
exit $code
