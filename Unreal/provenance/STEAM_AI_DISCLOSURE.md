# Steamworks AI コンテンツ申告の下書き（UE 版『残火の鎌倉』）

## 結論（フォームの選択）

- **Pre-Generated（事前生成された AI コンテンツ）**：**はい（Yes）**。出荷物に含まれる人物 3D モデル・テクスチャ（および要確認の一部人物モーション）が該当する。
- **Live-Generated（実行時に AI が生成するコンテンツ）**：**いいえ（No）**。ゲーム実行中の LLM・画像・音声生成は一切行わない。

## Steamworks 申告欄へそのまま写せる説明文（日本語・英語）

### 日本語版（確認・日本語説明用）

> 本作では、開発段階の事前生成コンテンツ（Pre-Generated）として以下の素材に AI 生成ツールを使用しています。ゲーム実行時の AI 生成（Live-Generated）は行いません。
>
> - **3D 人物モデルおよびテクスチャ**（OpenAI の画像生成で作成した参考画像を基に、Meshy AI の有料プランで生成。骨入れは Meshy の自動処理で、Blender で UE 用に書き出し）：主人公（榊三郎景継）および NPC（峠の年寄り、逃げ遅れた女、荷を負った男など）のキャラクター外観に使用しています。序幕「炎の夜」（燃える鎌倉・浄智寺周辺の脱出場面）の探索・会話シーンに登場します。
> - **一部の人物モーション**（※要確認：Meshy Text to Motion を含む場合のみ記載）：人物の待機・歩行・会話等の動きの一部に使用しています。なお走行モーションの一部は CMU モーションキャプチャ（非 AI）を使用しています。
>
> 建物（自作 Blender 手続き生成）、地形の質感・草木（Poly Haven CC0）、炎・煙・海（UE マテリアル自作）、物語・台詞（作者執筆）は AI 生成ではありません。

### English Version (for Steamworks Store Disclosure)

> This game uses pre-generated AI content created during development. It does not use any live/runtime AI generation while playing.
>
> - **3D Character Models & Textures** (generated with Meshy AI under a paid plan from reference images created with OpenAI image generation; rigged by Meshy's automatic rigging and exported for Unreal Engine via Blender): Used for the protagonist (Kagetsugu Sakaki) and NPCs (such as the Pass Elder, Stranded Woman, and Porter) appearing in exploration and dialogue scenes in the prologue "Night of Flames" (Kamakura / Jochiji escape sequence).
> - **Selected Character Animations** (*remove or refine after audit if only non-AI library clips are used*): Some idle, walk, and gesture animations retargeted via Meshy tools (running locomotion includes non-AI CMU Motion Capture data).
>
> Architecture kits (procedurally authored in Blender), terrain textures and foliage (Poly Haven CC0), fire/smoke/sea shaders, and story/dialogue are not AI-generated.

## 該当アセットの根拠（台帳との対応）

- **序幕で使用中（出荷の決定ではない）**：`char_web_hero`、`char_web_villager_f`、`char_web_villager_m`（3 体。`provenance/meshy-v19.json` に有料 Pro 契約・`published=0` 確認記録あり）。
- **主人公の動きの置き換え（2026-12-21）**：歩き・ジョグ・走り・屈み歩き・刀の構えと斬り・受けは、CMU のモーションキャプチャ（非 AI）から作り直して取り込んだ。待機は同日に CMU の腕の姿を材料にした手続き生成の `Idle_Calm` へ置き換えた。主人公で Meshy 由来のまま残る動きは、転がり（`Roll_Dodge`）・会話の立ち姿（`Stand_and_Chat` 等）。村人・仲間・敵の動きは旧版のまま。上のモーション段落は、この残りが出荷に入るかで書き直す。
- **出荷可否が未定**：Web 版残り 4 体（`child`/`soldier`/`officer`/`archer`）、Meshy 1127 由来 7 体（`tokiyuki` ほか）、および Meshy 動作系クリップ（`Unreal/provenance/asset_ledger.json` 参照）。出荷範囲が確定したら上記説明文の登場人物・モーション記載を更新する。

## 本人への確認（提出前に人が判断すること）

- **年齢区分（コンテンツ調査票）の描写範囲**：序幕 `story_prologue.json` には「燃える鎌倉」「幕府滅亡の攻防」「足を痛めた避難民」の描写と煙・炎がある。さらに Web 版にあった刀の戦闘・朱色の流血飛沫・とどめ／闇討ちを UE 出荷版へ入れるかで、暴力・流血の回答が変わる。
- **権利非侵害・出力ガードレール欄の根拠**：Steamworks は「違法・権利侵害コンテンツを含まないこと」の申告を求める。① `meshy-v19.json` の OpenAI 参考画像はプロンプト未記録（他者著作物を入力していない旨の本人確認が必要）、② `characters_meshy_1127.json` の 7 体を出荷するなら `published=0` と入力画像出所の確認が必須、③ Live-Generated は「いいえ」なので実行時ガードレール欄は該当なしとなる想定でよいか。
- **Meshy 動作クリップの AI 該当切り分け**：`anim_web_meshy_*` と `anim_1127_*` のうち、AI 生成（Text to Motion）に該当するクリップが出荷に残るかを元の取得キャッシュで確認し、残らないなら上記モーション段落を削除する。
- **コード・企画・文章の AI 補助**：Valve の定義（2026-12-21 に委任先が公式ページで確認）は、事前生成を「開発中に AI ツールで作られ、ゲームに含まれてプレイヤーが消費するコンテンツ」としている。製品に入らないコード補助や参考画像は定義の外と解釈できるが、明文の免除は確認できなかった（「2026 年に明確化された」という記述も見つからず）。提出直前に最新の文面で確かめる。
- **未実装の音声・ストアアート**：現時点で UE Content に音声・カスタムフォント・ストア用キーアートはない。今後 AI 音声や AI キーアートを追加する場合は、本下書きと `asset_ledger.json` を必ず更新する。
