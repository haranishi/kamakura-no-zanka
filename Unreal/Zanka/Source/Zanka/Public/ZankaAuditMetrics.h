#pragma once

#include "CoreMinimal.h"

struct FZankaAuditCapsule
{
	FVector Center = FVector::ZeroVector;
	double Radius = 0.;
	double HalfHeight = 0.;
};

struct FZankaAuditSample
{
	int32 Frame = 0;
	double SpeedCmS = 0.;
	double LeftCm = 0.;
	double RightCm = 0.;
	bool bFeetMeasured = false;
	double PeopleCm = 0.;
	double WallCm = 0.;
	// 診断用。浮き・沈みが出た場所と、足の下にあった物（床の名前）。
	FVector Where = FVector::ZeroVector;
	FName GroundLeft;
	FName GroundRight;
	double SlopeDeg = 0.;
};

struct ZANKA_API FZankaAuditMetrics
{
	// 暫定。基準ちょうどは合格とする。
	static constexpr double HoverLimitCm = 4.;
	static constexpr double SinkLimitCm = 3.;
	static constexpr double PeopleLimitCm = 5.;
	static constexpr double WallLimitCm = 2.;
	// これを超える速さでは、走りの両足が地面を離れる局面があるので、浮きの合否に入れない。
	static constexpr double HoverSpeedLimitCmS = 170.;

	double BaselineCm = 0.;
	int32 StoppedFrames = 0;
	int32 FootFrames = 0;
	double HoverCm = 0.;
	double RunHoverCm = 0.;
	double SinkCm = 0.;
	double PeopleCm = 0.;
	double WallCm = 0.;
	int32 WorstFrame = INDEX_NONE;
	int32 HoverFrame = INDEX_NONE;
	int32 SinkFrame = INDEX_NONE;
	// 基準を超えたコマの数（ピークだけでは、一瞬か続くかが分からない）。
	int32 HoverOver = 0;
	int32 SinkOver = 0;
	bool bValid = false;

	bool Passed() const;
	// 負の値は測定不能。接触なしの 0 と区別する。
	static double Overlap(const FZankaAuditCapsule& A, const FZankaAuditCapsule& B);
	static FZankaAuditMetrics Measure(TConstArrayView<FZankaAuditSample> Samples);
};
