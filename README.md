# 残火の鎌倉 — 隠れ谷の灯

1333年、鎌倉幕府が滅んだあと。信濃の隠れ谷で、旧臣の侍が、里を襲う追手と戦い、仲間とともに廃寺へ帰る。
ブラウザだけで遊べる三人称の時代劇アクションです（試作・第一章。所要10〜15分）。Three.js 製で、ビルドも依存パッケージも要りません。

![里を見下ろす](docs/images/valley-overlook.jpg)

> **English** — A third-person samurai action prototype that runs in the browser (Three.js, no build step, no npm dependencies).
> Chapter 1 of *Zanka no Kamakura* ("Embers of Kamakura"), about 10–15 minutes. Run `npm start` and open `/valley/index.html`.
> Code: MIT. Models, art and story: CC BY 4.0. The characters and props were generated with Meshy (AI); see [NOTICE.md](NOTICE.md).
> The UI and story are in Japanese.

## 遊ぶ

Node.js 18以上と、WebGL2に対応したブラウザが必要です。

```sh
git clone https://github.com/haranishi/kamakura-no-zanka.git
cd kamakura-no-zanka
npm start
```

表示された URL（既定は `http://127.0.0.1:8080`）に `/valley/index.html` を足して開きます。トップの `/` は前作（庭で水を運ぶ v18）です。
初回は約78MBのモデル等を読み込みます（Wi-Fi推奨）。

PC操作：WASD 歩き／Shift 走り／C 屈み／左クリック 斬り（続けて三連）／F 強斬り／右クリック 受け（敵の刃が光ったら、見てから押すと弾き）／
Space 転がり／E 調べる・とどめ・闇討ち／Tab 敵を狙う／Q 仲間へ指示／G 導きの風／Esc 休止。
スマホ操作：左ドラッグで移動（外側の輪まで倒すと走る）／右ドラッグで視点／右下のボタンで斬る・受ける・避ける・強斬り・調べる（とどめ・闇討ち）／右上のボタンで屈む・狙う・風。タッチ端末は初回自動で「軽量」品質になります。

### 通し版（試作・地図のデータが手元にある場合だけ）

序幕（燃える鎌倉）から第五章（鎌倉への帰還）までの9か所を、物語の順に通して遊べます。
各地の地図のデータはリポジトリに入れていません。データのフォルダ（地図ごとのフォルダを並べたもの）を持っている場合だけ、次のように起動します。

```sh
KZ_WORLDS_DIR=<地図のフォルダを並べた場所> npm run campaign
```

`http://127.0.0.1:8470/campaign/` を開きます。仕様と筋書きは [.kiro/specs/campaign-through/](.kiro/specs/campaign-through/)。戦闘は第一章だけです。

## 何ができるか

- **戦い**：構え（体力とは別のゲージ）が尽きた敵にとどめを刺せる。弾き→反撃→とどめがつながる。気づかれていない敵は背後から闇討ちできる。
  刀が体に入ると、朱色の小さな飛沫が散る（墨絵風。写実的な傷は描かない）。休止画面の設定「血の表現」で「なし／ひかえめ／標準」を選べ、既定は「ひかえめ」。
- **任務**：廃寺→林道→見晴らし→里（正面から入るか、脇道を回るか）→縛られた弥十郎を解く→待ち伏せ→焚き火。選んだ道が、食糧・士気・里の信頼と、結果の文に効く。
- **世界**：低い逆光の夕景、谷の霧、川と橋と関所と山砦。人物7体と小道具は Meshy で生成し、Blender で動きを焼いた。

## 状態

試作です。確かめたのは、ヘッドレス Chrome（M4 Pro）と、Linux（Node 22・24）のテストです。
実機のマウス操作、音の聴感、実機の Safari・スマホ・Firefox は確かめていません。未確認のことは [検証記録](reports/VERIFICATION_V19_JA.md) に書いています。

## 作る・確かめる

```sh
npm test            # 規則・世界の整合
npm run check       # 配布物の検査
npm run smoke       # HTTP の検査
npm run build:pages # 第一章単体の静的公開出力（.pages-dist/）を組み立てる
npm run verify:pages # 公開前ゲート（容量・OGP・CSPハッシュ・リンク・漏洩検査）
```

ブラウザの自動プレイと固定画角の撮影は、[tools/README-valley-qa.md](tools/README-valley-qa.md)（Playwright。任意）。
設計は [.kiro/specs/hidden-valley-slice/](.kiro/specs/hidden-valley-slice/)、物語は [docs/10_STORY_AND_DESIGN_JA.md](docs/10_STORY_AND_DESIGN_JA.md)、踏んだ罠は [design-app.md](.kiro/specs/hidden-valley-slice/design-app.md)。
前作の説明は [README_START_HERE.md](README_START_HERE.md)。

## 参加する

不具合の報告、実機での動作報告、文書の補足・翻訳、小さな修正を歓迎します。始め方は [CONTRIBUTING.md](CONTRIBUTING.md)。
作者は一人で、返信は不定期です。

## ライセンス

- コード：MIT（[LICENSE](LICENSE)）
- 3Dモデル・動き・画像・物語：CC BY 4.0（[LICENSE-ASSETS.md](LICENSE-ASSETS.md)）
- Three.js・Poly Haven・CMU のモーションなど：それぞれの条件（[NOTICE.md](NOTICE.md)）
