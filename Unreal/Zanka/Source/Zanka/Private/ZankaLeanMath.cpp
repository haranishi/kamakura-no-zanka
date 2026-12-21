#include "ZankaLeanMath.h"

FZankaLean FZankaLeanMath::Target(float SpeedCm, float ForwardAccelCmS2, float YawRateDegS, const FZankaLeanTuning& T)
{
	const float Run = FMath::Max(T.RunSpeedCm, 1.f);
	const float Speed01 = FMath::Clamp(SpeedCm / Run, 0.f, 1.f);
	// 静止から動き出す瞬間と止まりきる直前の細かな揺れで傾けない（60 cm/s で全量）。
	const float Moving = FMath::Clamp(SpeedCm / 60.f, 0.f, 1.f);
	const float Accel = FMath::Clamp(ForwardAccelCmS2 / FMath::Max(T.AccelRefCmS2, 1.f), -1.f, 1.f);
	const float YawRate = FMath::Clamp(YawRateDegS, -720.f, 720.f);

	FZankaLean Out;
	Out.PitchDeg = T.SpeedLeanDeg * Speed01 + T.AccelLeanDeg * Accel * Moving;
	// 曲がりで内側へ傾く。横向きの加速 ≒ 速さ × 角速度（rad/s）。歩きの小さな向き替えはあまり傾けない。
	const float Lateral = SpeedCm * FMath::DegreesToRadians(YawRate);
	Out.RollDeg = T.BankDeg * FMath::Tanh(Lateral / FMath::Max(T.BankRefCmS2, 1.f)) * FMath::Pow(Speed01, .7f);
	// 腰が先に回り、上半身は遅れ、頭は先に向く。足踏みで向きを変えるときにも効かせる。
	Out.TwistDeg = -FMath::Clamp(YawRate * T.TwistLagS, -T.TwistMaxDeg, T.TwistMaxDeg);
	Out.LeadDeg = FMath::Clamp(YawRate * T.HeadLeadS, -T.HeadLeadMaxDeg, T.HeadLeadMaxDeg);
	return Out;
}

float FZankaLeanMath::SmoothDamp(float Current, float Target, float& Velocity, float SmoothTimeS, float Dt)
{
	if (!(Dt > 0.f) || !FMath::IsFinite(Dt) || !FMath::IsFinite(Current) || !FMath::IsFinite(Target))
	{
		if (!FMath::IsFinite(Velocity)) Velocity = 0.f;
		return FMath::IsFinite(Current) ? Current : (FMath::IsFinite(Target) ? Target : 0.f);
	}
	if (!FMath::IsFinite(Velocity)) Velocity = 0.f;
	if (!(SmoothTimeS > 0.f))
	{
		Velocity = 0.f;
		return Target;
	}
	// 臨界減衰ばねの近似解（行き過ぎない）。
	const float Omega = 2.f / SmoothTimeS;
	// 大きすぎる Dt でも 3 乗が溢れないようにする（その大きさでは目標に着いたのと同じ）。
	const float X = FMath::Min(Omega * Dt, 60.f);
	const float Decay = 1.f / (1.f + X + .48f * X * X + .235f * X * X * X);
	const float Change = Current - Target;
	const float Temp = (Velocity + Omega * Change) * Dt;
	Velocity = (Velocity - Omega * Temp) * Decay;
	float Result = Target + (Change + Temp) * Decay;
	// 目標をまたいだら止める（上からも下からも同じ判定）。
	if ((Target - Current) * (Result - Target) > 0.f)
	{
		Result = Target;
		Velocity = 0.f;
	}
	return Result;
}

float FZankaLeanMath::FovKick(float SpeedCm, float RunSpeedCm, float MaxKickDeg)
{
	if (!(RunSpeedCm > 0.f) || !FMath::IsFinite(SpeedCm) || !FMath::IsFinite(MaxKickDeg)) return 0.f;
	return FMath::Max(0.f, MaxKickDeg) * FMath::SmoothStep(.35f, 1.f, FMath::Max(0.f, SpeedCm) / RunSpeedCm);
}

float FZankaLeanMath::BendLimit(float BendDeg, float KneeDeg, float Compress)
{
	if (!FMath::IsFinite(BendDeg) || !FMath::IsFinite(KneeDeg) || !FMath::IsFinite(Compress) || KneeDeg <= 0.f) return 0.f;
	constexpr float Width = 8.f;
	const float Over = BendDeg - KneeDeg;
	float Excess = 0.f;
	if (Over >= Width)
	{
		Excess = Over;
	}
	else if (Over > -Width)
	{
		const float X = Over + Width;
		Excess = X * X / (4.f * Width);
	}
	return Excess * (1.f - FMath::Clamp(Compress, 0.f, 1.f));
}
