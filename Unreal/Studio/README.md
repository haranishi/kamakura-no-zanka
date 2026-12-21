# 序幕の書き出しと UE への受け渡し

Node.js の標準機能とリポジトリ内の読み取り処理を使う。KZ_WORLDS_DIR は地図別フォルダの親。対象は序幕だけで、8地図を通す回帰試験では他の7地図も使う。

```sh
node Unreal/Studio/export-ue.mjs --worlds "$KZ_WORLDS_DIR" --map kamakura-escape --out Unreal/Generated/kamakura-escape-next --size 2017
NODE_OPTIONS=--max-old-space-size=1536 node --test Unreal/Tests/
```

## scene.json の項目

件数は今回の入力で確認した値。家と木も同じ JSON に含む。

| キー | 型 | 件数 | 内容 |
|---|---|---:|---|
| schema | string | 1 | zanka-scene/1 |
| world | object | 1 | id、原格子、外周、原標高の実測範囲と符号化範囲、landscape |
| surface_classes | object[] | 8 | code、地表名、マスク名、足音分類 |
| atmosphere | object | 1 | sun、air、mist、sea、horizon、backdrop、time、fires の8項目を原値で保持 |
| cameras | object[] | 4 | 峠見渡し、歩行、年寄り、寺前 |
| places | object[] | 10 | 地名と標高 |
| sites | object[] | 4 | 出発、年寄り、寺前、出口。半径、経路添字、会話人物の立ち位置 |
| route | number[][] | 190 | 各点は [東, 北, 上, 全幅] |
| fires | object[] | 4 | 地面上の中心、半径、強度。atmosphere.fires と同じ火 |
| wisps | object[] | 4 | 地面標高に lift_m を足して霧の下端を得る |
| lights | object | 1 | rate と、点灯候補の家 houses 123件。位置は家の中心 |
| houses | object[] | 169 | 補完後の家。接地高、方向、軸別倍率、型、屋根、壁 |
| facilities | object[] | 15 | アンカー、部位、底面の軸と寸法、地形追従、焼失フラグ |
| trees | object[] | 12,922 | 元の16列から予約列を除き全件。種は元番号、lean_rad はラジアン |
| roads | object[] | 21 | xyz_m、width_m、kind、route_id |
| rivers | object[] | 1 | 193点の xy_m と各点の全幅、川床、水面標高、深さ |
| works | object | 1 | 柵8、岩群30、岩壁2、桟橋1、係留4 |
| story | object | 1 | travel、arrival、points 2件、exit、banter 2件。語りの ref は text も解決済み |
| dressing | object | 43配列 | 町・道・水辺の配置と動く物の発生地点。計8,811件。[区分別の件数と配置方法](DRESSING.md) |

## 座標と読み込み

- 距離は m。x / y、xy_m、en は東・北。xyz_m は東・北・上。UE の X / Y / Z は北・東・上をそれぞれ100倍する。設計時の北オフセットは適用済み。
- bearing は北から時計回りの度で Yaw に対応。カメラの height は絶対標高。pitch は下向きが正なので UE で反転する。fov は垂直画角。水平画角は 2 atan(tan(fov / 2) × 横縦比) で求め、三角関数の入出力単位を揃える。
- 家と木の bearing はローカル北軸の回転。家の正面は元の南側。施設は元モデルの頂点に向きが焼き込まれている。bearing は置き換え用の底面矩形の奥行き軸で、正面は180度の曖昧さがある。元モデルには再度回転を掛けない。
- 高さと全 PNG の左上は南西。右へ北、下へ東。外周は両軸とも ±440 m、元の端の中心は ±439 m。height_r16.raw は行優先 uint16 LE、標高は (値 − 32768) / 128 m。Z スケール100、XY 間隔は 88000 / (N − 1) cm。height_preview.png は原符号化範囲で正規化した確認用。
- 地形は2 m格子の双三次補間のみ。Web の道パッチ、橋、ノイズは入れない。物体配置と経路の標高には Web の接地処理があるため、組み立て後に足元を合わせる。
- mask_*.png は N 四方の線形8bit重みで境界幅は2 m。ground_color.png は1024四方の8bit RGB。地表4は道を含む土、7は河床。田の専用番号はない。道は roads、水面は rivers と海面標高も使う。

## 経路と人物

- route は出口から峠の出発点、年寄りを経て寺前へ下る。往路は出発点の route_index から、帰路は逆順。添字は0始まり。谷戸の枝道の既存中心線に、地図の道が途切れる区間の補助線を接続した。枝道の幅は2 m、補助線は2.2 m。
- 寺前の目的中心は仏殿の底面と重なる。会話判定には元の中心と半径を使い、歩行は approach_index まで。終端の5点は判定中心への参照用。人物には sites[].npcs を使う。地形と家・施設の当たり判定で位置と顔・足元への視線を検査した。実画面の確認は UE 側で行う。
- 木は Web の大路処理や表示の間引き前の全件。補助線から0.7 m以内にも幹があるため、配置時に移動経路と重なる幹を除外する。

## 再現性

manifest.json の inputs は世界19ファイルと物語2ファイルの SHA-256。outputs は自身を除く12ファイルの SHA-256 とバイト数。試験では manifest 自体も別々の出力先で照合する。私有入力と生成物は Git に入れない。
