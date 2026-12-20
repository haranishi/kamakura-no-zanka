# UE 版『残火の鎌倉』の再開メモ（2026-12-21 更新）

## いまの状態

- 2026-12-13 に準備まで進めて止め、12-19 に「見た目を先に」と再開、12-20 に操作性とモーションの強化も含めて着手を指示された。
- 作業ツリー: `~/Projects/kamakura-ue`（外付け SSD の `/Volumes/Projects-4TB/development/kamakura-ue`）、枝 `feat/ue-zanka`（Web 版の main `4206d96` から）。
- UE プロジェクトは `Unreal/Zanka/`。ビルドは `Unreal/Tools/build.sh Editor`、エディタは `Tools/launch_editor.sh`、Python の実行は `Tools/ue_run.py`（画面のあるエディタ）。静止画は `Tools/stills.py`。
- S1（見た目）は固定画角4つが撮れる状態。地形・空・海・木 1.3 万本・家 169 軒・浄智寺・火と煙・草を置いてある。人物と粒子の火は未着手。
- Web 版との並べ画と採点は `Unreal/Evidence/stills/compare_web_vs_ue_fin.png`（Git には入れず Drive へ納品）。

## 次にやること

本人が並べた画を見て、S2（操作とモーション）へ進むかを決める（`tasks.md` の 2.7）。進むなら 3.1 から。

## 落とし穴（コードを消すと失われる知識）

- **親材質の質感パラメータに既定の質感が空だと、材質がコンパイルに失敗する。** UE が色用の既定質感で検査し、法線・白黒のノードが「Sampler type is Normal, should be Color」で落ちる。子の MI も標準の市松材質で描かれ、壁がブロック状・草や木が黒茶色になる。直しは `fix_master_defaults.py`。`get_statistics` の `ps_instr` が 0 なら失敗している。
- 材質を消して作り直すと、参照する側（Landscape など）が古い参照を持つ。`build_s1.py` の `tune` で付け直す。
- `unreal.Color(...)` の位置引数は (B,G,R,A)。必ず `r= g= b= a=` で渡す。
- エディタの再起動後は、視野角が 90° に戻り、レベルが開かず、リアルタイム表示が切れる。`stills.py` と `load_level.py` が戻す。
- Landscape Grass は、このエディタでは草の層に生えなかった（22/64 の草マップが完成しない）。静止画は HISM の散布で代用。ゲーム実行（PIE・パッケージ）で要確認。
- Codex の委任先からは UBT・エディタ・localhost を動かせない。UE の操作は親が行う。

## 守ること

- Web 版・公開サイト・私有の地図は変更しない。地図は読み取りだけ・Git に入れない。
- コミットは区切りごとに、選んだファイルだけ。AI の署名は付けない。push・PR・マージは本人の合図があるまでしない。
- UE のエンジンのコードと付属素材を、AI の依頼書へ貼らない・読ませない（Epic 利用許諾 6(e)）。
- 重い生成物は外付けに置く。
