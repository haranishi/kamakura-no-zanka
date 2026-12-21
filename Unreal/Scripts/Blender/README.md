# Meshy 1127 の人物を UE 用 FBX に書き出す

対象は既存の7体と17クリップ。Blender 5.3.1 の組み込み glTF・FBX アドオンと NumPy を使う。モデル、リグ、動きは再生成しない。

## 実行

1. 入力をホーム基準の `~/Projects/kamakura-w2c/meshy-1127/` に用意する。`manifest.json`、`models/<id>/<id>.glb`、`animate_v3/clips_humans.json`、`animate_v3/humans/characters.json`、同じ階層の `<id>/<id>_anim.glb` と `<id>/<id>_skeleton.json` を読み取る。
2. リポジトリを作業フォルダにして MCP の `delegate_blender.blender_run` に次の引数を渡す。シェルから Blender を起動しない。実行中は空のシーンを使い、出力先の同名ファイルを上書きする。

```json
{
  "script": "Unreal/Scripts/Blender/export_characters_fbx.py",
  "args": [],
  "timeout_seconds": 600
}
```

3. 終了コード 0 と `Verified: 7`、各人物の JSON、`Unreal/provenance/characters_meshy_1127.json` を確認する。特定の人物を検査し直す場合は `args` に例として `["tokiyuki"]` を指定する。部分実行でもその人物のファイルを上書きする。全体の台帳は全7体を既定順で完了した時だけ更新する。

## 出力の使い方

`Unreal/Assets/Characters/<id>/` 内の `SK_<id>.fbx` を休め姿勢のスケルタルメッシュとして使い、同じ人物のスケルトンを `A_<id>_<clip>.fbx` に指定する。動きは骨のみ。取り込み倍率は1を想定。UE での取り込みはこのスクリプトの範囲外。

- 各人物の `<id>.json` の `use_textures` が `rigged` のときは `T_<id>_*_1k.png` を材質枠 `M_<id>` に割り当てる。7体とも元版と頂点数と UV 配列が異なる。接尾辞なしの PNG は元版の保管用。FBX に画像を埋め込まず、自動で貼り替えない。
- BaseColor は sRGB、Normal・Roughness・Metallic は非カラー。元版の色と法線は 4096²、粗さと金属度は 2048²。粗さは緑、金属度は青から分離した。法線は glTF の向きのまま。UE 側で DirectX 形式を使う場合は緑チャンネルの反転を確認する。
- `speed` は m/s、`seconds` は入力台帳の値。`frames` は終端を含むキー数で、再生秒数は (frames − 1) / fps。先頭は0秒。全クリップで末尾を残す。

## 座標と検証

Blender に m で読み込み、Z 軸回りに全体を +90° 回して前を −Y から +X にする。頂点・骨・移動キーを cm に換算し、シーンの単位倍率を 0.01 に設定。FBX の軸指定 Y/Z はこの変換後に追加の回転をかけないための指定。骨軸は Y/X のまま。FBX の書き込み時だけ組み込みエンコーダーを介して単位変換のない親 Null とその参照を取り除き、Hips を直接ルートに置く。動きの基準姿勢に SK の骨の既定値を使い、焼き込んだ曲線は保持する。エンコーダーの内部形式に依存するので、Blender を更新した場合も全件の再読込結果を確認する。

各 FBX の UnitScaleFactor、上軸、根、骨数、メッシュの有無をバイナリから読み、SK では生の頂点の高低差も cm で測る。別シーンに単位倍率1、アニメーションオフセット0で再読込する。検査結果は各 JSON に収録する。

