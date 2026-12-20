#include "ZankaMotionMath.h"

float FZankaMotionMath::ApproachSpeed(float Current, float Target, float Accel, float Decel, float Dt)
{
	const float Step = FMath::Max(0.f, Target > Current ? Accel : Decel) * FMath::Max(0.f, Dt);
	return Current + FMath::Clamp(Target - Current, -Step, Step);
}

float FZankaMotionMath::TurnToward(float CurrentYawDeg, float TargetYawDeg, float MaxRateDegS, float Dt)
{
	const float Step = FMath::Max(0.f, MaxRateDegS) * FMath::Max(0.f, Dt);
	const float Delta = FMath::FindDeltaAngleDegrees(CurrentYawDeg, TargetYawDeg);
	return FRotator::NormalizeAxis(CurrentYawDeg + FMath::Clamp(Delta, -Step, Step));
}

float FZankaMotionMath::StickResponse(float Raw, float DeadZone, float Expo)
{
	const float Zone = FMath::Clamp(DeadZone, 0.f, 1.f);
	if (FMath::Abs(Raw) <= Zone || Zone >= 1.f)
	{
		return 0.f;
	}
	const float Normalized = (FMath::Min(1.f, FMath::Abs(Raw)) - Zone) / (1.f - Zone);
	return FMath::Sign(Raw) * FMath::Pow(Normalized, FMath::Max(.01f, Expo));
}

float FZankaMotionMath::GaitSpeed(float Magnitude, bool bRun, bool bCrouch, const FZankaGaitTuning& Tuning)
{
	const float Amount = FMath::Clamp(Magnitude, 0.f, 1.f);
	const bool bRunning = bRun || (Tuning.bStick && Amount >= Tuning.RunStickThreshold);
	return Amount * (bCrouch ? Tuning.CrouchSpeedCm : (bRunning ? Tuning.RunSpeedCm : Tuning.WalkSpeedCm));
}
