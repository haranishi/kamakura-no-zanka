#!/bin/zsh
# Mac 向けのパッケージ化（ビルド → クック → ステージ → pak → 書き出し）。使い方: Tools/package_mac.sh [Development|Shipping=Development] [書き出し先]
# 書き出し先を省くと、環境変数 ZK_PACKAGE_OUT、無ければリポジトリの隣の「<リポジトリ名>-build/mac-<構成>」へ出す（生成物を Git の外に置くため）。
# 重い作業なので nice で優先度を下げ、窓は開かない（クックは描画なし）。エディタが動いていると断る。結果は Evidence/tests/package_mac_<構成>.log。
# 内蔵ディスクの空きは、クックの共用キャッシュ（Zen）の置き場を外付け SSD へ向けて守る。コマンドラインの -LocalDataCachePath では向けない:
# クックとステージ（UnrealPak）で Zen の置き場が食い違い、ステージが「oplog NotFound」で失敗した（2026-12-21 実測）。
# 代わりに ~/Library/Application Support/Epic/UnrealEngine/Common/Zen/Data を外付け SSD（kamakura-ue-build/zen-data）への記号リンクにしてある。
set -u
source "${0:A:h}/ue_env.sh" || exit 1
source "${0:A:h}/_lock.sh"; zk_lock "package_mac.sh" || exit 5
zk_assert_no_editor || exit 3
config="${1:-Development}"
case "$config" in Development|Shipping) ;; *) print -u2 "使い方: package_mac.sh [Development|Shipping] [書き出し先]"; exit 2;; esac
out="${2:-${ZK_PACKAGE_OUT:-${ZK_UNREAL_DIR:h}-build/mac-$config}}"
uat="$UE_ROOT/Engine/Build/BatchFiles/RunUAT.sh"
[[ -x "$uat" ]] || { print -u2 "RunUAT.sh が見つかりません（UE_ROOT=$UE_ROOT）"; exit 1; }
mkdir -p "$out" "$ZK_EVIDENCE/tests"
log="$ZK_EVIDENCE/tests/package_mac_${config}.log"
print "パッケージ化を始めます: Mac / $config → $out （ログ: $log）"
start=$(date +%s)
nice -n 15 "$uat" BuildCookRun "-project=$ZK_PROJECT" -noP4 -platform=Mac "-clientconfig=$config" \
  -build -cook -stage -pak -compressed -archive "-archivedirectory=$out" -utf8output -unattended \
  > "$log" 2>&1
code=$?
print "終了コード: $code （$(( $(date +%s) - start )) 秒）"
grep -E "BUILD SUCCESSFUL|BUILD FAILED|Error:|error:|LogCook.*Error|AutomationTool exiting|Cook: Cook" "$log" | tail -25 | cut -c1-260
exit $code
