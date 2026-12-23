# 素材台帳（UE 版『残火の鎌倉』）

2026-12-23 の[歩く町の人と兵](#歩く町の人と兵)までに、28グループ256件を登録した。確認済みは220件、出荷前に確認が必要なものは36件。

## 2026-12-21 時点の集計と方針違反の確認

- **方針違反の疑い（有料素材・Fab・Megascans・Epic ログイン必須・CC BY-SA/GPL）：0 件。** 現行 Content（`.uasset` 695 件・`.umap`/`.json` 3 件）に該当素材の混入はない。
- **台帳規模：19 グループ・全 147 件**（確認済み 120 件／要確認 27 件。2026-12-21 の追加分を含む）。1 素材ごとの完全版は `Unreal/provenance/asset_ledger.json`、整合検査は `Unreal/provenance/check_ledger.py`。
- **出荷前の必須対応**：① クレジット画面に入れる文（CMU の謝辞 2 文、地形の出典「地理院タイル（標高タイル（基盤地図情報数値標高モデル））を加工して作成」、UE の表記 2 文）、② 要確認 27 件の解消、③ 未出荷アセット（実験マップ・未配置人物等）のパッケージ除外設定、④ 有料配布の前に Epic の Release Form を提出。製品ごとの世界総収入が累計 US$1,000,000 を超えた分に 5% のロイヤリティ。④と UE の表記文は委任先が公式の EULA を読んだ結果で、親は未検証（ページが JS 描画で自動取得できない）。出荷前に人が原文を確かめる。

## 素材グループ別の一覧（19 グループ・147 件）

| グループ | 点数 | 出所 | 権利 | AI 生成か | 表示義務 | 出荷に入るか | 状態 | 根拠のファイル |
| --- | ---: | --- | --- | --- | --- | --- | --- | --- |
| Poly Haven 地面質感（地形8層使用） | 8 | Poly Haven | CC0-1.0（商用可） | いいえ | 不要 | はい | 確認済み | `Unreal/provenance/polyhaven_ledger.json`, `Unreal/Assets/polyhaven_manifest.json`, `Unreal/Scripts/Editor/build_landscape_material.py` |
| Poly Haven 建物質感（キット10種使用） | 10 | Poly Haven | CC0-1.0（商用可） | いいえ | 不要 | はい | 確認済み | `Unreal/provenance/polyhaven_ledger.json`, `Unreal/Assets/polyhaven_manifest.json`, `Unreal/Scripts/Editor/import_kit.py` |
| Poly Haven その他質感（取込済・未参照） | 17 | Poly Haven | CC0-1.0（商用可） | いいえ | 不要 | いいえ | 確認済み | `Unreal/provenance/polyhaven_ledger.json`, `Unreal/Assets/polyhaven_manifest.json` |
| Poly Haven 植物3D（レベル配置済） | 8 | Poly Haven | CC0-1.0（商用可） | いいえ | 不要 | はい | 確認済み | `Unreal/provenance/polyhaven_ledger.json`, `Unreal/Scripts/Editor/build_s1.py`, `Unreal/Evidence/tmp/audit_perf_content.json` |
| Poly Haven 植物・岩3D（未配置・未取込） | 10 | Poly Haven | CC0-1.0（商用可） | いいえ | 不要 | いいえ | 確認済み | `Unreal/provenance/polyhaven_ledger.json`, `Unreal/Assets/polyhaven_manifest.json`（`pine_tree_01` は未取込） |
| 建物キット（自作・手続き生成） | 20 | Blender 手続き自作 | 作者帰属（商用可） | いいえ | 不要 | 19 はい／1 いいえ | 確認済み | `Unreal/Assets/Authored/kit/kit_manifest.json`, `Unreal/Studio/blender/README.md`（`SM_Test_Axis` は検証用） |
| 自作手続きテクスチャ（波法線・煙ノイズ） | 3 | Python 手続き自作 | 作者帰属（商用可） | いいえ | 不要 | 1 はい／2 いいえ | 確認済み | `Unreal/Tools/gen_sea_normal.py`, `Unreal/Scripts/Editor/build_fx.py` |
| 自作材質・草設定・物語・検証資産 | 14 | UE スクリプト／作者執筆 | 作者帰属（商用可） | いいえ | 不要 | 11 はい／3 いいえ | 確認済み | `Unreal/Scripts/Editor/build_*.py`, `Unreal/Studio/export-story.mjs`, `LICENSE-ASSETS.md` |
| 人物3D（Web版由来・Meshy Pro 10/27） | 7 | Meshy API Pro＋OpenAI参考画 | Meshy 有料（商用可） | **はい** | 不要 | 4 はい／3 不明 | **3 確認済／4 要確認** | `Unreal/provenance/characters_web_dist.json`, `provenance/meshy-v19.json`, `NOTICE.md` |
| 人物動作（CMU モーションキャプチャ） | 2 | CMU Mocap（7体×2種=14本） | ゲーム同梱可・単体転売不可 | いいえ | **必要（CMU謝辞）** | はい | 確認済み | `Unreal/provenance/characters_web_dist.json`, `NOTICE.md`, `Unreal/Evidence/tmp/import_characters_result.json` |
| 人物動作（主人公の CMU 作り直し・2026-12-21） | 2 | CMU Mocap 07_07・02_03・09_08（歩き・ジョグ・走り・屈み歩き）と 02_07（刀の構え・斬り2種・受け）、待機の腕は 07_07 の一コマ。出所の試行番号を記録済み | ゲーム同梱可・単体転売不可 | いいえ | **必要（CMU謝辞）** | はい | 確認済み | `Unreal/provenance/motion/*.json`, `tools/blender/cmu_to_hero.py`, `tools/blender/cmu_sword_to_hero.py` |
| 自作の小道具（Blender 手続き生成） | 1 | 刀 `SM_Katana`（外部素材なし） | 作者帰属（商用可） | いいえ | 不要 | はい | 確認済み | `Unreal/Assets/Authored/props/katana_manifest.json`, `Unreal/Studio/blender/katana.py` |
| 自作の小道具（Blender 手続き生成） | 1 | 鞘 `SM_Saya`（外部素材なし） | 作者帰属（商用可） | いいえ | 不要 | はい | 確認済み | `Unreal/Assets/Authored/props/saya_manifest.json`, `Unreal/Studio/blender/saya.py` |
| 人物動作（Web版由来・Meshy動作系） | 7 | Meshy 動作庫／Text to Motion | 不明（未確認） | 不明 | 不明 | 3 はい／4 不明 | **要確認** | `Unreal/provenance/characters_web_dist.json`, `NOTICE.md`, `tools/measure-clip-provenance.mjs` |
| 人物3D（Meshy 1127由来） | 7 | Meshy API（2026-11-27） | 有料契約と記載・証跡外置 | **はい** | 不明 | 1 はい／6 不明 | **要確認** | `Unreal/provenance/characters_meshy_1127.json`, `Unreal/Scripts/Blender/README.md` |
| 人物動作（Meshy 1127由来） | 7 | 外部 `animate_v3`（出所未記録） | 不明 | 不明 | 不明 | 1 はい／6 不明 | **要確認** | `Unreal/provenance/characters_meshy_1127.json`, `Unreal/Scripts/Blender/README.md` |
| 地形・地図データ（外部 `KZ_WORLDS_DIR`） | 3 | 国土地理院の標高タイル（DEM5A・z15）を加工した高さ・色・8層マスク | 国土地理院コンテンツ利用規約（PDL1.0・商用可） | いいえ（手続き計算） | **必要**（出典と加工の明示） | はい | 確認済み（2026-12-21） | `Unreal/Generated/kamakura-escape/manifest.json`, `Unreal/Studio/README.md` |
| UE 付属素材（`Engine/Content` 等） | 2 | UE 5.8 付属（基本形・雲・既定フォント） | 不明（AI未閲覧） | 不明 | 不明 | 不明 | **要確認** | `Unreal/Scripts/Editor/build_s1.py`, `build_fx.py`, `build_collision.py`, `Unreal/Zanka/Source/Zanka/Private/Ui/ZankaWidgets.h` |

鞘 `SM_Saya` 追記後の集計は 19 グループ・148 件（確認済み 121 件、要確認 27 件）。

### 2026-12-22 の追加（体の載せ替え）

| グループ | 点数 | 出所 | 権利 | AI 生成か | 表示義務 | 出荷に入るか | 状態 | 根拠のファイル |
| --- | ---: | --- | --- | --- | --- | --- | --- | --- |
| 人物動作（Quaternius Universal Animation Library） | 4 | Quaternius（配布元の無料版 2 包み・各 43 本） | CC0-1.0（商用可） | いいえ | 不要 | 2 はい（写し替えた分）／2 いいえ（取り込んだ元） | 確認済み | `Unreal/provenance/quaternius_ual.json`, `Unreal/Scripts/Editor/retarget_to_manny.py` |
| UE 標準の人型（Mannequins・エンジン付属） | 1 | UE 5.9 の雛形に付属 | Unreal Engine EULA（UE の製品の一部としてだけ配布できる） | いいえ | **必要**（UE の表記） | はい | 要確認（出荷前に原文を人が確かめる） | `Unreal/provenance/PUBLISH_CHECK.md` |
| Poly Haven 人物の布（標準の体） | 1 | Poly Haven（`rough_linen`） | CC0-1.0（商用可） | いいえ | 不要 | はい | 確認済み | `Unreal/provenance/polyhaven_ledger.json`, `Unreal/Scripts/Editor/build_manny_look.py` |
| 自作材質・草設定・物語・検証資産（追加 5） | 5 | UE スクリプト | 作者帰属（比べ用の動きは元の動きの条件） | いいえ | 不要 | 2 はい／3 いいえ | 確認済み | `Unreal/Scripts/Editor/build_manny_look.py`, `preview_anims.py`, `retarget_to_manny.py` |

追記後の集計は 22 グループ・159 件（確認済み 131 件、要確認 28 件）。標準の人型は `Content/`（Git の外）に置くだけで、公開リポジトリには入れない。

### 2026-12-22 の追加（序幕の地図・第1段）

| グループ | 点数 | 出所 | 権利 | AI 生成か | 表示義務 | 出荷に入るか | 状態 | 根拠のファイル |
| --- | ---: | --- | --- | --- | --- | --- | --- | --- |
| 建物キット | 11 | 寺社8型、桟橋、柵の杭と横木 | 作者帰属 | いいえ | 不要 | はい | 確認済み | `Studio/blender/kit_fill.py`、`Assets/Authored/kit/kit_manifest.json` |
| 大仏・舟 | 3 | Meshy 1127 の `daibutsu`、`kobune`、`hobune` と各質感 | 生成時の契約証跡は別保管 | はい | 不明 | はい | 要確認 | `Studio/blender/build_fill_meshes.py`、`Scripts/Editor/import_fill.py` |
| 地形・地図 | 3 | 滑川と切通の岩壁2面 | 地形データと同じ | いいえ | 出典・加工の明示 | はい | 確認済み | `Tools/map_fill.py`、`Studio/blender/build_fill_meshes.py` |
| 自作材質・植生の除外範囲 | 8 | 障子3色、焼けた柱、朱塗り、岩肌、流水、草のマスク | 作者帰属 | いいえ | 不要 | はい | 確認済み | `Scripts/Editor/import_fill.py` |

Poly Haven の `rock_face`、`boulder_01`、`rock_moss_set_01`、`rock_moss_set_02` は登録済みの CC0 素材を再利用した。
Meshy の3点は `asset_ledger.json` に生成番号と元の GLB の SHA-256 を記録した。出荷前に契約、公開設定と入力画像の権利を確かめる。

### 序幕の第2段・第3段

第2段で47件を追加した。いずれも手続き生成で、生成AIは使っていない。

| 追加した素材 | 件数 | 出所と表示条件 | 生成・取込の記録 |
| --- | ---: | --- | --- |
| 柵、庭の小物、草花5種、白波の面など | 23 | Blenderで自作。表示不要 | `Studio/blender/kit_dress.py`、`Studio/blender/build_dress_meshes.py` |
| 橋2本、段葛の土手、滑川の岸 | 4 | 地図の断面と標高を加工。地形と同じ出典・加工の明示が必要 | `Tools/map_dress.py`、`Studio/blender/build_dress_meshes.py` |
| 材質19点と草を除く範囲の画像 | 20 | 自作。下記のCC0素材も使用。表示不要 | `Scripts/Editor/import_dress.py` |

若宮大路の松には、頂点数の多い `pine_tree_01` に代えて `fir_tree_01` の3型を使った。土手の草は `grass_medium_02`、瀬の岩は `rock_moss_set_02`。質感には `farm_soil`、`leafy_grass`、`brown_mud_leaves_01`、`rough_linen` を使った。いずれも取得済みのPoly Haven素材（CC0）。鳥居と浜の小舟は第1段の資産を使い、小舟の契約確認は引き継ぐ。

第3段の自作分は粒子用の板、窓の発光面、鳥と蜻蛉、材質の4件にまとめた。人物の9姿勢と近景用の4型は、`Tools/map_life.py` に従って元の人物と動作の両方に紐づけた。子供と荷運び役も使用するため、出荷前にMeshyの記録とCMUの謝辞を確認する。

## 標準の骨へ付け直した体

2026-12-22 に、主人公（`char_web_hero`）と兵（`char_web_soldier`）の体を、標準の人型の骨へ付け直した。形と質感はどちらも Meshy の有料契約で作った物で、骨の重みだけを UE 付属の標準の人型から写した。手順は `Scripts/Editor/build_outfit.py`。兵は序幕と稽古場の敵として出荷に入るので、出荷の有無が未定だった点は決着した。残る確認は標準の人型の項と同じで、EULA の該当の条と表記を人が原文で確かめる。

## ほかの 7 枚の地図

2026-12-22 に 13 件を足した。1 枚ごとの資産は同じ手順で作るので、地図ごとには分けていない。

| 追加した素材 | 件数 | 出所と表示条件 |
| --- | ---: | --- |
| 7 枚の地形・地面の色・川と湖・岸・岩壁・橋・遠景 | 1 | 序幕と同じ標高データを加工。出典と加工の明示が必要 |
| 陣の小物と田の部材・材質 | 2 | 通し版の形の関数と Blender で自作。表示不要 |
| 昼用の木の写し、背景を抜いた草の絵 | 2 | Poly Haven（CC0）。表示不要 |
| 地図の切り替え、昼の雀と葉、兵と馬、光を通す草花の材質 | 4 | 自作。表示不要 |
| 荷馬・軍馬・騎馬武者 | 3 | Meshy 1127。**要確認** |
| 諏訪の湖の小舟 | 1 | 序幕の小舟と同じ形。元の確認を引き継ぐ |

兵は、登録済みの 3 体（`soldier`・`archer`・`naginata_hei`）の姿勢を固めた写しなので、元の項目へ紐づけた。`archer` と `naginata_hei` も出荷に入る。

馬は `provenance/troops.json` に作り方を残した。出荷の前に確かめるのは、生成時の契約、公開設定、入力画像の出所と、馬の動きの元（記録では Quaternius の馬）の条件。

## 隠れ谷

2026-12-22 に 3 件を足した。どれも自作か Poly Haven（CC0）で、出典の表示は要らない。地形は通し版の関数から計算するので、ほかの地図と違い、標高タイルは使っていない。

## 歩く町の人と兵

2026-12-23 に、自作の材質とデータの 2 件を足した。新しい人物や動きは生成していない。体と動きは、登録済みの人物と動きから作ったので、元の項目へ紐づけた。

- 体は、元の形に遠くで使う軽い段階を足した物。兵には、置き物の頃と同じ武器・笠・蓑を付けた。
- 動きは、元の動きの写し。武器を持つ腕と、座ったまま向ける顔だけを、自作のスクリプトで直した。

**出所と条件が未確認の動きが、これで出荷に入る。** 子・兵・弓の兵・薙刀の兵の動きは、これまで静止した姿勢か、使っていない物だった。要確認の件数は 36 件のまま変わらないが、売り出す前に記録をそろえるか、動きを差し替えるかを決める必要がある。

## 2026-12-21 時点の要確認 27 件と確かめ方

解決済み（2026-12-21）: 地形・地図データ 3 件。標高・広域色・8 層マスクは、国土地理院の標高タイル（DEM5A・z15）を加工したもので、OpenStreetMap は使っていない。公式の地理院タイル一覧で、この標高タイルは「基本測量成果以外で出典の記載のみで利用可能なもの」に入っている。国土地理院コンテンツ利用規約（PDL1.0）が適用され、商用利用も可能。要るのは出典と、加工したことの明示（記載例「地理院タイル（標高タイル（基盤地図情報数値標高モデル））を加工して作成」）。2026-11 の「測量法が未確認なので加工データは公開しない」という判断は、この確認で解けた。クレジット画面へ入れること。

1. **Web 版由来の Meshy 動作系（7 件・うち 3 件は序幕で使用）**：`Alert`・`Samurai_Walk`・`Casual_Walk` 等は作者の別作品キャッシュ由来。`NOTICE.md` と `tools/measure-clip-provenance.mjs` で未確認扱い。元の取得ログから「契約種別（有料/無料）」と「AI 生成（Text to Motion）か動作ライブラリか」を切り分ける。
2. **Meshy 1127 人物 3D（7 件）と動作（7 件）**：`characters_meshy_1127.json` に「有料契約中の生成（2026-11-27）」と `meshy_task_id` はあるが、`published=0` 確認・入力画像の出所・`animate_v3` 動作の取得元がリポジトリ外（`~/Projects/kamakura-w2c/meshy-1127/`）。荷運び役（`nibakobi`）は第3段で歩く姿勢の写し（`SM_Life_Pack` 系）を序幕の地図に置いたので、出荷に含まれる。出荷の前に同フォルダの記録を本リポジトリへ移す。移せない物は地図と Content から外す。
3. **Web 版人物 3D の未配置 3 体（`soldier`/`officer`/`archer`）と、置いた 1 体（`child`）**：権利は `provenance/meshy-v19.json` で確認済み（有料 Pro・`published=0`）。`child` は 2026-12-22 の第3段で、走る姿勢を写したメッシュ（`SM_Life_Child` 系）として序幕の地図に置いたので、出荷に含まれる。`soldier` は 2026-12-22 に標準の骨へ付け直し、敵として使う。残る 2 体（`officer`・`archer`）は序幕では未スポーン。今後の章で出荷するか、序幕単体ならクック対象から外すかを決める。
4. **UE 付属素材（`Engine/Content` 2 件・AI 未閲覧）**：Epic 利用許諾 6(e) に従い中身は読んでいない。本リポジトリのスクリプトは `/Engine/BasicShapes/{Plane,Sphere,Cylinder}`・`/Engine/EngineSky/VolumetricClouds/m_SimpleVolumetricCloud_Inst`、UI は `FCoreStyle::GetDefaultFontStyle` を参照している。

## 人が行う `Engine/Content` と出荷物の確認手順

1. **Reference Viewer で参照元を確認**：UE エディタで `/Game/Zanka/Maps/Kamakura_Escape` を右クリック→「Reference Viewer」を開き、フィルタで `/Engine/` 参照を一覧化する。
2. **Size Map とクック設定を確認**：同じマップの「Size Map」および Project Settings の Packaging（`MapsToCook`・`DirectoriesToAlwaysCook`）を開き、`LightLab`・`SM_Test_Axis`・`Tests/`・未出荷キャラが入らない設定にする。
3. **パッケージ出力の同梱物を検査**：Shipping パッケージを作成し、クックログ（`Cook-*.txt`）で `/Engine/` 素材と UI フォント（Roboto/Noto 等のライセンス表記要否、Win/Mac 日本語表示）を確認する。
4. **CMU 謝辞をゲーム内へ反映**：`NOTICE.md` の CMU 謝辞 2 文（`mocap.cs.cmu.edu` と `NSF EIA-0196217`）をゲーム内クレジットと同梱ライセンス文書へ入れる。
5. **再検査**：確定した値を `asset_ledger.json` へ反映し、`python3 Unreal/provenance/check_ledger.py` が終了コード 0 になることを確認する。