- `verification` に頂点数、骨数、身長誤差（許容2%）、UV・法線・重み・骨の基準姿勢の最大誤差を記録する。法線は Blender の分割法線の丸めを考慮し、成分差 0.002 未満を検査する。
- `rest_z_m` と `walk_z_m` は変形後の全頂点の最小 Z。後者は再読込した Walk を再読込した SK に適用し、0フレームで測る。正なら浮き、負ならめり込み。入力との誤差は 0.1 mm 未満を検査し、入力にある浮きは補正しない。
- `clips` に各曲線のキー数、秒数、周期、全フレームの入力と再読込の骨位置・姿勢の最大誤差、先頭と末尾の差を記録する。`bbox_m` は休め姿勢の XYZ の最小値と最大値。

## Web 版の人物7体を別途書き出す

対象は `hero`、`villager_f`、`villager_m`、`child`、`soldier`、`officer`、`archer`。リポジトリ直下で MCP の `delegate_blender.blender_run` に次の引数を渡す。

```json
{
  "script": "Unreal/Scripts/Blender/export_web_characters_fbx.py",
  "args": [],
  "timeout_seconds": 600
}
```

`dist/assets/characters/` の各 GLB の SHA-256 を `provenance/meshy-v19.json` と照合し、GLB に残る動作だけを対象にする。圧縮前の `clips.json` にしかない動作は復元しない。既存の `export_characters_fbx.py` の関数を読み込み、FBX 設定、親 Null の除去、休め姿勢の共有、バイナリ検査、再読込を共用する。Blender 5.3.1 の標準インポーターで WebP と量子化属性を直接読める。単位を変えたら骨を再評価し、休め姿勢との一致を確認する。細い三角形での分割法線の丸めを避けるため、GLB の符号付き8ビット法線を単位ベクトルに戻して軸を変換し、FBX の法線配列とインデックスに格納する。

`Unreal/Assets/Characters/<id>/` の同名ファイルを上書きする。終了コード 0 と `Verified: 7 209` を確認する。`args` を `["hero"]` などとすれば対象を限定できる。既定順で全員に合格したときだけ `Unreal/provenance/characters_web_dist.json` を更新する。出所と動作の再配布については `NOTICE.md` を参照。

- `SK_<id>.fbx` は休め姿勢で材質は `M_<id>` の1枠。`A_<id>_<clip>.fbx` は同じ24本の骨だけを含む。上記の cm、+X 前方、Z 上方、骨軸 Y/X、倍率1の設定を使う。腰の移動と足の高さは補正しない。
- 質感は WebP の画素を元の寸法で PNG に保存し、再読込で全画素を比較する。BaseColor は sRGB、Normal と ORM は線形。GLB の normalTexture と `tools/blender/build_valley_character.py` の接線空間の設定に従い、法線は OpenGL（+Y）のまま。UE では Flip Green Channel を有効にする。ORM は R 遮蔽、G 粗さ、B 金属のまま使う。
- `<id>.json` の `clips` は入力の共通項目を保持する。`input_frames` は GLB の全長の時間列から数え、定数チャンネルの両端2キーとは区別する。`frames` は FBX 再読込後の両端込みのキー数、`measured_seconds` は (frames − 1) / 30。`hips_delta_xy_m` は最終位置から開始位置を引いた水平ベクトル、`hips_horizontal_displacement_m` はその長さ、`hips_height_range_m` は腰の最小・最大 Z。
- 全動作で階層、0 始まり、30 fps、各フレームの骨位置・姿勢、周期動作の両端を検査する。主人公の指定6本は `world_check` に 0・33・66% の小数フレームで測った腰と左右足首のワールド位置、ユークリッド距離（m）を残す。`verification.max_error.raw_normal` は GLB と FBX 内の法線の成分差、`normal` は Blender で両者を読み込んだ後の成分差。
- `verification.rest_z_m` は休め姿勢の最下点。`walk_z_m` と `left_contact_z_m` は再読込した体に Casual_Walk を適用したときの先頭と最初の左足接地開始位相での全頂点の最小 Z（m）。地面は Z=0。正なら浮き、負ならめり込みを示す。接地位相は共通の `clips.json` に従う。
