#include "ZankaAnimInstance.h"

#include "Zanka.h"
#include "ZankaFootIk.h"
#include "ZankaCharacter.h"
#include "ZankaSettings.h"
#include "Animation/AnimInstanceProxy.h"
#include "Animation/AnimMontage.h"
#include "Animation/AnimNode_SequencePlayer.h"
#include "Animation/AnimSequence.h"
#include "Animation/BlendSpace.h"
#include "AnimNodes/AnimNode_BlendSpacePlayer.h"
#include "AnimNodes/AnimNode_Slot.h"
#include "AnimNodes/AnimNode_TwoWayBlend.h"
#include "BoneContainer.h"
#include "CollisionQueryParams.h"
#include "Components/CapsuleComponent.h"
#include "Components/SkeletalMeshComponent.h"
#include "Engine/HitResult.h"
#include "Engine/World.h"
#include "GameFramework/Character.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "HAL/IConsoleManager.h"
#include "ReferenceSkeleton.h"
#include <type_traits>

namespace
{
const FName ZankaActionSlot(TEXT("DefaultSlot"));
TAutoConsoleVariable<int32> CVarZankaIkDebug(TEXT("zanka.ik.debug"), 0, TEXT("足首の補正量と固定の状態を毎秒表示する"));
const FName ZankaHipsName(TEXT("Hips"));
const FName ZankaLegNames[2][4] = {
	{TEXT("LeftUpLeg"), TEXT("LeftLeg"), TEXT("LeftFoot"), TEXT("LeftToeBase")},
	{TEXT("RightUpLeg"), TEXT("RightLeg"), TEXT("RightFoot"), TEXT("RightToeBase")}
};

ZankaFootIk::FGround TraceZankaFoot(const ACharacter& Person, const USkeletalMeshComponent& Mesh, FName Bone)
{
	if (!Person.GetWorld() || Mesh.GetBoneIndex(Bone) == INDEX_NONE) return {};
	const FVector Ankle = Mesh.GetSocketTransform(Bone, RTS_World).GetLocation();
	if (Ankle.ContainsNaN()) return {};

	// ほかの人物のカプセルを足場にしない。測定時と同じ条件で床を選ぶ。
	FCollisionResponseParams Floors(Person.GetCapsuleComponent()->GetCollisionResponseToChannels());
	Floors.CollisionResponse.SetResponse(ECC_Pawn, ECR_Ignore);
	FCollisionQueryParams Query;
	Query.AddIgnoredActor(&Person);
	FHitResult Hit;
	if (!Person.GetWorld()->LineTraceSingleByChannel(Hit, Ankle + FVector(0, 0, 60),
		Ankle - FVector(0, 0, 150), ECC_Pawn, Query, Floors)
		|| Hit.ImpactPoint.ContainsNaN() || Hit.ImpactNormal.ContainsNaN()) return {};
	const FVector Normal = Hit.ImpactNormal.GetSafeNormal();
	if (Normal.Z < .3) return {};
	return {Hit.ImpactPoint, Normal, true};
}

FCompactPoseBoneIndex ZankaPoseIndex(const FBoneContainer& Bones, FName Name)
{
	const int32 MeshIndex = Bones.GetReferenceSkeleton().FindBoneIndex(Name);
	return MeshIndex == INDEX_NONE ? FCompactPoseBoneIndex(INDEX_NONE)
		: Bones.MakeCompactPoseIndex(FMeshPoseBoneIndex(MeshIndex));
}

bool ApplyZankaFeet(FPoseContext& Output, const ZankaFootIk::FInput& Input, ZankaFootIk::FState& State)
{
	if (Output.Pose.GetNumBones() == 0) return false;
	const FBoneContainer& Bones = Output.Pose.GetBoneContainer();
	const FCompactPoseBoneIndex Root = ZankaPoseIndex(Bones, ZankaHipsName);
	// 書き出し時の前提は Hips が根で、左右それぞれが直列の関節。別の骨格や骨を省いた LOD は通さない。
	if (Root.GetInt() != 0) return false;
	FCompactPoseBoneIndex Indices[2][4];
	ZankaFootIk::FLocalPose Local;
	Local.Hips = FTransform(Output.Pose[Root]);
	for (int32 I = 0; I < 2; ++I)
	{
		FCompactPoseBoneIndex Parent = Root;
		for (int32 J = 0; J < 4; ++J)
		{
			const FCompactPoseBoneIndex Index = ZankaPoseIndex(Bones, ZankaLegNames[I][J]);
			if (Index.GetInt() == INDEX_NONE || Bones.GetParentBoneIndex(Index) != Parent) return false;
			Indices[I][J] = Index;
			Parent = Index;
		}
		Local.Legs[I].Upper = FTransform(Output.Pose[Indices[I][0]]);
		Local.Legs[I].Lower = FTransform(Output.Pose[Indices[I][1]]);
		Local.Legs[I].Foot = FTransform(Output.Pose[Indices[I][2]]);
	}
	if (!ZankaFootIk::Apply(Input, State, Local)) return false;

	using FZankaPoseTransform = std::decay_t<decltype(Output.Pose[Root])>;
	Output.Pose[Root] = FZankaPoseTransform(Local.Hips);
	for (int32 I = 0; I < 2; ++I)
	{
		Output.Pose[Indices[I][0]] = FZankaPoseTransform(Local.Legs[I].Upper);
		Output.Pose[Indices[I][1]] = FZankaPoseTransform(Local.Legs[I].Lower);
		Output.Pose[Indices[I][2]] = FZankaPoseTransform(Local.Legs[I].Foot);
	}
	return true;
}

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
		// 斬りが戻る先を構えにして、つなぎに通常の立ち姿が一瞬入るのを防ぐ。
		Stance.A.SetLinkNode(&Gait);
		Stance.B.SetLinkNode(&Guard);
		Stance.Alpha = 0.f;
		Slot.Source.SetLinkNode(&Stance);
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
		if (bLockHorizontal || FootInput.Alpha <= 0. || !ApplyZankaFeet(Output, FootInput, FootState))
		{
			// 転がりの前の足場に、復帰後の足を固定しない。
			FootState = ZankaFootIk::FState{};
		}
		return true;
	}

	FAnimNode_BlendSpacePlayer_Standalone Standing;
	FAnimNode_SequencePlayer_Standalone Crouching;
	FAnimNode_TwoWayBlend Gait;
	FAnimNode_SequencePlayer_Standalone Guard;
	FAnimNode_TwoWayBlend Stance;
	FAnimNode_Slot Slot;
	bool bLockHorizontal = false;
	ZankaFootIk::FInput FootInput;
	ZankaFootIk::FState FootState;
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

