# W2c-26 陣営と村の作り物（sets）：検証記録

14世紀（鎌倉時代・1335年夏）の陣営や村の作り物を、地図ごとの任意データ（`sets.json`）から置く層を足した。`meta.sets` が無い世界では `sets.json` を読まず層も作らないため、従来の世界は変わらない。

- 旗：`&sets=0`・`&layers=0`（層を作らない）。確認用：`?debug=1` の `__kzSets()`、`&setsdebug=1`（無照明の単色表示＋自動調整ステップ 2）。
- `&setsdebug=1` の色：`banner` `#ff3860`・`tent` `#f5f0e0`・`tower` `#ff8c00`・`lookout` `#ffd700`・`bales` `#d4b828`・`lumber` `#a06830`・`cart` `#c078ff`・`campfire` `#ff2800`・`shed` `#88cc44`・`gate` `#20d0c0`・`torii` `#ff50a0`・`shrine` `#40a0ff`・`shimenawa` `#e8ff50`・`steps` `#9098a8`・`palisade` `#00e8ff`・`bamboo_fence` `#30e060`・`curtain` `#ff80ff`・`stakes` `#b84020`。
- 定数は置き方が `kamakura-sets.js` の `SETS`、形と色が `kamakura-sets-kit.js` の `SETS_ART`。図の書き出しは `node tools/preview-mesh.mjs --sets <出力先>`。

## データ

`meta.sets = { file: 'sets.json' }` があるときだけ読む。スキーマは `kz-sets/0.1`、座標は他のデータと同じ（x＝東・y＝北・m、yaw＝北から時計回りの度、0..360）。

- `items`（14種）：`banner`・`tent`（ridge / awning / lean）・`tower`・`lookout`・`bales`・`lumber`・`cart`（none / bales）・`campfire`・`shed`（thatch / board、none / back）・`gate`・`torii`・`shrine`・`shimenawa`・`steps`（`xy_m` 2点）。
- `walls`（4種、`xy_m` 折れ線）：`palisade`・`bamboo_fence`・`curtain`・`stakes`。
- 上限：物 600・柵 64・柵1本の頂点 128・柵の総延長 4,000m・座標 ±1e6。未知のキーや型違い・範囲外は日本語の例外で読み込みを断る。

## 作り

- **斜面への座り**。底面が 1.5m を超える作り物は四隅の地面を調べ、緩斜面で浮きや埋まりが出ない高さに床を据えて脚や裾を地面へ伸ばす（下方向の伸ばしは最大 1.5m、超える斜面でも配置は止めない）。`cart` は左右輪と轅の先を各地点の地面へ載せる。
- **風と熾火**。幟・天幕の縁・陣幕・紙垂は共有の `context.wind`（`uTime`・`uWind`・`uWindDir`）と `GUST_GLSL` で頂点シェーダ駆動の揺れを入れ、休止中は止まる。焚き火の熾火は遅い明滅のみ（煙は別層の担当）。
- **描画と距離**。近景 6（杭インスタンス・俵インスタンス・造形統合・柵副材・布・熾火）＋遠景 2（造形遠景・柵遠景）の最大 8 描画命令に固定。近景／遠景の切替は 350m（軽量 175m）、消去は 4km（軽量 2.5km）。自動調整ステップ 0..3 で距離と残存率を下げる。
- **当たり判定**。`palisade`・`bamboo_fence`・`stakes` は円列で歩行を止め、`gate`・`torii`・開放天幕・物見・小屋の開口部は歩ける。`steps` と `curtain` には当たり判定を置かず、`dispose()` で自前の円と箱だけを確実に外す。

## 判断と、捨てた案

- **柵は 10m 区画で近遠を揃える**。丸太・横木・遠景のギザギザ帯が別々に切り替わると境目で透けるため、同じ区画中心 `(cx, cy, cz, rank)` を共有させて同時に切り替える。
- **頂点属性は最大 10（上限 12 以下）**。丸太と俵のインスタンス描画は `aSetsCenter` と `aSetsRank` を足しても 10 スロットに収め、実機の 16 上限に余裕を持たせた。丸太が 9,000 本を超える極端な入力では 6 角柱を 4 角柱へ落として三角形予算を守る。
- **当たり判定は円と回転箱を併用する**。壁や開いた門扉・天幕側面を円だけで並べると数が増え開口が狭まるため、柱や柵は `addColliderCircles`、壁や台・荷車は `buildColliders` 経由の回転箱で登録する。
- **遠景の形はねじれを避ける**。天幕や材木山・社殿は三角柱と屋根面で組み、柵の遠景は 1.5m ごとに三角の穂先を付けた 3 三角形の帯にして平らな板に見えないようにした。

## 試験と実測値

- **予算の計測（物 300・柵 `palisade` 1,000m の混成データ）**：描画命令 8（近景 6・遠景 2、上限 14）／近景三角形 177,058（上限 220,000）／遠景三角形 9,404（丸太 3,573 本・6 角柱、俵 380 個）。
- **個別試験（`tests/kamakura-sets.test.mjs` ほか 2 件）**：38 件中 37 合格・0 失敗・1 スキップ（`KZ_WORLD_DIR` 未設定の既存試験）。全 18 種の読込・拒否、決定性、斜面座り、退化三角形・法線・色範囲、予算、品質ステップ、当たり判定（門の通過含む）、解放、GLSL フック・属性数、定常更新の無確保、プレビュー SVG 生成を確認。
- **全体検査**：`node tools/check-valley.mjs`（177 モジュール・106 純粋層）・`npm run check`（721 JS 構文検査）・`npm run smoke`（28 経路）・`NODE_OPTIONS=--max-old-space-size=1536 npm test`（2,364 件中 2,292 合格・0 失敗・72 スキップ）すべて通過。
- **プレビュー図**：`node tools/preview-mesh.mjs --sets` で 14 種＋4 種の計 18 枚の SVG（斜め・正面・側面、人 1.66m 対比）をブラウザ無しで出力確認。

## 残っていること

- **実ブラウザ（WebGL）での描画確認は未確認**。本環境ではブラウザを起動していないため、朝・昼・夕の色味、布の揺れ・熾火の明滅、近遠の切り替わり、コマ時間は実機での目視確認が要る。
- **遠景影（far shadows）への組み込みは未対応**。`world-kamakura.js` の `farSources` と `kamakura-far-shadow-view.js` は家と施設のみを参照する閉じた構造で、追加層から箱を渡す口が無い。既存基盤の設計変更を避けるため、本作業では手を付けていない。
- **草の抑制（grass suppression）は未対応**。`world-kamakura.js` では `createKamakuraLayers` より前に `buildKamakuraGrass` と `grass.warm()` が実行され、`facilityBoxes` を後から足す口が無いため、天幕や社殿の下の草刈り込みは別作業として残した。
