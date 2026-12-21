# 建物キットの検証

Blender 5.3.1 で FBX を1点ずつ再読込し、型名・原点・外形・三角形数・材質の名前と順序・UV0 の範囲を照合。寸法と UV の照合許容差は 0.00005。
同じ種で再構築した頂点、三角形、ループ UV、材質番号のハッシュを台帳と照合。各 PNG を復号し寸法と輝度変化を確認。
表の全高は地中 0.6 m を含む。軸見本だけ埋設なし。屋根の向きと干渉はプレビューで点検し、UE での取込・画質・当たり判定は未検証。

|モデル|元の型|幅×奥行×全高 m|地上高 m|三角形|状態|確認画像|
|---|---|---|---:|---:|---|---|
|SM_Test_Axis|—|3×6×1.5|1.5|32|done|[正面](SM_Test_Axis_front.png) [斜め](SM_Test_Axis_oblique.png) [上方](SM_Test_Axis_roof.png)|
|SM_Jochiji_Sanmon|jochiji:gate|7.2×5.2×9.731|9.131|111508|done|[正面](SM_Jochiji_Sanmon_front.png) [斜め](SM_Jochiji_Sanmon_oblique.png) [上方](SM_Jochiji_Sanmon_roof.png)|
|SM_Jochiji_Butsuden|jochiji:hall|16.4×14.4×13.604|13.004|159804|done|[正面](SM_Jochiji_Butsuden_front.png) [斜め](SM_Jochiji_Butsuden_oblique.png) [上方](SM_Jochiji_Butsuden_roof.png)|
|SM_House_Koya_A|koya|4.9×5.2×5.56644|4.96644|29456|done|[正面](SM_House_Koya_A_front.png) [斜め](SM_House_Koya_A_oblique.png) [上方](SM_House_Koya_A_roof.png)|
|SM_House_Machiya_A|machiya|7.4×15.6×6.508|5.908|40584|done|[正面](SM_House_Machiya_A_front.png) [斜め](SM_House_Machiya_A_oblique.png) [上方](SM_House_Machiya_A_roof.png)|
|SM_House_Kura_A|kura|7×7.4×8.4296|7.8296|36124|done|[正面](SM_House_Kura_A_front.png) [斜め](SM_House_Kura_A_oblique.png) [上方](SM_House_Kura_A_roof.png)|
|SM_House_Banya_A|banya|5×10.8×5.30344|4.70344|40588|done|[正面](SM_House_Banya_A_front.png) [斜め](SM_House_Banya_A_oblique.png) [上方](SM_House_Banya_A_roof.png)|
|SM_Wall_Fence_A|fence|10×1×3.20188|2.60188|16492|done|[正面](SM_Wall_Fence_A_front.png) [斜め](SM_Wall_Fence_A_oblique.png) [上方](SM_Wall_Fence_A_roof.png)|
|SM_Gate_Yashiki|gate|5.8×4.2×5.41|4.81|19032|done|[正面](SM_Gate_Yashiki_front.png) [斜め](SM_Gate_Yashiki_oblique.png) [上方](SM_Gate_Yashiki_roof.png)|
|SM_House_Yashiki_A|yashiki|18.4×15.1×10.451|9.851|61560|done|[正面](SM_House_Yashiki_A_front.png) [斜め](SM_House_Yashiki_A_oblique.png) [上方](SM_House_Yashiki_A_roof.png)|
|SM_Gate_Nagayamon|nagayamon|15×5.8×6.113|5.513|39428|done|[正面](SM_Gate_Nagayamon_front.png) [斜め](SM_Gate_Nagayamon_oblique.png) [上方](SM_Gate_Nagayamon_roof.png)|
|SM_House_Koya_B|koya_b|6.5×7.1×6.94544|6.34544|43728|done|[正面](SM_House_Koya_B_front.png) [斜め](SM_House_Koya_B_oblique.png) [上方](SM_House_Koya_B_roof.png)|
|SM_House_Koya_C|koya_c|6.3×5.5×5.56844|4.96844|36080|done|[正面](SM_House_Koya_C_front.png) [斜め](SM_House_Koya_C_oblique.png) [上方](SM_House_Koya_C_roof.png)|
|SM_House_Koya_D|koya_d|5.1×6.5×5.93544|5.33544|36988|done|[正面](SM_House_Koya_D_front.png) [斜め](SM_House_Koya_D_oblique.png) [上方](SM_House_Koya_D_roof.png)|
|SM_House_Machiya_B|machiya_b|7.6×15.7×7.542|6.942|42740|done|[正面](SM_House_Machiya_B_front.png) [斜め](SM_House_Machiya_B_oblique.png) [上方](SM_House_Machiya_B_roof.png)|
|SM_House_Machiya_C|machiya_c|8.3×16.4×6.935|6.335|44676|done|[正面](SM_House_Machiya_C_front.png) [斜め](SM_House_Machiya_C_oblique.png) [上方](SM_House_Machiya_C_roof.png)|
|SM_House_Machiya_D|machiya_d|8×16.7×6.414|5.814|45116|done|[正面](SM_House_Machiya_D_front.png) [斜め](SM_House_Machiya_D_oblique.png) [上方](SM_House_Machiya_D_roof.png)|
|SM_House_Kura_B|kura_b|8.7×10.3×10.3076|9.7076|46852|done|[正面](SM_House_Kura_B_front.png) [斜め](SM_House_Kura_B_oblique.png) [上方](SM_House_Kura_B_roof.png)|
|SM_House_Banya_B|banya_b|5.6×11.8×6.69745|6.09745|46936|done|[正面](SM_House_Banya_B_front.png) [斜め](SM_House_Banya_B_oblique.png) [上方](SM_House_Banya_B_roof.png)|
|SM_House_Yashiki_B|yashiki_b|19.4×18.6×11.051|10.451|68952|done|[正面](SM_House_Yashiki_B_front.png) [斜め](SM_House_Yashiki_B_oblique.png) [上方](SM_House_Yashiki_B_roof.png)|
|SM_Fill_Mai|tsurugaoka:mai|12.4×8.4×8.78|8.18|54912|done|[正面](SM_Fill_Mai_front.png) [斜め](SM_Fill_Mai_oblique.png) [上方](SM_Fill_Mai_roof.png)|
|SM_Fill_Hall|tsurugaoka:hall|16.4×10.4×10.63|10.03|90512|done|[正面](SM_Fill_Hall_front.png) [斜め](SM_Fill_Hall_oblique.png) [上方](SM_Fill_Hall_roof.png)|
|SM_Fill_Romon|romon|11.4×7.4×13.114|12.514|103016|done|[正面](SM_Fill_Romon_front.png) [斜め](SM_Fill_Romon_oblique.png) [上方](SM_Fill_Romon_roof.png)|
|SM_Fill_Gate|daibutsuden:gate|13.2×7.2×8.922|8.322|43920|done|[正面](SM_Fill_Gate_front.png) [斜め](SM_Fill_Gate_oblique.png) [上方](SM_Fill_Gate_roof.png)|
|SM_Fill_Torii|torii|8.8315×0.8315×7.031|6.431|1700|done|[正面](SM_Fill_Torii_front.png) [斜め](SM_Fill_Torii_oblique.png) [上方](SM_Fill_Torii_roof.png)|
|SM_Fill_Stairs|stairs|10.8×21×8.72143|8.12143|27024|done|[正面](SM_Fill_Stairs_front.png) [斜め](SM_Fill_Stairs_oblique.png) [上方](SM_Fill_Stairs_roof.png)|
|SM_Fill_GreatHall|daibutsuden:hall|47.94×46.42×7.69742|7.09742|9792|done|[正面](SM_Fill_GreatHall_front.png) [斜め](SM_Fill_GreatHall_oblique.png) [上方](SM_Fill_GreatHall_roof.png)|
|SM_Fill_Burnt|toshoji:burnt|22.4×22.4×5.73664|5.13664|25240|done|[正面](SM_Fill_Burnt_front.png) [斜め](SM_Fill_Burnt_oblique.png) [上方](SM_Fill_Burnt_roof.png)|
|SM_Fill_Pier|pier|2.4×14×5.204|4.604|13560|done|[正面](SM_Fill_Pier_front.png) [斜め](SM_Fill_Pier_oblique.png) [上方](SM_Fill_Pier_roof.png)|
|SM_Fill_Rail|rail|0.103×0.103×2.4|1.8|44|done|[正面](SM_Fill_Rail_front.png) [斜め](SM_Fill_Rail_oblique.png) [上方](SM_Fill_Rail_roof.png)|
|SM_Fill_Post|rail:post|0.172×0.172×1.7|1.1|1004|done|[正面](SM_Fill_Post_front.png) [斜め](SM_Fill_Post_oblique.png) [上方](SM_Fill_Post_roof.png)|