void UZankaAnimInstance::SetGuardClip(UAnimSequence* Clip)
{
	GuardAsset = Clip;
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
		Proxy.Guard.SetSequence(GuardAsset);
		Proxy.Guard.SetLoopAnimation(true);
		bAssetsChanged = false;
	}
	Proxy.bLockHorizontal = bPendingLock;
	// 転がりの移動速度で歩かせると、静止していても終わり際だけ一歩出る。
	Proxy.Standing.SetPosition(FVector(bPendingLock ? 0.f : PendingSpeed, 0, 0));
	Proxy.Standing.SetPlayRate(PendingRate);
	Proxy.Crouching.SetPlayRate(bPendingLock ? 0.f : PendingCrouchRate);
	Proxy.Gait.Alpha = PendingCrouchWeight;

	ZankaFootIk::FInput& Feet = Proxy.FootInput;
	const UZankaSettings& Settings = *UZankaSettings::Get();
	const USkeletalMeshComponent* Mesh = GetOwningComponent();
	const ACharacter* Person = Mesh ? Cast<ACharacter>(Mesh->GetOwner()) : nullptr;
	const AZankaCharacter* Hero = Cast<AZankaCharacter>(Person);
	// 差し込み口が斬りで埋まった時点で、下の動きを構えのループへ替える。
	if (Hero && GuardAsset && Hero->WantsGuardPose()) Proxy.Stance.Alpha = 1.f;
	else Proxy.Stance.Alpha = FMath::Max(0.f, Proxy.Stance.Alpha - DeltaSeconds / .3f);
	const UCharacterMovementComponent* Move = Person ? Person->GetCharacterMovement() : nullptr;
	Feet.DeltaSeconds = FMath::IsFinite(DeltaSeconds) && DeltaSeconds > 0.f ? DeltaSeconds : 0.;
	// 前転中だけは開始コマから腰の水平固定を優先する。
	if (!Settings.FootIk || bPendingLock || !Move)
	{
		Feet.Alpha = 0.;
		return;
	}
	// 斬りはその場の動作。踏み込み中も足場の追従と支持脚の固定を続ける。
	const bool bWalking = (!Action || (Hero && Hero->IsCutting())) && Move->MovementMode == MOVE_Walking;
	Feet.Alpha = FMath::Clamp(Feet.Alpha + (bWalking ? 1. : -1.) * Feet.DeltaSeconds / .1, 0., 1.);
	if (Feet.Alpha <= 0.) return;
	Feet.ComponentToWorld = Mesh->GetComponentTransform();
	Feet.bLock = Settings.FootLock && bWalking;
	Feet.PlantSpeedCmS = Settings.FootPlantSpeedCmS;
	Feet.MaxPelvisDropCm = Settings.FootIkMaxPelvisDropCm;
	Feet.MaxTiltDeg = Settings.FootIkMaxTiltDeg;
	Feet.PelvisInterpSpeed = Settings.FootIkPelvisInterpSpeed;
	Feet.Forward = Person->GetActorForwardVector();
	for (int32 I = 0; I < 2; ++I)
	{
		Feet.Ground[I] = bWalking ? TraceZankaFoot(*Person, *Mesh, ZankaLegNames[I][2]) : ZankaFootIk::FGround{};
	}
}

