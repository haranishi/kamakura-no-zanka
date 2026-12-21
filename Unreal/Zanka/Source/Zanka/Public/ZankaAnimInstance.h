#pragma once

#include "CoreMinimal.h"
#include "Animation/AnimInstance.h"
#include "ZankaLeanMath.h"
#include "ZankaAnimInstance.generated.h"

class UAnimSequence;
class UBlendSpace;

UCLASS(Transient)
class ZANKA_API UZankaAnimInstance : public UAnimInstance
{
	GENERATED_BODY()

public:
	void Configure(UBlendSpace* Blend, UAnimSequence* CrouchWalk, UAnimSequence* CrouchIdle);
	void SetGuardClip(UAnimSequence* Clip);
	void SetGait(float Speed, float Rate, float CrouchWeight, float CrouchRate);
	float GaitTime();
	float PlayAction(UAnimSequence* Clip, float BlendIn, float BlendOut, float PlayRate, bool bLockHorizontal = false);
	void StopAction(float BlendOut);
	void HoldAction(float ClipTime);
	void SetActionRate(float Rate);

protected:
	virtual FAnimInstanceProxy* CreateAnimInstanceProxy() override;
	virtual void DestroyAnimInstanceProxy(FAnimInstanceProxy* InProxy) override;
	// ゲームスレッドの更新の直前に、ためておいた指定を評価側（プロキシ）へまとめて渡す。
	virtual void NativeUpdateAnimation(float DeltaSeconds) override;
	virtual void NativePostEvaluateAnimation() override;

private:
	void ActionEnded(UAnimMontage* Montage, bool bInterrupted);
	UPROPERTY(Transient) TObjectPtr<UAnimMontage> Action;
	// 評価側のノードは UObject ではなく GC に見えないため、ここで強く参照しておく。
	UPROPERTY(Transient) TObjectPtr<UBlendSpace> StandingAsset;
	UPROPERTY(Transient) TObjectPtr<UAnimSequence> CrouchAsset;
	UPROPERTY(Transient) TObjectPtr<UAnimSequence> CrouchIdleAsset;

	// 外から呼ばれる関数は、評価と同時に走りうるので、プロキシを直接は書かない。ここへためる。
	UPROPERTY(Transient) TObjectPtr<UAnimSequence> GuardAsset;
	float PendingSpeed = 0.f;
	float PendingRate = 1.f;
	float PendingCrouchWeight = 0.f;
	float PendingCrouchRate = 0.f;
	bool bPendingLock = false;
	bool bAssetsChanged = true;
	// 体の傾き（前傾・曲がりの内傾・上半身の遅れ）。ゲームスレッドでなめらかに追い、結果だけを評価側へ渡す。
	FZankaLean LeanPose;
	FZankaLean LeanVelocity;
	float LeanWeight = 0.f;
	float BendWeight = 0.f;
	float LeanPrevSpeed = 0.f;
	float LeanPrevYaw = 0.f;
	bool bLeanPrimed = false;
	float CachedGaitTime = 0.f;
	double IkDebugElapsed = 0.;
};
