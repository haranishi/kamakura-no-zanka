#pragma once

// 画質の段。0=標準（歩いて遊ぶ用・1080p で 33fps を保つ）、1=高（静止画の撮影用・重い）、2=なめらか（毎秒 60 コマを目指す・画はやや柔らかい）。
// 段ごとの cvar と景色の調整の値は ZankaQuality.cpp の表に置き、測った結果で決める。
// 設定（UZankaSettings）が持つのは、段の番号と描画の解像度（画素数の予算）だけ。
#include "CoreMinimal.h"

class UWorld;

namespace ZankaQuality
{
	/** 段の cvar（ECVF_SetByGameSetting）と景色の調整（草の消える距離・雲の標本数）を当てる。コンソールや起動引数での指定は上書きしない。 */
	void Apply(UWorld* World);

	/** 窓の大きさから、描画の縮小率を決め直す。描画する画素数を一定に保つ（大きな画面でも同じ重さにする）。標準は、重い所で下げてよい範囲も決める。 */
	void UpdateRenderScale();

	/** 窓の大きさと予算（百分率）から、描画の縮小率（％）を決める。純関数。標準・なめらかの段で使う（高は 100%）。 */
	float ScreenPercentageFor(int32 WidthPx, int32 HeightPx, float BudgetPercent);

	/** 段ごとの画素数の予算（％）。標準は設定のまま、なめらか（2）は倍率（約 0.44）をかけて 1080p で内部を約 50% にする。高（1）は縮小しない。 */
	float BudgetPercentFor(int32 Tier, float BudgetPercent);

	/** 基準の画素数（予算 100% のとき）。1080p の 67% ＝ 1286×724 にあたる。 */
	constexpr double BudgetPixels = 930000.0;

	/** いま実際に描いている縮小率（％）。標準の段は、重い所で r.ScreenPercentage より小さくなる。 */
	float DrawnPercent();

	/** 測定の証拠として、効いている値を ZANKA_QUALITY の行でログに出す。 */
	void LogState(UWorld* World);
}