全31点で各1メッシュ。幅と奥行の最大誤差は台帳精度で 0%。全 UV0 の最小・最大は [-11.985, -11.605] と [11.985, 11.605]。各モデルの詳細は台帳に記載。
再構築時の不整合辺、孤立点、面積ゼロ、面内の反転、負またはゼロ体積の部材、退化 UV、同方向の共面重複は検出なし。
共面検査は法線を小数4桁、平面距離を小数5桁に丸め、部材間の三角形を分離軸で照合した。仕口で立体同士の差し込みがある。UE の描画でちらつきがないかは未確認。

## 第2回の比較（unreal-night 2.4 造形）

更新前後の13組の FBX を Blender で個別に読み込み、ワールド変換後の全頂点から外接を測定。丸め前の X・Y・Z 各最小値と最大値の差、幅・奥行・全高の差は全点で最大 0 m。オブジェクト名・メッシュ名と原点の変換を照合した。
正面 −Y、1 m 単位、地中 0.6 m、既定の FBX 軸、2 m 周期の UV 投影、モデル別のシードは維持。軸見本を含む対象外7点は台帳行が一致し、FBX 7本と PNG 21枚もバイト単位で一致した。

|更新したモデル|三角形（前）|三角形（後）|増減|
|---|---:|---:|---:|
|SM_House_Kura_A|34,680|36,124|+1,444|
|SM_House_Kura_B|43,380|46,852|+3,472|
|SM_Wall_Fence_A|28,440|16,492|-11,948|
|SM_Gate_Nagayamon|39,604|39,428|-176|
|SM_Gate_Yashiki|19,208|19,032|-176|
|SM_House_Koya_B|43,704|43,728|+24|
|SM_House_Koya_D|36,964|36,988|+24|
|SM_House_Banya_A|41,728|40,588|-1,140|
|SM_House_Banya_B|48,076|46,936|-1,140|
|SM_House_Yashiki_A|60,432|61,560|+1,128|
|SM_House_Yashiki_B|68,040|68,952|+912|
|SM_Jochiji_Sanmon|110,932|111,508|+576|
|SM_Jochiji_Butsuden|158,652|159,804|+1,152|
|合計|733,840|727,992|-5,848|

