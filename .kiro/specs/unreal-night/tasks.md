# UE 版の制作と検証

依存の順に進める。UE のエディタは1つしか動かせないので、エディタを使う作業は `Tools/_lock.sh` で直列にする。
外付け SSD が無いときは、UE を使う確認を「未確認」とする。完了は証拠（試験・画・測定値）で判定し、`[x]` にしたら証拠の場所を書く。

## 0. 環境

- [x] 0.1 UE 5.8.3 ＋ Xcode 27.3 で C++ ビルドを通し、エディタを起動して MCP（8000番）へ接続する。
  証拠: `Unreal/Evidence/tests/build_Editor.log`（32秒・成功）、`editor-second.log`（61秒で接続）。Xcode 27.3 は Metal Toolchain（27C47・839MB）の追加導入が要った。
  _Requirements: 5.3, 5.4_
- [ ] 0.2 UE 5.9.0 でも同じプロジェクトで起動・描画・ビルドを試し、5.8.3 との差を記録する（S1 の後半）。
  _Depends: 2.6_ _Requirements: 5.4_

## 1. 書き出し（Studio）

- [x] 1.1 序幕の世界（`kamakura-escape`）を、Web 版の読み込み処理を通して `zanka-scene/1` へ書き出す。高さ・地表のマスク・色・木・家・施設・道・川・火・光・遠景・固定画角・台詞と順序を含む。
  証拠: 書き出し `Unreal/Generated/kamakura-escape/`（私有の地図なので Git に入れない）。UE に取り込んだ地形の高さを原本と照合: 出発点 50.00/50、年寄り 43.87/43.72、二人 22.00/22.0、出口 55.03/55.04 m。
  _Boundary: Studio_ _Requirements: 1.1, 4.5, 6.1_
- [x] 1.2 書き出しの試験（件数・範囲・往復・同一バイト列）。
  証拠: `Unreal/Tests/stage.test.mjs` が実データで 8 件合格（2026-12-21、`KZ_WORLDS_DIR` に地図の置き場を指定）。地図が無い環境では 4 件を飛ばす。草稿 `scene.test.mjs.draft` はこの試験に置き換えた。
  _Depends: 1.1_ _Boundary: Studio_ _Requirements: 6.1_

## 2. 見た目 S1

- [x] 2.1 Landscape ＋地表の材質（草・土・岩・道・田）を書き出しから組み立てる。
  証拠: 1009×1009 頂点・8 層の地形。組み立て `Unreal/Scripts/Editor/build_s1.py`・`build_landscape_material.py`。画は `Unreal/Evidence/stills/fin3_*.png`（Drive へ納品）。
  _Depends: 1.1_ _Boundary: 組み立て_ _Requirements: 1.1, 6.1_
- [x] 2.2 空・夕日・雲・霧・海・遠景の山を作り、時刻と光を決める。
  証拠: 同上の `fin3_overlook.png`。太陽高度 1.6°・自動露出。物理に沿った空（SkyAtmosphere＋雲）で、Web 版の紫がかった色までは寄せていない。
  _Depends: 1.1_ _Boundary: 組み立て_ _Requirements: 1.1_
- [x] 2.3 木・草・低木・岩を、権利の確認できた素材か自作で入れる（PVE または CC0）。
  証拠: Poly Haven（CC0）の木・草・羊歯を `provenance/polyhaven_ledger.json` に記録。木 12,918 本と草 約5.8万株を配置。木は代用（広葉は island_tree、松・杉は樅）で、実写級には PVE か Megascans（Fab のログインが要る）が必要。
  _Depends: 2.1_ _Boundary: 造形, 組み立て_ _Requirements: 1.1, 1.5, 6.2_
- [x] 2.4 家の型（茅葺き・板葺き・町家）と浄智寺の門と堂を Blender で作り、配置する。
  証拠: 20 モデル `Unreal/Studio/blender/`・点検 `Unreal/Evidence/kit_previews/verification.md`。別系統（Antigravity）の見直しで江戸期の意匠（白漆喰の蔵・瓦の塀ほか）を指摘され、13 モデルを直して再取り込み。寺は想像復元。169 軒＋寺を配置。
  _Depends: 1.1_ _Boundary: 造形, 組み立て_ _Requirements: 1.1, 1.4, 6.2, 6.4_
- [ ] 2.5 火と煙、人物（仮の体）を置く。
  進み: 火 4 か所・煙の柱・点光源は置いた（`build_fx.py`、材質で描く仮のもの。粒子は未）。人物は未着手。
  _Depends: 2.2_ _Boundary: 組み立て_ _Requirements: 1.1_
- [x] 2.6 固定画角4つを撮り、Web 版と並べ、5軸の採点を残す。
  証拠: `Unreal/Evidence/stills/fin3_*.png`・`compare_web_vs_ue_fin3.png`（Drive へ納品）。採点は別系統（Grok の画像読み取り）で3回、記録は `Unreal/Evidence/vision_score_1〜3.md`。
  UE は実写らしさ 4→4→3、夕暮れと炎 4、地形・建物・植物 3、構図 3、時代 3。Web は 2・2〜3・2・3〜4・2。同じ画でも1点ほど揺れる。
  1回目の後に、材質のコンパイル失敗（市松）を見つけて直し、草を増やして撮り直した。人物なしの比較で、人物の有無は採点に入れていない。改善は3周で打ち切った。
  残る欠点: 草が同じ形で並ぶ・長老の手前の土が引き伸ばされる・浄智寺の周りが更地に見える。
