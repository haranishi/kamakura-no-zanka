#!/bin/zsh
# 窓なしのエディタ（既定は描画もなし）で、エディタ用の Python を順に流して閉じる。人が Mac を使っている間も流せる。
# 使い方: Tools/ue_batch.sh <名前> <手順.json> [待つ最大秒=1800]
#   手順.json = [{"script": "Scripts/Editor/load_level.py", "params": {…}}, …]
#   script は Unreal/ からの相対か絶対パス。params はその手順の直前に Evidence/params.json へ書き、終わったら空に戻す。
# 1 つ失敗したら残りは流さない。結果は Evidence/tests/ue_batch_<名前>.json（手順ごとの成否・秒数・失敗の理由・スクリプトが RESULT に入れた値）。
# 終了コード: 0=全部成功 / 1=どれかが失敗 / 3=エディタが動いている / 4=時間切れ / 5=ほかの UE の作業と重なった。
# 材質を作る・作り直す手順は、描画なしだと 5.9 が断る。ZK_RENDER=1 で、窓を出さずに描画だけ使う形（コマンドレット）に替える。
# 画面の撮影と速さの測定は、どちらの形でも流せない（窓つきの道具で）。
set -u
source "${0:A:h}/ue_env.sh" || exit 1
name="${1:?名前}"; steps="${2:?手順.json}"; maxwait="${3:-1800}"
steps="${steps:A}"
[[ -r "$steps" ]] || { print -u2 "手順のファイルが読めません: $steps"; exit 2; }
source "${0:A:h}/_lock.sh"; zk_lock "ue_batch.sh $name" || exit 5
zk_assert_no_editor || exit 3
# 途中で落ちても・止めても値を空に戻す。残すと、次に値を渡さずに流したスクリプトが前の地図を編集する。
trap 'print -r -- "{}" > "$ZK_EVIDENCE/params.json"; zk_unlock' EXIT
safe="${name//[^A-Za-z0-9_.-]/_}"
out="$ZK_EVIDENCE/tests/ue_batch_${safe}.json"
log="$ZK_EVIDENCE/tests/ue_batch_${safe}.log"
driver="$ZK_EVIDENCE/tests/ue_batch_${safe}_driver.py"
mkdir -p "${out:h}"; rm -f "$out"; : > "$log"
cat > "$driver" <<EOF
import json, os, runpy, time, traceback
import unreal
unreal.load_module("StaticMeshEditor")  # 描画つきの形（コマンドレット）は読み込まない。無いと部品の当たりを作る機能が使えない
ROOT = r"$ZK_UNREAL_DIR"
steps = json.loads(open(r"$steps", encoding="utf-8").read())
unreal.AssetRegistryHelpers.get_asset_registry().wait_for_completion()
results, ok = [], True
def write_params(params):
    tmp = os.path.join(ROOT, "Evidence", "params.json.tmp")
    open(tmp, "w", encoding="utf-8").write(json.dumps(params, ensure_ascii=False))
    os.replace(tmp, os.path.join(ROOT, "Evidence", "params.json"))
for i, step in enumerate(steps):
    path = step["script"] if os.path.isabs(step["script"]) else os.path.join(ROOT, step["script"])
    row = {"step": i, "script": step["script"], "ok": False, "seconds": 0.0}
    began = time.time()
    try:
        write_params(step.get("params") or {})
        scope = runpy.run_path(path, run_name="__main__")
        row["ok"] = True
        if scope.get("RESULT") is not None: row["result"] = json.loads(json.dumps(scope["RESULT"], ensure_ascii=False, default=str))
    except SystemExit as e:
        row["ok"] = e.code in (None, 0)
        if not row["ok"]: row["error"] = "SystemExit %r" % (e.code,)
    except Exception:
        row["error"] = traceback.format_exc()[-3000:]
    row["seconds"] = round(time.time() - began, 1)
    results.append(row)
    unreal.log("ZANKA_BATCH step=%d ok=%d seconds=%.1f script=%s" % (i, int(row["ok"]), row["seconds"], step["script"]))
    if not row["ok"]:
        ok = False
        break
write_params({})
open(r"$out", "w", encoding="utf-8").write(json.dumps({"ok": ok, "steps": results}, ensure_ascii=False, indent=1))
unreal.log("ZANKA_BATCH_DONE ok=%d" % int(ok))
EOF
if [[ "${ZK_RENDER:-0}" == 1 ]]; then
  "$ZK_EDITOR_CMD" "$ZK_PROJECT" -run=pythonscript "-script=$driver" -AllowCommandletRendering \
    -nosplash -nosound -unattended "${ZK_AWAKE[@]}" -stdout -FullStdOutLogOutput > "$log" 2>&1 &
else
  "$ZK_EDITOR" "$ZK_PROJECT" -nullrhi -nosplash -nosound -unattended "${ZK_AWAKE[@]}" -NoSettingsDialog -stdout -FullStdOutLogOutput \
    "-ExecutePythonScript=$driver" > "$log" 2>&1 &
fi
pid=$!
elapsed=0
while kill -0 $pid 2>/dev/null; do
  sleep 2; elapsed=$((elapsed+2))
  if (( elapsed >= maxwait )); then
    print "時間切れ（${maxwait} 秒）。止めます。"
    kill $pid 2>/dev/null; sleep 2; kill -9 $pid 2>/dev/null
    grep -E "ZANKA_BATCH" "$log" | cut -c1-300 | tail -20
    exit 4
  fi
done
print "ログ: $log  （${elapsed} 秒）"
grep -E "ZANKA_BATCH|LogPython: Error" "$log" | sed 's/^\[[^]]*\]\[[ 0-9]*\]//' | cut -c1-400 | tail -60
[[ -r "$out" ]] || { print -u2 "結果のファイルがありません（エディタが途中で落ちた可能性）: $out"; exit 1; }
python3 -c 'import json,sys; d=json.load(open(sys.argv[1])); [print(" 失敗:", r["script"], "\n", r.get("error","")[-1500:]) for r in d["steps"] if not r["ok"]]; sys.exit(0 if d["ok"] else 1)' "$out"
