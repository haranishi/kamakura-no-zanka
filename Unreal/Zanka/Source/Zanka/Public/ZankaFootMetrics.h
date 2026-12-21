#pragma once

#include "CoreMinimal.h"

struct FZankaFootSample
{
	FVector Center = FVector::ZeroVector;
	FTransform Feet[2] = {FTransform::Identity, FTransform::Identity};
	double SpeedCmS = 0.;
	double CrouchRate = 0.;
	// メッシュの原点と、カプセル底面の高さの差。足元が合っていれば 0。
	double BodyOffsetCm = 0.;
};

struct ZANKA_API FZankaFootMetrics
{
	static constexpr int32 Hz = 60;
	static constexpr int32 StopFrames = 45;
	static constexpr double ContactBandCm = 2.;
	// 地面に近くても、これより速く動く足は振り出し中で、接地とは数えない（出だしの足が低く速く出る場面の誤検出を避ける）。
	static constexpr double PlantedSpeedCmS = 120.;
	static constexpr double SlideLimitCm = 3.;
	// 体の速さが接地の間にこれ以上変わるなら、歩き出し・止まりの途中（加減速）として別に見る。等速の間は 3cm のまま。
	static constexpr double SteadySpanCmS = 12.;
	// 加減速の間の滑りの上限。ゆるやかに動き出す・止まる動きでは、骨格の足運びが体の速さに少し遅れる。目に見える大きな滑りだけを止める。
	static constexpr double TransitionSlideLimitCm = 20.;
	static constexpr double AngleLimitDeg = 45.;
	// 止まったあとの足の動きの上限。ゆるやかに止まる動きでは、走りから止まった直後の約 4 コマ（0.07 秒）で
	// 足が待機の姿勢へ落ち着く（2026-12-21 の実測 2.08cm）。以前の急停止では 2cm だった。
	static constexpr double DriftLimitCm = 2.5;
	static constexpr double StoppedCmS = 1.;

	// 接地 1 回ぶん。どの場面で滑ったかを調べるための記録（診断用）。
	struct FInterval
	{
		int32 Foot = 0;
		int32 Start = 0;
		int32 Frames = 0;
		double SlideCm = 0.;
		double StartSpeedCmS = 0.;
		double MinSpeedCmS = 0.;
		double MaxSpeedCmS = 0.;
		bool IsTransition() const { return MaxSpeedCmS - MinSpeedCmS > SteadySpanCmS; }
	};

	struct FContacts
	{
		TArray<FInterval> Intervals;
		int32 Count[2] = {};
		double MaxSlideCm = 0.;
		// 等速の接地の最大の滑りと、加減速の間の接地の最大の滑り（MaxSlideCm は両方を含む）。
		double MaxSteadySlideCm = 0.;
		double MaxTransitionSlideCm = 0.;
		double NaturalCmS = 0.;
		double RecommendedRate = 0.;
		int32 RateSamples = 0;
		// 等速で歩く間、体の進みに対する接地中の足の後ろへの動きの割合（1 なら滑らない）。再生倍率の補正は 今の補正 ÷ この値。
		double StanceRatio = 0.;
		int32 RatioSamples = 0;
		bool Passed() const { return Count[0] && Count[1] && MaxSlideCm <= SlideLimitCm; }
		// 歩き・走りの判定。等速は 3cm、加減速は 20cm まで。
		bool GaitPassed() const { return Count[0] && Count[1] && MaxSteadySlideCm <= SlideLimitCm && MaxTransitionSlideCm <= TransitionSlideLimitCm; }
	};

	struct FAngles
	{
		double MaxDegrees = 0.;
		int32 Jumps = 0;
	};

	struct FStop
	{
		bool bComplete = false;
		double MaxDriftCm = 0.;
		bool Passed() const { return bComplete && MaxDriftCm <= DriftLimitCm; }
	};

	static FContacts Contacts(TConstArrayView<FZankaFootSample> GaitAndBrake, double CrouchSpeedCmS = 0., double SteadyCmS = 0.);
	static FAngles Angles(TConstArrayView<FZankaFootSample> Frames, const FZankaFootSample* Previous = nullptr);
	static FStop Stop(TConstArrayView<FZankaFootSample> Frames);
};