- [x] 2.7 本人が並べた画を見て、S2 の序幕への載せ替えへ進むかを決める。
  証拠: 2026-12-21 の回答。目標は「写真と見分けがつかない」、配布は Mac と Windows の Steam、素材は無料のみ、Meshy は使ってよい。明示の「はい」は無く、「進めてほしい」「使ってほしい」から進行と読んだ。
  _Depends: 2.6_ _Requirements: 1.2_

## 3. 操作と動き S2

- [ ] 3.1 キャラクター・入力・三人称カメラ（C++）を、試験用の場で作る。設定（感度・視野角）を持つ。
  進み: 体と動きは Web 版の人物 GLB（主人公ほか7体・主人公は39クリップ＝歩き・走り・屈み歩き・転がり・刀の抜き/斬り/受け/納め）を Blender で FBX へ書き出して使う（有料の刀モーションは買わない）。動きの出どころは Meshy の動作ライブラリと CMU。Meshy の動きだけを取り出す再配布の条件は未確認（`NOTICE.md`）＝出荷前に確かめる。
  _Boundary: 遊び_ _Requirements: 2.1, 2.2, 2.3, 2.5_
- [ ] 3.2 足運び（接地・歩幅・傾き）を作り、3つの測定を取る。
  _Depends: 3.1_ _Boundary: 遊び, 証拠_ _Requirements: 3.1, 3.2_
- [ ] 3.3 年寄り・二人・同行者の動きと待ちを作る。
  _Depends: 3.1_ _Boundary: 遊び_ _Requirements: 3.3, 4.2_
- [ ] 3.4 序幕の進行・台詞・目的・保存と再開を、序幕の地図へ載せる。
  _Depends: 2.7, 3.2, 3.3_ _Boundary: 遊び_ _Requirements: 2.4, 4.1, 4.2, 4.3, 4.4, 4.5_
- [ ] 3.5 歩く視点の性能を測り、品質の段を決める。
  _Depends: 3.4_ _Boundary: 証拠_ _Requirements: 5.1, 5.2_
- [ ] 3.6 家・寺・道の近くの木に衝突を足す（いまは家と木が衝突なし＝壁を抜ける）。木は全部（約1.3万）に付けず、道から一定の距離のものだけにして、物理の読み込みと性能を測る。
  _Depends: 3.1_ _Boundary: 組み立て, 遊び_ _Requirements: 2.2, 5.1_

## 4. 検証と記録

- [ ] 4.1 実際に遊んで往復し、入力・再開・壊れた記録・画角を確かめる。
  _Depends: 3.4_ _Requirements: 2.5, 4.1, 4.2, 4.3, 4.4_
- [ ] 4.2 Mac でのパッケージ化を試す（Xcode 27 は公式の推奨外）。結果と未確認の環境を記録する。
  _Depends: 3.4_ _Requirements: 5.4_
- [ ] 4.3 素材の台帳・権利・未確認の項目を `provenance/` と検証記録へまとめる。
  _Depends: 2.6, 3.4_ _Requirements: 6.2, 6.3_

## 5. 実写へ近づける V2（目標: 写真と見分けがつかない）

- [ ] 5.1 見分けの盲検を作る。条件の明確な実写の写真に UE の静止画を混ぜ、別系統の評価者に実写を当てさせる。いまの画の正答率を基準にする。
  _Requirements: 1.3, 1.6_
- [ ] 5.2 木・草・地面を本物の素材へ替える。ログイン不要で出荷できるもの（Poly Haven の写真測量、PVE）から。Megascans は本人のログインが要る。
  _Depends: 5.1_ _Requirements: 1.5, 6.2, 6.5_
- [ ] 5.3 人物を写実に寄せる。Meshy（Meshy 7・高精細）で作り、顔と服の見え方を並べて確かめる。MetaHuman は Mac での可否と権利を調べてから。
  _Depends: 2.5_ _Requirements: 1.3, 6.6_
- [ ] 5.4 火と煙を粒子（Niagara）にする。
  _Depends: 2.5_ _Requirements: 1.1_
- [ ] 5.5 Windows 向けの高品質段（ハードウェアレイトレーシング）を足す。Windows 機が要る。
  _Depends: 6.1_ _Requirements: 5.5_

## 6. Steam 配布

- [ ] 6.1 Windows 機を決める（本人の PC かクラウドの Windows）。本人に確認中。
  _Requirements: 5.5_
- [ ] 6.2 Mac と Windows のパッケージ化、Steamworks の組み込み、OS ごとの配布物。
  _Depends: 4.2, 6.1_ _Requirements: 5.5_
- [ ] 6.3 Steam の AI 利用の申告に要る情報を素材台帳から書き出す。年齢区分（燃える町・戦）も確認する。
  _Depends: 4.3_ _Requirements: 5.6_
