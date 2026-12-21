#pragma once

#include "CoreMinimal.h"

namespace ZankaDefaults
{
	inline constexpr float RunSpeedCm = 500.f;
}

enum class EZankaRollDecision : uint8
{
	Ready, Locked, Rolling, Cooldown, Airborne, NoHeadroom
};

struct ZANKA_API FZankaRollState
{
	EZankaRollDecision Check(bool bLocked, bool bGrounded, bool bHeadroom) const;
	bool IsRolling() const { return Remaining > 0.f; }
	void Start(float Duration);
	bool Advance(float Dt);
	void Finish();

private:
	float Remaining = 0.f;
	float Cooldown = 0.f;
};

struct ZANKA_API FZankaGaitTuning
{
	float WalkSpeedCm = 150.f;
	float RunSpeedCm = ZankaDefaults::RunSpeedCm;
	float CrouchSpeedCm = 90.f;
	float RunStickThreshold = .9f;
	bool bStick = false;
};

struct ZANKA_API FZankaMotionMath
{
	static float StepCrouch(float Alpha, bool bCrouched, float Dt);
	static float CrouchRate(float SpeedCm, float CrouchSpeedCm, float FullRate);
	// 立ち歩き・走りの足の滑りを抑える再生倍率の補正。歩きの速さでは WalkScale、走りの速さでは RunScale、間は直線でつなぐ。
	// 実測（zanka.motion.measure の recommended_*_stride_scale）の値を設定に入れる。範囲が逆なら WalkScale のまま。
	static float StrideScale(float SpeedCm, float WalkSpeedCm, float RunSpeedCm, float WalkScale, float RunScale);
	static float ApproachSpeed(float Current, float Target, float Accel, float Decel, float Dt);
	static float TurnToward(float CurrentYawDeg, float TargetYawDeg, float MaxRateDegS, float Dt);
	// 向きをなめらかに変える。角速度に角加速度の上限を掛け、目標が近づくと残り角度 ÷ EaseS の速さまで落とす（始まりも終わりも急に動かない）。
	// YawVelDegS は呼び出し側が持つ状態。行き過ぎず、目標に着いたら角速度を 0 にする。
	static float SmoothTurn(float CurrentYawDeg, float TargetYawDeg, float& YawVelDegS, float MaxRateDegS, float AccelDegS2, float EaseS, float Dt);
	static float StickResponse(float Raw, float DeadZone, float Expo);
	static float GaitSpeed(float Magnitude, bool bRun, bool bCrouch, const FZankaGaitTuning& Tuning);
	// 会話のカメラの向き（度）。主人公から相手への方角を基準に、横へ OffsetDeg ずらす（相手が主人公の陰に隠れないため）。
	// ずらす側は今の向きに近いほう。二人がほぼ同じ位置なら、今の向きのまま。
	static float ConversationYaw(const FVector2D& Hero, const FVector2D& Focus, float CurrentYawDeg, float OffsetDeg);
};
