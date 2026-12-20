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
};
