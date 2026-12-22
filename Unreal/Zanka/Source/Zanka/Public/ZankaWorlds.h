#pragma once

#include "CoreMinimal.h"

class UWorld;

/** 歩ける地図の一覧。順は通し版の章の順で、先頭が物語のある序幕。 */
struct FZankaPlace
{
	const TCHAR* Level;
	const TCHAR* Name;
};

namespace ZankaWorlds
{
	ZANKA_API TConstArrayView<FZankaPlace> All();
	/** エディタ内の実行で名前の頭に付く印は外して比べる。一覧に無ければ INDEX_NONE。 */
	ZANKA_API int32 Find(const FString& MapName);
	/** 地図の本体は Git の外にあるので、手元に在る物だけを選べるようにする。 */
	ZANKA_API TArray<int32> Installed();
	ZANKA_API void Travel(UWorld* World, int32 Index);
	/** ゲームの開始時に呼ぶ。序幕の地形に合わせた材質の仕掛けを、ほかの地図では切る。 */
	ZANKA_API void Enter(UWorld* World);
	/** 最後に居た地図。稽古場から戻る先になる。 */
	ZANKA_API int32 Last();
}
