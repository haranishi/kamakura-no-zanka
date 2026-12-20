# 基準は既存の峠と寺前の二場面

12月13日の通し版と main の 5850ee5 は同じツリー。原作の試験では2,653件が通り、73件がスキップされた。配布物とHTTPの検査も通った。

- [WW17](../world-map/requirements-web-maps.md) は序幕に設計地形を指定する。実測の標高を使う試作と混ぜない。
- 山道の元データと町の配置には読み込み時の加工がある。序幕では42軒から169軒に増えるため、原作の読み込みを通す。
- [通し版](../campaign-through/story-outline.md) の序幕では、年寄りに聞き、浄智寺で二人を見つけ、峠へ戻る。門を離れた理由は第一章まで伏せる。
- 旧画面の峠では雲が直線状に並んでいた。寺では建物の壁が画面の大半を占め、一人が視野から外れた。撮影位置と建物の間隔を先に決める。
- 人物は量子化したGLBとWebP。腕を下ろす補正は実行時に入り、GLBの素通しで同じ姿勢にはならない。

UEとBlender、Xcodeの本体は外付けSSDにある。調査時は未接続。内蔵側に大きな開発環境を複製しない。
Apple ClangとローカルのLLDで同じC++をWebAssemblyにして動かせた。UEのビルドができない間も操作を試せる。
UE版の画質・操作・性能の判定にはUEの実行が要る。

[UE 5.8でのPythonの使い方](https://dev.epicgames.com/documentation/en-us/unreal-engine/scripting-the-unreal-editor-using-python?application_version=5.8)に合わせ、Pythonは素材制作とエディタ準備に限る。
製品用ビルドの扱いは[Epicの手順](https://dev.epicgames.com/documentation/en-us/unreal-engine/packaging-your-project?application_version=5.8)に合わせる。
