#!/bin/zsh
# このプロジェクトに対する「ビルド・エディタ・描画」の同時実行を1つにする（別セッションや別のエージェントが同時に触って壊し合わないため）。
# 使い方: source _lock.sh; zk_lock <名前> || exit 5   （終了時に自動で解除する）
ZK_LOCK_DIR="$ZK_EVIDENCE/.ue_lock"
zk_unlock() { rm -rf "$ZK_LOCK_DIR" }
zk_lock() {
  local who="${1:-unknown}" waited=0 holder
  mkdir -p "$ZK_EVIDENCE"
  while ! mkdir "$ZK_LOCK_DIR" 2>/dev/null; do
    holder="$(cat "$ZK_LOCK_DIR/pid" 2>/dev/null)"
    if [[ -n "$holder" ]] && ! kill -0 "$holder" 2>/dev/null; then rm -rf "$ZK_LOCK_DIR"; continue; fi   # 持ち主が死んでいる
    sleep 3; waited=$((waited+3))
    if (( waited >= 900 )); then print -u2 "ロック待ちが15分を超えました（保持者: $(cat "$ZK_LOCK_DIR/who" 2>/dev/null)）"; return 1; fi
  done
  print -- "$$" > "$ZK_LOCK_DIR/pid"; print -- "$who" > "$ZK_LOCK_DIR/who"
  trap zk_unlock EXIT
}
# このプロジェクトのエディタが（画面つきでも描画なしでも）動いていないこと。ロックを取った後で呼ぶ。
zk_assert_no_editor() {
  if pgrep -f "UnrealEditor.*Zanka.uproject" > /dev/null; then
    print -u2 "Zanka のエディタが動いています。閉じてから実行してください。"; return 3
  fi
}
