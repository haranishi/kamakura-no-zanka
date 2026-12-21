#pragma once

#include "CoreMinimal.h"

struct ZANKA_API FZankaGaitTuning
{
	float WalkSpeedCm = 150.f;
	float RunSpeedCm = 380.f;
	float CrouchSpeedCm = 90.f;
	float RunStickThreshold = .9f;
	bool bStick = false;
};

struct ZANKA_API FZankaMotionMath
{
	static float ApproachSpeed(float Current, float Target, float Accel, float Decel, float Dt);
	static float TurnToward(float CurrentYawDeg, float TargetYawDeg, float MaxRateDegS, float Dt);
	static float StickResponse(float Raw, float DeadZone, float Expo);
	static float GaitSpeed(float Magnitude, bool bRun, bool bCrouch, const FZankaGaitTuning& Tuning);
	// 会話のカメラの向き（度）。主人公から相手への方角を基準に、横へ OffsetDeg ずらす（相手が主人公の陰に隠れないため）。
	// ずらす側は今の向きに近いほう。二人がほぼ同じ位置なら、今の向きのまま。
	static float ConversationYaw(const FVector2D& Hero, const FVector2D& Focus, float CurrentYawDeg, float OffsetDeg);
};