void UZankaAnimInstance::NativePostEvaluateAnimation()
{
	Super::NativePostEvaluateAnimation();
	// 評価が終わったあとのゲームスレッドで読む（診断の表示用）。
	FZankaAnimProxy& Proxy = GetProxyOnGameThread<FZankaAnimProxy>();
	CachedGaitTime = Proxy.Gait.Alpha > .5f ? Proxy.Crouching.GetAccumulatedTime() : Proxy.Standing.GetAccumulatedTime();
	IkDebugElapsed += Proxy.FootInput.DeltaSeconds;
	if (IkDebugElapsed >= 1.)
	{
		IkDebugElapsed = 0.;
		if (CVarZankaIkDebug.GetValueOnGameThread() == 1)
		{
			const auto& Left = Proxy.FootState.Feet[0];
			const auto& Right = Proxy.FootState.Feet[1];
			UE_LOG(LogZanka, Display, TEXT("ZANKA_IK %s left_cm=%.2f left_lock=%d left_alpha=%.2f right_cm=%.2f right_lock=%d right_alpha=%.2f drop_cm=%.2f floor_left_cm=%.2f floor_right_cm=%.2f"),
				*GetNameSafe(GetOwningActor()), Left.MovedCm, int32(Left.Plant.bLocked), Left.Strength,
				Right.MovedCm, int32(Right.Plant.bLocked), Right.Strength,
				Proxy.FootState.DropCm, Left.FloorDeltaCm, Right.FloorDeltaCm);
			if (const USkeletalMeshComponent* Body = GetOwningComponent())
			{
				const ACharacter* Owner = Cast<ACharacter>(Body->GetOwner());
				UE_LOG(LogZanka, Display, TEXT("ZANKA_IK_BODY mesh_z=%.2f actor_z=%.2f mesh_rel_z=%.2f capsule_hh=%.2f crouched=%d move_mode=%d"),
					Body->GetComponentLocation().Z, Owner ? Owner->GetActorLocation().Z : 0., Body->GetRelativeLocation().Z,
					Owner ? Owner->GetCapsuleComponent()->GetScaledCapsuleHalfHeight() : 0., Owner ? int32(Owner->bIsCrouched) : -1,
					Owner && Owner->GetCharacterMovement() ? int32(Owner->GetCharacterMovement()->MovementMode.GetValue()) : -1);
			}
		}
	}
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