1. 蔵は長辺を棟とする石置き板葺きの切妻、腰下を土壁、上部を板張りとした。木格子と板戸を用い、shoji、plaster、roof_tile を除いた。扉は漆喰部分の材質を timber に変更。石基壇と扉までの頂点座標は旧版と一致（A 4,716点、B 5,932点）。
2. 塀の低い自然石二段と土壁に板葺きの笠木を設置。スロットは stone、clay、timber、roof_board の4種。
3. 武家門2点から額と留め金を撤去。旧 FBX に対して中央の各96頂点のみ減少し、追加座標なし。山門の額は維持。
4. 小屋 B・D の腕木を東西の軒へ移し、D の剥落壁を 42 mm 後退。
5. 番屋の背面扉に幅 92 mm の目板を追加し、縄は南の開放部に限定。各 FBX の扉手前から北向きに、中心と左右 8 mm の3列、各101高さで光線を飛ばし、各303本とも木部に当たった。UE の照明による漏れは未確認。
6. 屋敷の棟高を保ち、上屋根の立ち上がりを全勾配の高さの 65.5% から 53% に変更。西の蔀を引き戸に替え、西面からも縁側の前に支えがないことを確認。
7. 山門・仏殿の円柱の上下に粽の絞りを設けた。

検査には delegate_blender の blender_run で build_kit.py の --inspect と --only を使用し、最後に verify_kit.py を実行。全20点・60画像が合格。上表の各モデルは代表画角を目視した。共面検査は上記の同方向面が対象で、部材同士の立体交差は含まない。
共通検査は npm test（2,732件合格、73件スキップ）と npm run check が成功。npm run smoke はローカル待受が EPERM で開始できず、別途通信なしで同じ経路をハンドラーに渡す検査が成功。UE・UBT・エディタは未実行。

### 変更ファイル一覧（リポジトリ相対）

