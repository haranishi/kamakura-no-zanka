#include "ZankaMotionMath.h"

EZankaRollDecision FZankaRollState::Check(bool bLocked, bool bGrounded, bool bHeadroom) const
{
	if (bLocked) return EZankaRollDecision::Locked;
	if (IsRolling()) return EZankaRollDecision::Rolling;
	if (Cooldown > 0.f) return EZankaRollDecision::Cooldown;
	if (!bGrounded) return EZankaRollDecision::Airborne;
	if (!bHeadroom) return EZankaRollDecision::NoHeadroom;
	return EZankaRollDecision::Ready;
}

void FZankaRollState::Start(float Duration)
{
	Remaining = FMath::IsFinite(Duration) ? FMath::Max(0.f, Duration) : 0.f;
}

bool FZankaRollState::Advance(float Dt)
{
	const float Step = FMath::IsFinite(Dt) ? FMath::Max(0.f, Dt) : 0.f;
	if (!IsRolling())
	{
		Cooldown = FMath::Max(0.f, Cooldown - Step);
		return false;
	}
	Remaining -= Step;
	if (Remaining > UE_KINDA_SMALL_NUMBER) return false;
	const float Extra = FMath::Max(0.f, -Remaining);
	Finish();
	Cooldown = FMath::Max(0.f, Cooldown - Extra);
	return true;
}

void FZankaRollState::Finish()
{
	Remaining = 0.f;
	// 元の動きだけで 1.83 秒あるため、連打を防ぐ待ち時間は終了から数える。
	Cooldown = .4f;
}

float FZankaMotionMath::StepCrouch(float Alpha, bool bCrouched, float Dt)
{
	constexpr float TransitionSeconds = .25f;
	const float Step = FMath::Max(0.f, Dt) / TransitionSeconds;
	return FMath::Clamp(Alpha + (bCrouched ? Step : -Step), 0.f, 1.f);
}

float FZankaMotionMath::CrouchRate(float SpeedCm, float CrouchSpeedCm, float FullRate)
{
	if (CrouchSpeedCm <= 0.f) return 0.f;
	// hero.json の Cautious_Crouch_Walk_Forward.avgSpeed は 1.7062 m/s。
	const float Rate = FullRate > 0.f ? FullRate : CrouchSpeedCm / 170.62f;
	return Rate * FMath::Clamp(SpeedCm / CrouchSpeedCm, 0.f, 1.f);
}

float FZankaMotionMath::StrideScale(float SpeedCm, float WalkSpeedCm, float RunSpeedCm, float WalkScale, float RunScale)
{
	if (!(RunSpeedCm > WalkSpeedCm)) return WalkScale;
	return FMath::Lerp(WalkScale, RunScale, FMath::Clamp((SpeedCm - WalkSpeedCm) / (RunSpeedCm - WalkSpeedCm), 0.f, 1.f));
}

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

float FZankaMotionMath::ConversationYaw(const FVector2D& Hero, const FVector2D& Focus, float CurrentYawDeg, float OffsetDeg)
{
	const FVector2D Delta = Focus - Hero;
	if (Delta.SizeSquared() < FMath::Square(50.f)) return CurrentYawDeg;
	const float Toward = FMath::RadiansToDegrees(FMath::Atan2(Delta.Y, Delta.X));
	const float Plus = FRotator::NormalizeAxis(Toward + OffsetDeg);
	const float Minus = FRotator::NormalizeAxis(Toward - OffsetDeg);
	const float ToPlus = FMath::Abs(FRotator::NormalizeAxis(Plus - CurrentYawDeg));
	const float ToMinus = FMath::Abs(FRotator::NormalizeAxis(Minus - CurrentYawDeg));
	return ToPlus <= ToMinus ? Plus : Minus;
}
