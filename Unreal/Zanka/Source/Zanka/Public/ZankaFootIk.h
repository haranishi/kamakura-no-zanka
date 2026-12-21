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
	// 立ちと屈みを混ぜている間。骨の角度を混ぜた姿勢は足が地面より 10 cm ほど沈むので、その高さを最低点として覚えない。
	bool bPoseBlend = false;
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
	FTransform Ball = FTransform::Identity;
	bool bBall = false;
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

struct ZANKA_API FLowWindow
{
	void Push(double HeightCm, double Dt);
	double Min() const;
	void Reset() { Current = INDEX_NONE; }

private:
	static constexpr int32 Count = 16;
	double Lows[Count]{};
	double Elapsed = 0.;
	int32 Current = INDEX_NONE;
};

struct FSupport
{
	FVector Ankle = FVector::ZeroVector;
	FVector Ball = FVector::ZeroVector;
	double AnkleSpeedCmS = 0.;
	double BallSpeedCmS = 0.;
	double AnkleLiftCm = 0.;
	double BallLiftCm = 0.;
};

struct ZANKA_API FPlant
{
	FVector2D Anchor = FVector2D::ZeroVector;
	FVector2D ReleaseOffset = FVector2D::ZeroVector;
	double Weight = 0.;
	bool bLocked = false;
	bool bOnBall = false;

	void Step(const FSupport& Foot, double PlantSpeedCmS, double Dt, bool bCanLock);
	FVector2D Offset() const;
};

struct FFootState
{
	FPlant Plant;
	FVector PreviousRawWorld = FVector::ZeroVector;
	FVector PreviousBallWorld = FVector::ZeroVector;
	bool bSampled = false;
	FLowWindow AnkleLow, BallLow;
	double FloorDeltaCm = 0.;
	double FloorWeight = 0.;
	FVector FloorNormal = FVector::UpVector;
	FQuat Tilt = FQuat::Identity;
	double MovedCm = 0.;
	double Strength = 0.;
	// 診断用（zanka.ik.debug 2）。固定の判定に使った補正前の値。
	double RawSpeedCmS = 0.;
	double LiftCm = 0.;
	double BallLiftCm = 0.;
};

struct FState
{
	FFootState Feet[2];
	double DropCm = 0.;
};

// 左右とも解けたときだけ、ポーズと次のコマのための状態を更新する。
ZANKA_API bool Apply(const FInput& Input, FState& State, FLocalPose& Pose);
}
