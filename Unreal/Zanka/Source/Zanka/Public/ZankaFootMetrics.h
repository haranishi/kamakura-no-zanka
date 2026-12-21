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
	static constexpr double AngleLimitDeg = 45.;
	static constexpr double DriftLimitCm = 2.;
	static constexpr double StoppedCmS = 1.;

	// 接地 1 回ぶん。どの場面で滑ったかを調べるための記録（診断用）。
	struct FInterval
	{
		int32 Foot = 0;
		int32 Start = 0;
		int32 Frames = 0;
		double SlideCm = 0.;
		double StartSpeedCmS = 0.;
	};

	struct FContacts
	{
		TArray<FInterval> Intervals;
		int32 Count[2] = {};
		double MaxSlideCm = 0.;
		double NaturalCmS = 0.;
		double RecommendedRate = 0.;
		int32 RateSamples = 0;
		// 等速で歩く間、体の進みに対する接地中の足の後ろへの動きの割合（1 なら滑らない）。再生倍率の補正は 今の補正 ÷ この値。
		double StanceRatio = 0.;
		int32 RatioSamples = 0;
		bool Passed() const { return Count[0] && Count[1] && MaxSlideCm <= SlideLimitCm; }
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
