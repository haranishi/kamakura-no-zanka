#!/bin/zsh
# 画面がロック中なら終了コード 0、そうでなければ 1（読み取りだけ。画面の中身は見ない）。
# 使い方: Tools/screen_locked.sh && ZK_LAUNCH=direct Tools/walk_test.sh <ラベル>
# 直の起動（ZK_LAUNCH=direct）は窓が前面に出る。本人の作業を止めないよう、ロック中の無人実行に限るための門。
state="$(osascript -l JavaScript -e 'ObjC.import("CoreGraphics"); var d = ObjC.deepUnwrap(ObjC.castRefToObject($.CGSessionCopyCurrentDictionary())); d.CGSSessionScreenIsLocked ? "locked" : "open"' 2>/dev/null)"
[[ "$state" == "locked" ]]
