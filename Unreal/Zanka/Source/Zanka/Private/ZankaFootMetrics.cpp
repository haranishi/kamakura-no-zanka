#include "ZankaFootMetrics.h"

FZankaFootMetrics::FContacts FZankaFootMetrics::Contacts(TConstArrayView<FZankaFootSample> GaitAndBrake, double CrouchSpeedCmS, double SteadyCmS)
{
	FContacts Result;
	int32 End = GaitAndBrake.Num();
	while (End > 0 && GaitAndBrake[End - 1].SpeedCmS <= StoppedCmS) --End;
	for (int32 Foot = 0; Foot < 2; ++Foot)
	{
		int32 Start = INDEX_NONE;
		for (int32 I = 0; I < End; ++I)
		{
			const FZankaFootSample& Now = GaitAndBrake[I];
			const FVector Point = Now.Feet[Foot].GetLocation();
			// 平地で片足ごとに前後 1 秒の最低点 + 2 cm までを接地とする。
			// 屈み歩きは同じ足の周期が約 2 秒。減速中も離地までは同じ接地として数える。
			double Low = Point.Z;
			for (int32 J = FMath::Max(0, I - Hz); J <= FMath::Min(End - 1, I + Hz); ++J)
			{
				Low = FMath::Min(Low, GaitAndBrake[J].Feet[Foot].GetLocation().Z);
			}
			const bool bSwinging = I > 0 && FVector::Dist2D(Point, GaitAndBrake[I - 1].Feet[Foot].GetLocation()) * Hz > PlantedSpeedCmS;
			if (Point.Z > Low + ContactBandCm || Now.SpeedCmS <= StoppedCmS || bSwinging)
			{
				Start = INDEX_NONE;
				continue;
			}
			if (Start == INDEX_NONE)
			{
				Start = I;
				FInterval& Interval = Result.Intervals.AddDefaulted_GetRef();
				Interval.Foot = Foot;
				Interval.Start = I;
				Interval.StartSpeedCmS = Now.SpeedCmS;
				Interval.MinSpeedCmS = Now.SpeedCmS;
				Interval.MaxSpeedCmS = Now.SpeedCmS;
				continue;
			}
			// 1 コマだけでは移動量を測れない。着地点から途中で滑って戻る場合も最大値を残す。
			if (I == Start + 1) ++Result.Count[Foot];
			const double Slide = FVector::Dist2D(Point, GaitAndBrake[Start].Feet[Foot].GetLocation());
			Result.MaxSlideCm = FMath::Max(Result.MaxSlideCm, Slide);
			FInterval& Interval = Result.Intervals.Last();
			Interval.Frames = I - Start + 1;
			Interval.SlideCm = FMath::Max(Interval.SlideCm, Slide);
			Interval.MinSpeedCmS = FMath::Min(Interval.MinSpeedCmS, Now.SpeedCmS);
			Interval.MaxSpeedCmS = FMath::Max(Interval.MaxSpeedCmS, Now.SpeedCmS);

			const FZankaFootSample& Before = GaitAndBrake[I - 1];
			const FVector Travel = Now.Center - Before.Center;
			if (Travel.IsNearlyZero()) continue;
			// 等速時の足の後退速度を体基準で測る。
			const FVector RelativeBack = Travel - (Point - Before.Feet[Foot].GetLocation());
			const double Back = FVector::DotProduct(RelativeBack, Travel.GetSafeNormal2D());
			if (SteadyCmS > 0. && FMath::Abs(Now.SpeedCmS - SteadyCmS) <= 1. && FMath::Abs(Before.SpeedCmS - SteadyCmS) <= 1.)
			{
				Result.StanceRatio += Back / FMath::Max(UE_DOUBLE_SMALL_NUMBER, Travel.Size2D());
				++Result.RatioSamples;
			}
			if (CrouchSpeedCmS <= 0. || Now.CrouchRate <= 0. ||
				FMath::Abs(Now.SpeedCmS - CrouchSpeedCmS) > 1. || FMath::Abs(Before.SpeedCmS - CrouchSpeedCmS) > 1.) continue;
			// 屈み歩きは、現在の倍率で割って等倍に戻す。
			Result.NaturalCmS += Back * Hz / Now.CrouchRate;
			++Result.RateSamples;
		}
	}
	for (const FInterval& Interval : Result.Intervals)
	{
		double& Max = Interval.IsTransition() ? Result.MaxTransitionSlideCm : Result.MaxSteadySlideCm;
		Max = FMath::Max(Max, Interval.SlideCm);
	}
	if (Result.RateSamples > 0) Result.NaturalCmS /= Result.RateSamples;
	if (Result.RatioSamples > 0) Result.StanceRatio /= Result.RatioSamples;
	if (Result.NaturalCmS > 0.) Result.RecommendedRate = CrouchSpeedCmS / Result.NaturalCmS;
	return Result;
}

FZankaFootMetrics::FAngles FZankaFootMetrics::Angles(TConstArrayView<FZankaFootSample> Frames, const FZankaFootSample* Previous)
{
	FAngles Result;
	for (const FZankaFootSample& Now : Frames)
	{
		if (Previous)
		{
			for (int32 Foot = 0; Foot < 2; ++Foot)
			{
				const double Degrees = FMath::RadiansToDegrees(
					Previous->Feet[Foot].GetRotation().AngularDistance(Now.Feet[Foot].GetRotation()));
				Result.MaxDegrees = FMath::Max(Result.MaxDegrees, Degrees);
				if (Degrees > AngleLimitDeg + UE_DOUBLE_SMALL_NUMBER) ++Result.Jumps;
			}
		}
		Previous = &Now;
	}
	return Result;
}

FZankaFootMetrics::FStop FZankaFootMetrics::Stop(TConstArrayView<FZankaFootSample> Frames)
{
	FStop Result;
	// 入力を離した時点にはまだ制動距離が残る。実際の停止点から 45 区間の三次元変位を取る。
	int32 Start = 0;
	while (Start < Frames.Num() && Frames[Start].SpeedCmS > StoppedCmS) ++Start;
	if (Start + StopFrames >= Frames.Num()) return Result;
	for (int32 I = Start + 1; I <= Start + StopFrames; ++I)
	{
		if (Frames[I].SpeedCmS > StoppedCmS) return Result;
		for (int32 Foot = 0; Foot < 2; ++Foot)
		{
			Result.MaxDriftCm = FMath::Max(Result.MaxDriftCm,
				FVector::Distance(Frames[Start].Feet[Foot].GetLocation(), Frames[I].Feet[Foot].GetLocation()));
		}
	}
	Result.bComplete = true;
	return Result;
}
