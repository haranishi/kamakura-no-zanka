#include "ZankaAnimInstance.h"

#include "Animation/AnimInstanceProxy.h"
#include "Animation/AnimMontage.h"
#include "Animation/AnimNode_SequencePlayer.h"
#include "Animation/AnimSequence.h"
#include "Animation/BlendSpace.h"
#include "AnimNodes/AnimNode_BlendSpacePlayer.h"
#include "AnimNodes/AnimNode_Slot.h"
#include "AnimNodes/AnimNode_TwoWayBlend.h"

namespace
{
const FName ZankaActionSlot(TEXT("DefaultSlot"));

// UE 5.8 の前提。生成クラスを持たないため、値を自身で保持する Standalone のプレイヤーを使う。
// GetCustomRootNode から通常の初期化・骨キャッシュ・同期付き更新を通す。ノードへの書き込みは
// UZankaAnimInstance::NativeUpdateAnimation（評価の直前・ゲームスレッド）だけに限る。
struct FZankaAnimProxy final : FAnimInstanceProxy
{
	explicit FZankaAnimProxy(UAnimInstance* Instance) : FAnimInstanceProxy(Instance)
	{
		Gait.A.SetLinkNode(&Standing);
		Gait.B.SetLinkNode(&Crouching);
		Gait.Alpha = 0.f;
		Slot.SlotName = ZankaActionSlot;
		Slot.bAlwaysUpdateSourcePose = true;
		Slot.Source.SetLinkNode(&Gait);
	}

	virtual FAnimNode_Base* GetCustomRootNode() override { return &Slot; }

	virtual bool Evaluate(FPoseContext& Output) override
	{
		Slot.Evaluate_AnyThread(Output);
		// Roll_Dodge の親骨 Hips は約 360 cm 進む。カプセルと二重に進まないよう、
		// 前転の回転と上下動だけを残す。通常の歩きや刀の動きには適用しない。
		if (bLockHorizontal && Output.Pose.GetNumBones() > 0)
		{
			auto& Hips = Output.Pose[FCompactPoseBoneIndex(0)];
			auto Offset = Hips.GetTranslation();
			Offset.X = Offset.Y = 0;
			Hips.SetTranslation(Offset);
		}
		return true;
	}

	FAnimNode_BlendSpacePlayer_Standalone Standing;
	FAnimNode_SequencePlayer_Standalone Crouching;
	FAnimNode_TwoWayBlend Gait;
	FAnimNode_Slot Slot;
	bool bLockHorizontal = false;
};
}

FAnimInstanceProxy* UZankaAnimInstance::CreateAnimInstanceProxy()
{
	return new FZankaAnimProxy(this);
}

void UZankaAnimInstance::DestroyAnimInstanceProxy(FAnimInstanceProxy* InProxy)
{
	delete static_cast<FZankaAnimProxy*>(InProxy);
}

void UZankaAnimInstance::Configure(UBlendSpace* Blend, UAnimSequence* CrouchWalk)
{
	SetRootMotionMode(ERootMotionMode::NoRootMotionExtraction);
	StandingAsset = Blend;
	CrouchAsset = CrouchWalk;
	bAssetsChanged = true;
}

void UZankaAnimInstance::NativeUpdateAnimation(float DeltaSeconds)
{
	Super::NativeUpdateAnimation(DeltaSeconds);
	// 評価スレッドは、このあとの更新・評価でだけプロキシを読む。書くのはここだけ。
	FZankaAnimProxy& Proxy = GetProxyOnGameThread<FZankaAnimProxy>();
	if (bAssetsChanged)
	{
		Proxy.Standing.SetBlendSpace(StandingAsset);
		Proxy.Standing.SetLoop(true);
		Proxy.Crouching.SetSequence(CrouchAsset);
		Proxy.Crouching.SetLoopAnimation(true);
		bAssetsChanged = false;
	}
	Proxy.bLockHorizontal = bPendingLock;
	// 転がりの移動速度で歩かせると、静止していても終わり際だけ一歩出る。
	Proxy.Standing.SetPosition(FVector(bPendingLock ? 0.f : PendingSpeed, 0, 0));
	Proxy.Standing.SetPlayRate(PendingRate);
	Proxy.Crouching.SetPlayRate(bPendingLock ? 0.f : PendingCrouchRate);
	Proxy.Gait.Alpha = PendingCrouchWeight;
}

void UZankaAnimInstance::NativePostEvaluateAnimation()
{
	Super::NativePostEvaluateAnimation();
	// 評価が終わったあとのゲームスレッドで読む（診断の表示用）。
	FZankaAnimProxy& Proxy = GetProxyOnGameThread<FZankaAnimProxy>();
	CachedGaitTime = Proxy.Gait.Alpha > .5f ? Proxy.Crouching.GetAccumulatedTime() : Proxy.Standing.GetAccumulatedTime();
}

void UZankaAnimInstance::SetGait(float Speed, float Rate, float CrouchWeight, float CrouchRate)
{
	PendingSpeed = Speed;
	PendingRate = Rate;
	PendingCrouchWeight = CrouchWeight;
	PendingCrouchRate = CrouchRate;
}

float UZankaAnimInstance::GaitTime()
{
	return CachedGaitTime;
}

float UZankaAnimInstance::PlayAction(UAnimSequence* Clip, float BlendIn, float BlendOut, float PlayRate, bool bLockHorizontal)
{
	if (!Clip || !FMath::IsFinite(PlayRate) || PlayRate <= 0.f || Clip->GetPlayLength() <= 0.f) return 0.f;
	UAnimMontage* Montage = PlaySlotAnimationAsDynamicMontage(Clip, ZankaActionSlot,
		FMath::Max(0.f, BlendIn), FMath::Max(0.f, BlendOut), PlayRate, 1);
	if (!Montage) return 0.f;
	Action = Montage;
	FOnMontageEnded End;
	End.BindUObject(this, &UZankaAnimInstance::ActionEnded);
	Montage_SetEndDelegate(End, Montage);
	bPendingLock = bLockHorizontal;
	return Clip->GetPlayLength() / PlayRate;
}

void UZankaAnimInstance::ActionEnded(UAnimMontage* Montage, bool)
{
	// ブレンドアウトの開始時に解除すると、まだ混ざっている腰の移動が一瞬だけ現れる。
	if (Action != Montage) return;
	Action = nullptr;
	bPendingLock = false;
}

void UZankaAnimInstance::StopAction(float BlendOut)
{
	if (Action) Montage_Stop(BlendOut, Action);
}
