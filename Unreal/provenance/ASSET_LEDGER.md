# 素材台帳（UE 版『残火の鎌倉』・2026-12-21 時点）

## 結論と方針違反の確認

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
| 人物3D（Web版由来・Meshy Pro 10/27） | 7 | Meshy API Pro＋OpenAI参考画 | Meshy 有料（商用可） | **はい** | 不要 | 3 はい／4 不明 | **3 確認済／4 要確認** | `Unreal/provenance/characters_web_dist.json`, `provenance/meshy-v19.json`, `NOTICE.md` |
| 人物動作（CMU モーションキャプチャ） | 2 | CMU Mocap（7体×2種=14本） | ゲーム同梱可・単体転売不可 | いいえ | **必要（CMU謝辞）** | はい | 確認済み | `Unreal/provenance/characters_web_dist.json`, `NOTICE.md`, `Unreal/Evidence/tmp/import_characters_result.json` |
| 人物動作（主人公の CMU 作り直し・2026-12-21） | 2 | CMU Mocap 07_07・02_03・09_08（歩き・ジョグ・走り・屈み歩き）と 02_07（刀の構え・斬り2種・受け）、待機の腕は 07_07 の一コマ。出所の試行番号を記録済み | ゲーム同梱可・単体転売不可 | いいえ | **必要（CMU謝辞）** | はい | 確認済み | `Unreal/provenance/motion/*.json`, `tools/blender/cmu_to_hero.py`, `tools/blender/cmu_sword_to_hero.py` |
| 自作の小道具（Blender 手続き生成） | 1 | 刀 `SM_Katana`（外部素材なし） | 作者帰属（商用可） | いいえ | 不要 | はい | 確認済み | `Unreal/Assets/Authored/props/katana_manifest.json`, `Unreal/Studio/blender/katana.py` |
| 自作の小道具（Blender 手続き生成） | 1 | 鞘 `SM_Saya`（外部素材なし） | 作者帰属（商用可） | いいえ | 不要 | はい | 確認済み | `Unreal/Assets/Authored/props/saya_manifest.json`, `Unreal/Studio/blender/saya.py` |
| 人物動作（Web版由来・Meshy動作系） | 7 | Meshy 動作庫／Text to Motion | 不明（未確認） | 不明 | 不明 | 3 はい／4 不明 | **要確認** | `Unreal/provenance/characters_web_dist.json`, `NOTICE.md`, `tools/measure-clip-provenance.mjs` |
| 人物3D（Meshy 1127由来） | 7 | Meshy API（2026-11-27） | 有料契約と記載・証跡外置 | **はい** | 不明 | 不明 | **要確認** | `Unreal/provenance/characters_meshy_1127.json`, `Unreal/Scripts/Blender/README.md` |
| 人物動作（Meshy 1127由来） | 7 | 外部 `animate_v3`（出所未記録） | 不明 | 不明 | 不明 | 不明 | **要確認** | `Unreal/provenance/characters_meshy_1127.json`, `Unreal/Scripts/Blender/README.md` |
| 地形・地図データ（外部 `KZ_WORLDS_DIR`） | 3 | 国土地理院の標高タイル（DEM5A・z15）を加工した高さ・色・8層マスク | 国土地理院コンテンツ利用規約（PDL1.0・商用可） | いいえ（手続き計算） | **必要**（出典と加工の明示） | はい | 確認済み（2026-12-21） | `Unreal/Generated/kamakura-escape/manifest.json`, `Unreal/Studio/README.md` |
| UE 付属素材（`Engine/Content` 等） | 2 | UE 5.8 付属（基本形・雲・既定フォント） | 不明（AI未閲覧） | 不明 | 不明 | 不明 | **要確認** | `Unreal/Scripts/Editor/build_s1.py`, `build_fx.py`, `build_collision.py`, `Unreal/Zanka/Source/Zanka/Private/Ui/ZankaWidgets.h` |

鞘 `SM_Saya` 追記後の集計は 19 グループ・148 件（確認済み 121 件、要確認 27 件）。

## 要確認 27 件の中身と確かめ方

解決済み（2026-12-21）: 地形・地図データ 3 件。標高・広域色・8 層マスクは、国土地理院の標高タイル（DEM5A・z15）を加工したもので、OpenStreetMap は使っていない。公式の地理院タイル一覧で、この標高タイルは「基本測量成果以外で出典の記載のみで利用可能なもの」に入っている。国土地理院コンテンツ利用規約（PDL1.0）が適用され、商用利用も可能。要るのは出典と、加工したことの明示（記載例「地理院タイル（標高タイル（基盤地図情報数値標高モデル））を加工して作成」）。2026-11 の「測量法が未確認なので加工データは公開しない」という判断は、この確認で解けた。クレジット画面へ入れること。

1. **Web 版由来の Meshy 動作系（7 件・うち 3 件は序幕で使用）**：`Alert`・`Samurai_Walk`・`Casual_Walk` 等は作者の別作品キャッシュ由来。`NOTICE.md` と `tools/measure-clip-provenance.mjs` で未確認扱い。元の取得ログから「契約種別（有料/無料）」と「AI 生成（Text to Motion）か動作ライブラリか」を切り分ける。
2. **Meshy 1127 人物 3D（7 件）と動作（7 件）**：`characters_meshy_1127.json` に「有料契約中の生成（2026-11-27）」と `meshy_task_id` はあるが、`published=0` 確認・入力画像の出所・`animate_v3` 動作の取得元がリポジトリ外（`~/Projects/kamakura-w2c/meshy-1127/`）。出荷に含めるなら同フォルダの記録を本リポジトリへ移し、不要なら Content から除外する。
3. **Web 版人物 3D の未配置 4 体（`child`/`soldier`/`officer`/`archer`）**：権利は `provenance/meshy-v19.json` で確認済み（有料 Pro・`published=0`）だが、序幕では未スポーン。今後の章で出荷するか、序幕単体ならクック対象から外すかを決める。
4. **UE 付属素材（`Engine/Content` 2 件・AI 未閲覧）**：Epic 利用許諾 6(e) に従い中身は読んでいない。本リポジトリのスクリプトは `/Engine/BasicShapes/{Plane,Sphere,Cylinder}`・`/Engine/EngineSky/VolumetricClouds/m_SimpleVolumetricCloud_Inst`、UI は `FCoreStyle::GetDefaultFontStyle` を参照している。

## 人が行う `Engine/Content` と出荷物の確認手順

1. **Reference Viewer で参照元を確認**：UE エディタで `/Game/Zanka/Maps/Kamakura_Escape` を右クリック→「Reference Viewer」を開き、フィルタで `/Engine/` 参照を一覧化する。
2. **Size Map とクック設定を確認**：同じマップの「Size Map」および Project Settings の Packaging（`MapsToCook`・`DirectoriesToAlwaysCook`）を開き、`LightLab`・`SM_Test_Axis`・`Tests/`・未出荷キャラが入らない設定にする。
3. **パッケージ出力の同梱物を検査**：Shipping パッケージを作成し、クックログ（`Cook-*.txt`）で `/Engine/` 素材と UI フォント（Roboto/Noto 等のライセンス表記要否、Win/Mac 日本語表示）を確認する。
4. **CMU 謝辞をゲーム内へ反映**：`NOTICE.md` の CMU 謝辞 2 文（`mocap.cs.cmu.edu` と `NSF EIA-0196217`）をゲーム内クレジットと同梱ライセンス文書へ入れる。
5. **再検査**：確定した値を `asset_ledger.json` へ反映し、`python3 Unreal/provenance/check_ledger.py` が終了コード 0 になることを確認する。
