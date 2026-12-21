#include "ZankaAuditMetrics.h"

#include <cmath>

namespace ZankaAuditMath
{
static bool ValidCapsule(const FZankaAuditCapsule& Body)
{
	return !Body.Center.ContainsNaN() && FMath::IsFinite(Body.Radius) && FMath::IsFinite(Body.HalfHeight)
		&& Body.Radius > 0. && Body.HalfHeight >= Body.Radius;
}

static bool HasFeet(const FZankaAuditSample& Sample)
{
	return Sample.bFeetMeasured && FMath::IsFinite(Sample.SpeedCmS) && Sample.SpeedCmS >= 0.
		&& FMath::IsFinite(Sample.LeftCm) && FMath::IsFinite(Sample.RightCm);
}

static bool ValidDepth(double Depth)
{
	return FMath::IsFinite(Depth) && Depth >= 0.;
}
}

bool FZankaAuditMetrics::Passed() const
{
	return bValid && HoverCm <= HoverLimitCm && SinkCm <= SinkLimitCm
		&& PeopleCm <= PeopleLimitCm && WallCm <= WallLimitCm;
}

double FZankaAuditMetrics::Overlap(const FZankaAuditCapsule& A, const FZankaAuditCapsule& B)
{
	if (!ZankaAuditMath::ValidCapsule(A) || !ZankaAuditMath::ValidCapsule(B)) return -1.;
	const double Height = A.HalfHeight + B.HalfHeight;
	const double Width = A.Radius + B.Radius;
	if (!FMath::IsFinite(Height) || !FMath::IsFinite(Width)) return -1.;
	if (FMath::Abs(A.Center.Z - B.Center.Z) >= Height) return 0.;
	const double Distance = std::hypot(A.Center.X - B.Center.X, A.Center.Y - B.Center.Y);
	return FMath::Max(0., Width - Distance);
}

FZankaAuditMetrics FZankaAuditMetrics::Measure(TConstArrayView<FZankaAuditSample> Samples)
{
	using namespace ZankaAuditMath;
	FZankaAuditMetrics Result;
	Result.bValid = Samples.Num() > 0;
	TArray<double> Heights;
	for (const auto& Sample : Samples)
	{
		if (!HasFeet(Sample)) continue;
		++Result.FootFrames;
		// 停止が一度でもあれば、それまでに集めた歩行中の高さは使わない。
		if (Sample.SpeedCmS < 1.)
		{
			if (Result.StoppedFrames == 0) Heights.Reset();
			++Result.StoppedFrames;
		}
		else if (Result.StoppedFrames > 0) continue;
		Heights.Add(Sample.LeftCm);
		Heights.Add(Sample.RightCm);
	}
	if (!Heights.IsEmpty())
	{
		Heights.Sort();
		const int32 Mid = Heights.Num() / 2;
		Result.BaselineCm = .5 * Heights[Mid - 1] + .5 * Heights[Mid];
	}

	double WorstRatio = -1.;
	for (const auto& Sample : Samples)
	{
		double Hover = 0.;
		double Sink = 0.;
		if (HasFeet(Sample))
		{
			// 低い方の足が上がれば両足が浮き、沈めば少なくとも片足が沈む。
			const double Delta = FMath::Min(Sample.LeftCm, Sample.RightCm) - Result.BaselineCm;
			if (!FMath::IsFinite(Delta)) Result.bValid = false;
			else
			{
				Hover = FMath::Max(0., Delta);
				Sink = FMath::Max(0., -Delta);
				if (Sample.SpeedCmS > HoverSpeedLimitCmS)
				{
					Result.RunHoverCm = FMath::Max(Result.RunHoverCm, Hover);
					Hover = 0.;
				}
			}
		}
		else Result.bValid = false;
		const bool bPeople = ValidDepth(Sample.PeopleCm);
		const bool bWall = ValidDepth(Sample.WallCm);
		Result.bValid = Result.bValid && bPeople && bWall;
		const double People = bPeople ? Sample.PeopleCm : 0.;
		const double Wall = bWall ? Sample.WallCm : 0.;
		if (Hover > HoverLimitCm) ++Result.HoverOver;
		if (Sink > SinkLimitCm) ++Result.SinkOver;
		if (Hover > Result.HoverCm) Result.HoverFrame = Sample.Frame;
		if (Sink > Result.SinkCm) Result.SinkFrame = Sample.Frame;
		Result.HoverCm = FMath::Max(Result.HoverCm, Hover);
		Result.SinkCm = FMath::Max(Result.SinkCm, Sink);
		Result.PeopleCm = FMath::Max(Result.PeopleCm, People);
		Result.WallCm = FMath::Max(Result.WallCm, Wall);
		const double Ratio = FMath::Max(FMath::Max(Hover / HoverLimitCm, Sink / SinkLimitCm),
			FMath::Max(People / PeopleLimitCm, Wall / WallLimitCm));
		if (Ratio > WorstRatio)
		{
			WorstRatio = Ratio;
			Result.WorstFrame = Sample.Frame;
		}
	}
	return Result;
}