~~~text
Unreal/Studio/blender/kit_houses.py
Unreal/Studio/blender/kit_joinery.py
Unreal/Studio/blender/kit_temples.py
Unreal/Assets/Authored/kit/kit_manifest.json
Unreal/Evidence/kit_previews/verification.md
Unreal/Assets/Authored/kit/fbx/SM_House_Kura_A.fbx
Unreal/Evidence/kit_previews/SM_House_Kura_A_front.png
Unreal/Evidence/kit_previews/SM_House_Kura_A_oblique.png
Unreal/Evidence/kit_previews/SM_House_Kura_A_roof.png
Unreal/Assets/Authored/kit/fbx/SM_House_Kura_B.fbx
Unreal/Evidence/kit_previews/SM_House_Kura_B_front.png
Unreal/Evidence/kit_previews/SM_House_Kura_B_oblique.png
Unreal/Evidence/kit_previews/SM_House_Kura_B_roof.png
Unreal/Assets/Authored/kit/fbx/SM_Wall_Fence_A.fbx
Unreal/Evidence/kit_previews/SM_Wall_Fence_A_front.png
Unreal/Evidence/kit_previews/SM_Wall_Fence_A_oblique.png
Unreal/Evidence/kit_previews/SM_Wall_Fence_A_roof.png
Unreal/Assets/Authored/kit/fbx/SM_Gate_Nagayamon.fbx
Unreal/Evidence/kit_previews/SM_Gate_Nagayamon_front.png
Unreal/Evidence/kit_previews/SM_Gate_Nagayamon_oblique.png
Unreal/Evidence/kit_previews/SM_Gate_Nagayamon_roof.png
Unreal/Assets/Authored/kit/fbx/SM_Gate_Yashiki.fbx
Unreal/Evidence/kit_previews/SM_Gate_Yashiki_front.png
Unreal/Evidence/kit_previews/SM_Gate_Yashiki_oblique.png
Unreal/Evidence/kit_previews/SM_Gate_Yashiki_roof.png
Unreal/Assets/Authored/kit/fbx/SM_House_Koya_B.fbx
Unreal/Evidence/kit_previews/SM_House_Koya_B_front.png
Unreal/Evidence/kit_previews/SM_House_Koya_B_oblique.png
Unreal/Evidence/kit_previews/SM_House_Koya_B_roof.png
Unreal/Assets/Authored/kit/fbx/SM_House_Koya_D.fbx
Unreal/Evidence/kit_previews/SM_House_Koya_D_front.png
Unreal/Evidence/kit_previews/SM_House_Koya_D_oblique.png
Unreal/Evidence/kit_previews/SM_House_Koya_D_roof.png
Unreal/Assets/Authored/kit/fbx/SM_House_Banya_A.fbx
Unreal/Evidence/kit_previews/SM_House_Banya_A_front.png
Unreal/Evidence/kit_previews/SM_House_Banya_A_oblique.png
Unreal/Evidence/kit_previews/SM_House_Banya_A_roof.png
Unreal/Assets/Authored/kit/fbx/SM_House_Banya_B.fbx
Unreal/Evidence/kit_previews/SM_House_Banya_B_front.png
Unreal/Evidence/kit_previews/SM_House_Banya_B_oblique.png
Unreal/Evidence/kit_previews/SM_House_Banya_B_roof.png
Unreal/Assets/Authored/kit/fbx/SM_House_Yashiki_A.fbx
Unreal/Evidence/kit_previews/SM_House_Yashiki_A_front.png
Unreal/Evidence/kit_previews/SM_House_Yashiki_A_oblique.png
Unreal/Evidence/kit_previews/SM_House_Yashiki_A_roof.png
Unreal/Assets/Authored/kit/fbx/SM_House_Yashiki_B.fbx
Unreal/Evidence/kit_previews/SM_House_Yashiki_B_front.png
Unreal/Evidence/kit_previews/SM_House_Yashiki_B_oblique.png
Unreal/Evidence/kit_previews/SM_House_Yashiki_B_roof.png
Unreal/Assets/Authored/kit/fbx/SM_Jochiji_Sanmon.fbx
Unreal/Evidence/kit_previews/SM_Jochiji_Sanmon_front.png
Unreal/Evidence/kit_previews/SM_Jochiji_Sanmon_oblique.png
Unreal/Evidence/kit_previews/SM_Jochiji_Sanmon_roof.png
Unreal/Assets/Authored/kit/fbx/SM_Jochiji_Butsuden.fbx
Unreal/Evidence/kit_previews/SM_Jochiji_Butsuden_front.png
Unreal/Evidence/kit_previews/SM_Jochiji_Butsuden_oblique.png
Unreal/Evidence/kit_previews/SM_Jochiji_Butsuden_roof.png
~~~
