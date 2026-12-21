#pragma once

#include "CoreMinimal.h"

namespace ZankaFootIk
{
struct FGround
{
	FVector Point = FVector::ZeroVector;
	FVector Normal = FVector::UpVector;
	bool bHit = false;
};

// 評価中に人物や物理シーンを参照しないよう、同じコマの値をひとまとめにする。
struct FInput
{
	FTransform ComponentToWorld = FTransform::Identity;
	FGround Ground[2];
	double DeltaSeconds = 0.;
	double Alpha = 0.;
	bool bLock = true;
	double PlantSpeedCmS = 25.;
	double MaxPelvisDropCm = 35.;
	double MaxTiltDeg = 35.;
	double PelvisInterpSpeed = 12.;
	// 脚が一直線のとき膝を曲げる向き（人物の前方）。
	FVector Forward = FVector::ForwardVector;
};

struct FLeg
{
	FTransform Upper = FTransform::Identity;
	FTransform Lower = FTransform::Identity;
	FTransform Foot = FTransform::Identity;
};

struct FLocalPose
{
	FTransform Hips = FTransform::Identity;
	FLeg Legs[2];
};

struct FSolution
{
	FVector Knee = FVector::ZeroVector;
	FVector Ankle = FVector::ZeroVector;
};

// 骨の長さは入力の関節間距離を使う。Pole は膝を曲げる方向。極も元の膝の曲がりも無いとき（一直線の脚）は Fallback の向きへ曲げる。
ZANKA_API bool SolveTwoBone(const FVector& Hip, const FVector& Knee, const FVector& Ankle,
	const FVector& Target, const FVector& Pole, FSolution& Out, const FVector& Fallback = FVector::ForwardVector);
ZANKA_API double PelvisDrop(double LeftDeltaCm, double RightDeltaCm, double MaxDropCm);
ZANKA_API FQuat GroundTilt(const FVector& Normal, double MaxDegrees);

struct ZANKA_API FPlant
{
	FVector Anchor = FVector::ZeroVector;
	FVector ReleaseOffset = FVector::ZeroVector;
	double Weight = 0.;
	bool bLocked = false;

	void Step(double SpeedCmS, double LiftCm, double PlantSpeedCmS, double Dt,
		const FVector& GroundedAnkle, bool bCanLock);
	FVector Target(const FVector& GroundedAnkle) const;
};

struct FFootState
{
	FPlant Plant;
	FVector PreviousRawWorld = FVector::ZeroVector;
	bool bSampled = false;
	double LowZ = 0.;
	double FloorDeltaCm = 0.;
	double FloorWeight = 0.;
	FVector FloorNormal = FVector::UpVector;
	FQuat Tilt = FQuat::Identity;
	double MovedCm = 0.;
	double Strength = 0.;
};

struct FState
{
	FFootState Feet[2];
	double DropCm = 0.;
};

// 左右とも解けたときだけ、ポーズと次のコマのための状態を更新する。
ZANKA_API bool Apply(const FInput& Input, FState& State, FLocalPose& Pose);
}
