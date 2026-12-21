#include "ZankaAnimInstance.h"

#include "Zanka.h"
#include "ZankaFootIk.h"
#include "ZankaLeanMath.h"
#include "ZankaCharacter.h"
#include "ZankaSettings.h"
#include "ZankaSkeleton.h"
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

struct FZankaPelvis
{
	FCompactPoseBoneIndex Index{INDEX_NONE};
	FTransform Parent = FTransform::Identity;
	FTransform Component = FTransform::Identity;
};

bool ApplyZankaFeet(FPoseContext& Output, const FZankaSkeleton& Rig, const FZankaPelvis& Hips,
	const ZankaFootIk::FInput& Input, ZankaFootIk::FState& State)
{
	const FBoneContainer& Bones = Output.Pose.GetBoneContainer();
	FCompactPoseBoneIndex Indices[2][3];
	ZankaFootIk::FLocalPose Local;
	Local.Hips = Hips.Component;
	for (int32 I = 0; I < 2; ++I)
	{
		FCompactPoseBoneIndex Parent = Hips.Index;
		for (int32 J = 0; J < 3; ++J)
		{
			const FCompactPoseBoneIndex Index = ZankaPoseIndex(Bones, Rig.Legs[I][J]);
			if (Index.GetInt() == INDEX_NONE || Bones.GetParentBoneIndex(Index) != Parent) return false;
			Indices[I][J] = Index;
			Parent = Index;
		}
		Local.Legs[I].Upper = FTransform(Output.Pose[Indices[I][0]]);
		Local.Legs[I].Lower = FTransform(Output.Pose[Indices[I][1]]);
		Local.Legs[I].Foot = FTransform(Output.Pose[Indices[I][2]]);
		const FCompactPoseBoneIndex Ball = ZankaPoseIndex(Bones, Rig.Legs[I][3]);
		if (Ball.GetInt() != INDEX_NONE && Bones.GetParentBoneIndex(Ball) == Parent)
		{
			Local.Legs[I].Ball = FTransform(Output.Pose[Ball]);
			Local.Legs[I].bBall = true;
		}
	}
	if (!ZankaFootIk::Apply(Input, State, Local)) return false;

	// IK はメッシュ基準で腰を下げる。根を動かすと脚以外の独立した骨まで下がる。
	using FZankaPoseTransform = std::decay_t<decltype(Output.Pose[Hips.Index])>;
	Output.Pose[Hips.Index] = FZankaPoseTransform(Local.Hips.GetRelativeTransform(Hips.Parent));
	for (int32 I = 0; I < 2; ++I)
	{
		Output.Pose[Indices[I][0]] = FZankaPoseTransform(Local.Legs[I].Upper);
		Output.Pose[Indices[I][1]] = FZankaPoseTransform(Local.Legs[I].Lower);
		Output.Pose[Indices[I][2]] = FZankaPoseTransform(Local.Legs[I].Foot);
	}
	return true;
}

// 体の座標系（X が前・Y が右・Z が上）で骨を回す。親の回転を挟んで局所の回転へ直し、子は動かさず親について行かせる。
// 前へ倒す = Y 軸まわりの正、右へ倒す = X 軸まわりの負、右を向く = Z 軸まわりの正（UE の左手系）。
bool ApplyZankaLean(FPoseContext& Output, const FZankaSkeleton& Rig, const FZankaPelvis& Hips,
	const FZankaLean& Lean, float Weight, float AxisYawDeg, float BendKneeDeg, float BendCompress, float BendWeight)
{
	if (Weight <= 0.f && (BendKneeDeg <= 0.f || BendWeight <= 0.f)) return false;
	const FBoneContainer& Bones = Output.Pose.GetBoneContainer();
	const int32 Count = Rig.Upper.Num();
	TArray<FCompactPoseBoneIndex, TInlineAllocator<8>> Indices;
	FCompactPoseBoneIndex Parent = Hips.Index;
	for (int32 I = 0; I < Count; ++I)
	{
		const FCompactPoseBoneIndex Index = ZankaPoseIndex(Bones, Rig.Upper[I].Name);
		if (Index.GetInt() == INDEX_NONE || Bones.GetParentBoneIndex(Index) != Parent) return false;
		Indices.Add(Index);
		Parent = Index;
	}
	using FRot = std::decay_t<decltype(Output.Pose[Hips.Index].GetRotation())>;
	FQuat ParentCs = Hips.Component.GetRotation();
	const float W = FMath::DegreesToRadians(1.f) * FMath::Clamp(Weight, 0.f, 1.f);
	// 人物の前（X）と右（Y）を、体の座標系で表した軸。
	const FQuat Frame(FVector::ZAxisVector, FMath::DegreesToRadians(AxisYawDeg));
	const FVector ForwardAxis = Frame.RotateVector(FVector::XAxisVector);
	const FVector RightAxis = Frame.RotateVector(FVector::YAxisVector);
	// 斬りのあとに背中が深く折れる（お辞儀のように見える）のを、深すぎる分だけ背骨で戻す。
	// 腰から頭へのベクトルが真上から前へ何度倒れているかを、傾きを足す前の姿勢で測る。
	float LimitRad = 0.f;
	if (BendKneeDeg > 0.f && BendWeight > 0.f)
	{
		FQuat Cs = ParentCs;
		FVector Pos = Hips.Component.GetTranslation();
		const FVector HipsPos = Pos;
		for (int32 I = 0; I < Count; ++I)
		{
			const auto& Bone = Output.Pose[Indices[I]];
			Pos += Cs.RotateVector(FVector(Bone.GetTranslation()));
			Cs = Cs * FQuat(Bone.GetRotation());
		}
		const FVector Up = Pos - HipsPos;
		// 90° を超えて折れても角度が反転しない（Up.Z が負になっても 90° で頭打ち）。
		const float BendDeg = FMath::RadiansToDegrees(FMath::Atan2(FVector::DotProduct(Up, ForwardAxis), FMath::Max(Up.Z, 1.f)));
		LimitRad = FMath::DegreesToRadians(FZankaLeanMath::BendLimit(BendDeg, BendKneeDeg, BendCompress)) * FMath::Clamp(BendWeight, 0.f, 1.f);
	}
	for (int32 I = 0; I < Count; ++I)
	{
		const FZankaLeanBone& B = Rig.Upper[I];
		const FQuat Delta = FQuat(FVector::ZAxisVector, W * (Lean.TwistDeg * B.Twist + Lean.LeadDeg * B.Lead))
			* FQuat(ForwardAxis, -W * Lean.RollDeg * B.Roll)
			* FQuat(RightAxis, W * Lean.PitchDeg * B.Pitch - LimitRad * B.Limit);
		auto& Bone = Output.Pose[Indices[I]];
		const FQuat Local = FQuat(Bone.GetRotation());
		FQuat NewLocal = ParentCs.Inverse() * Delta * ParentCs * Local;
		NewLocal.Normalize();
		Bone.SetRotation(FRot(NewLocal));
		ParentCs = ParentCs * NewLocal;
	}
	return true;
}

// 生成クラスを持たないため、値を自身で保持する Standalone のプレイヤーを使う。
// GetCustomRootNode から通常の初期化・骨キャッシュ・同期付き更新を通す。ノードへの書き込みは
// UZankaAnimInstance::NativeUpdateAnimation（評価の直前・ゲームスレッド）だけに限る。
struct FZankaAnimProxy final : FAnimInstanceProxy
{
	explicit FZankaAnimProxy(UAnimInstance* Instance) : FAnimInstanceProxy(Instance)
	{
		LowGait.A.SetLinkNode(&CrouchIdle);
		LowGait.B.SetLinkNode(&Crouching);
		LowGait.Alpha = 1.f;
		Gait.A.SetLinkNode(&Standing);
		Gait.B.SetLinkNode(&LowGait);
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
		if (!AdjustPose(Output)) FootState = ZankaFootIk::FState{};
		return true;
	}

	bool AdjustPose(FPoseContext& Output)
	{
		if (!Rig || Output.Pose.GetNumBones() == 0) return false;
		const FBoneContainer& Bones = Output.Pose.GetBoneContainer();
		const FCompactPoseBoneIndex Root = ZankaPoseIndex(Bones, Rig->Root);
		if (Root.GetInt() == INDEX_NONE) return false;
		// 水平移動はカプセルが担う。旧体の腰の揺れは前転以外で残す。
		if (Rig->IsManny() || bLockHorizontal)
		{
			auto& Base = Output.Pose[Root];
			auto Offset = Base.GetTranslation();
			Offset.X = Offset.Y = 0;
			Base.SetTranslation(Offset);
		}
		// 前転や踏み込みの前の足場に、復帰後の足を固定しない。
		if (bLockHorizontal) return false;
		FZankaPelvis Hips;
		Hips.Index = ZankaPoseIndex(Bones, Rig->Hips);
		if (Hips.Index.GetInt() == INDEX_NONE) return false;
		if (Hips.Index != Root)
		{
			if (Bones.GetParentBoneIndex(Hips.Index) != Root) return false;
			Hips.Parent = FTransform(Output.Pose[Root]);
		}
		Hips.Component = FTransform(Output.Pose[Hips.Index]) * Hips.Parent;
		ApplyZankaLean(Output, *Rig, Hips, Lean, LeanWeight, LeanAxisYawDeg, BendKneeDeg, BendCompress, BendWeight);
		return FootInput.Alpha > 0. && ApplyZankaFeet(Output, *Rig, Hips, FootInput, FootState);
	}

	const FZankaSkeleton* Rig = nullptr;
	FAnimNode_BlendSpacePlayer_Standalone Standing;
	FAnimNode_SequencePlayer_Standalone CrouchIdle;
	FAnimNode_SequencePlayer_Standalone Crouching;
	FAnimNode_TwoWayBlend LowGait;
	FAnimNode_TwoWayBlend Gait;
	FAnimNode_SequencePlayer_Standalone Guard;
	FAnimNode_TwoWayBlend Stance;
	FAnimNode_Slot Slot;
	bool bLockHorizontal = false;
	FZankaLean Lean;
	float LeanWeight = 0.f;
	float LeanAxisYawDeg = 0.f;
	float BendKneeDeg = 0.f;
	float BendCompress = .3f;
	float BendWeight = 0.f;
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

void UZankaAnimInstance::Configure(UBlendSpace* Blend, UAnimSequence* CrouchWalk, UAnimSequence* CrouchIdle)
{
	const FZankaSkeleton* Rig = FZankaSkeleton::Find(GetOwningComponent());
	SetRootMotionMode(Rig && Rig->IsManny() ? ERootMotionMode::RootMotionFromMontagesOnly : ERootMotionMode::NoRootMotionExtraction);
	StandingAsset = Blend;
	CrouchAsset = CrouchWalk;
	CrouchIdleAsset = CrouchIdle;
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
		Proxy.CrouchIdle.SetSequence(CrouchIdleAsset);
		Proxy.CrouchIdle.SetLoopAnimation(true);
		Proxy.Guard.SetSequence(GuardAsset);
		Proxy.Guard.SetLoopAnimation(true);
		bAssetsChanged = false;
	}
	Proxy.bLockHorizontal = bPendingLock;
	// 転がりの移動速度で歩かせると、静止していても終わり際だけ一歩出る。
	// 速さは遅らせずにそのまま渡す。遅らせると、加減速のあいだ脚の動きが体の速さに合わず、足が地面を滑る
	// （2026-12-21 の測定: 歩きの滑り 0.7→5.8cm・走り 1.8→11.5cm・止まりの足の流れ 0→14cm。止まる最後の 1 コマの足の飛びは約 2cm）。
	Proxy.Standing.SetPosition(FVector(bPendingLock ? 0.f : PendingSpeed, 0, 0));
	Proxy.Standing.SetPlayRate(PendingRate);
	Proxy.Crouching.SetPlayRate(bPendingLock ? 0.f : PendingCrouchRate);
	// 屈み待機のない体では歩きの姿勢を止めて使う。
	Proxy.LowGait.Alpha = CrouchIdleAsset ? FMath::SmoothStep(0.f, 45.f, bPendingLock ? 0.f : PendingSpeed) : 1.f;
	Proxy.Gait.Alpha = PendingCrouchWeight;

	ZankaFootIk::FInput& Feet = Proxy.FootInput;
	const UZankaSettings& Settings = *UZankaSettings::Get();
	const USkeletalMeshComponent* Mesh = GetOwningComponent();
	Proxy.Rig = FZankaSkeleton::Find(Mesh);
	const ACharacter* Person = Mesh ? Cast<ACharacter>(Mesh->GetOwner()) : nullptr;
	const AZankaCharacter* Hero = Cast<AZankaCharacter>(Person);
	// 差し込み口が斬りで埋まった時点で、下の動きを構えのループへ替える。
	if (Hero && GuardAsset && Hero->WantsGuardPose()) Proxy.Stance.Alpha = 1.f;
	else Proxy.Stance.Alpha = FMath::Max(0.f, Proxy.Stance.Alpha - DeltaSeconds / .3f);
	const UCharacterMovementComponent* Move = Person ? Person->GetCharacterMovement() : nullptr;
	if (Person)
	{
		// 速さ・加減速・向きの変わる速さから傾きの目標を出し、臨界減衰でなめらかに追う。斬り・構え・前転のあいだは載せない。
		// 時間が進んでいないコマ（初期化・休止）では傾きを動かさない。
		const bool bAdvance = FMath::IsFinite(DeltaSeconds) && DeltaSeconds > 1e-4f;
		const float Dt = bAdvance ? DeltaSeconds : 1.f / 60.f;
		const float Speed = Person->GetVelocity().Size2D();
		const float Yaw = Person->GetActorRotation().Yaw;
		const float TurnStep = bLeanPrimed ? FMath::FindDeltaAngleDegrees(LeanPrevYaw, Yaw) : 0.f;
		// 1 コマで 40 度を超える向きの変化は、斬りの開始などの瞬間移動。回る動きとは見ないで捻りを起こさない。
		const float Accel = (bLeanPrimed && bAdvance) ? FMath::Clamp((Speed - LeanPrevSpeed) / Dt, -3000.f, 3000.f) : 0.f;
		const float YawRate = (bLeanPrimed && bAdvance && FMath::Abs(TurnStep) <= 40.f) ? FMath::Clamp(TurnStep / Dt, -900.f, 900.f) : 0.f;
		LeanPrevSpeed = Speed;
		LeanPrevYaw = Yaw;
		bLeanPrimed = true;
		FZankaLeanTuning Tuning;
		// 同行者の上体は従来の走速を基準にする。
		Tuning.RunSpeedCm = Hero ? Settings.RunSpeedCm : 380.f;
		const FZankaLean Goal = FZankaLeanMath::Target(Speed, Accel, YawRate, Tuning);
		constexpr float SmoothS = .14f;
		const float StepS = bAdvance ? Dt : 0.f;
		LeanPose.PitchDeg = FZankaLeanMath::SmoothDamp(LeanPose.PitchDeg, Goal.PitchDeg, LeanVelocity.PitchDeg, SmoothS, StepS);
		LeanPose.RollDeg = FZankaLeanMath::SmoothDamp(LeanPose.RollDeg, Goal.RollDeg, LeanVelocity.RollDeg, SmoothS, StepS);
		LeanPose.TwistDeg = FZankaLeanMath::SmoothDamp(LeanPose.TwistDeg, Goal.TwistDeg, LeanVelocity.TwistDeg, SmoothS * .8f, StepS);
		LeanPose.LeadDeg = FZankaLeanMath::SmoothDamp(LeanPose.LeadDeg, Goal.LeadDeg, LeanVelocity.LeadDeg, SmoothS * .6f, StepS);
		// 斬りや前転が始まったら 0.1 秒で外す（頭と首の捻りが斬りの動きに残らないように）。戻すときは 0.25 秒。
		const bool bBusy = Action || bPendingLock;
		const float Wanted = bBusy ? 0.f : FMath::Clamp(1.f - Proxy.Stance.Alpha, 0.f, 1.f);
		LeanWeight = FMath::FInterpConstantTo(LeanWeight, Wanted, StepS, bBusy ? 1.f / .1f : 1.f / .25f);
		Proxy.Lean = LeanPose;
		Proxy.LeanWeight = LeanWeight * FMath::Clamp(Settings.LeanScale, 0.f, 2.f);
		// 体の座標系の「前」は、人物の向きに合わせる回転の逆。
		Proxy.LeanAxisYawDeg = Mesh ? -Mesh->GetRelativeRotation().Yaw : 0.f;
		// 折れの上限は、主人公が斬り・構えのあいだだけ（NPC のお辞儀や屈み歩きは自然なまま）。入りと戻りは 0.12 秒で重みを動かす。
		// 構えが解けていく途中（Stance.Alpha が残る間）と、斬りの動きが流れている間も含める。
		const bool bSwordPose = Hero && Proxy.Rig && !Proxy.Rig->IsManny() && (Hero->IsCutting() || Hero->WantsGuardPose() || Proxy.Stance.Alpha > 0.f || Action);
		BendWeight = FMath::FInterpConstantTo(BendWeight, bSwordPose ? 1.f : 0.f, StepS, 1.f / .12f);
		Proxy.BendKneeDeg = Settings.BendLimitKneeDeg;
		Proxy.BendCompress = Settings.BendLimitCompress;
		Proxy.BendWeight = BendWeight;
	}
	Feet.DeltaSeconds = FMath::IsFinite(DeltaSeconds) && DeltaSeconds > 0.f ? DeltaSeconds : 0.;
	// 前転や標準の体の戦闘中は、開始コマから根の移動を優先する。
	if (!Settings.FootIk || bPendingLock || !Move || !Proxy.Rig)
	{
		Feet.Alpha = 0.;
		return;
	}
	// 旧体の斬りはその場の動作。足場の追従と支持脚の固定を続ける。
	const bool bWalking = (!Action || (Hero && Hero->IsCutting())) && Move->MovementMode == MOVE_Walking;
	Feet.Alpha = FMath::Clamp(Feet.Alpha + (bWalking ? 1. : -1.) * Feet.DeltaSeconds / .1, 0., 1.);
	if (Feet.Alpha <= 0.) return;
	Feet.ComponentToWorld = Mesh->GetComponentTransform();
	Feet.bLock = Settings.FootLock && bWalking;
	// 屈み待機⇄屈み歩きの混ぜは含めない。止まる足はつま先で支えたまま留まっていて、数え直すと足首で支え直して外れる。
	Feet.bPoseBlend = Proxy.Gait.Alpha > .01f && Proxy.Gait.Alpha < .99f;
	Feet.PlantSpeedCmS = Settings.FootPlantSpeedCmS;
	Feet.MaxPelvisDropCm = Settings.FootIkMaxPelvisDropCm;
	Feet.MaxTiltDeg = Settings.FootIkMaxTiltDeg;
	Feet.PelvisInterpSpeed = Settings.FootIkPelvisInterpSpeed;
	Feet.Forward = Person->GetActorForwardVector();
	for (int32 I = 0; I < 2; ++I)
	{
		Feet.Ground[I] = bWalking ? TraceZankaFoot(*Person, *Mesh, Proxy.Rig->Legs[I][2]) : ZankaFootIk::FGround{};
	}
}

void UZankaAnimInstance::NativePostEvaluateAnimation()
{
	Super::NativePostEvaluateAnimation();
	// 評価が終わったあとのゲームスレッドで読む（診断の表示用）。
	FZankaAnimProxy& Proxy = GetProxyOnGameThread<FZankaAnimProxy>();
	CachedGaitTime = Proxy.Gait.Alpha <= .5f ? Proxy.Standing.GetAccumulatedTime()
		: Proxy.LowGait.Alpha > .5f ? Proxy.Crouching.GetAccumulatedTime() : Proxy.CrouchIdle.GetAccumulatedTime();
	IkDebugElapsed += Proxy.FootInput.DeltaSeconds;
	if (CVarZankaIkDebug.GetValueOnGameThread() == 2)
	{
		const auto& L = Proxy.FootState.Feet[0];
		const auto& R = Proxy.FootState.Feet[1];
		UE_LOG(LogZanka, Display, TEXT("ZANKA_IKF alpha=%.2f lock=%d L speed=%.1f lift=%.2f ball=%.2f on_ball=%d locked=%d w=%.2f moved=%.2f R speed=%.1f lift=%.2f ball=%.2f on_ball=%d locked=%d w=%.2f moved=%.2f"),
			Proxy.FootInput.Alpha, int32(Proxy.FootInput.bLock),
			L.RawSpeedCmS, L.LiftCm, L.BallLiftCm, int32(L.Plant.bOnBall), int32(L.Plant.bLocked), L.Plant.Weight, L.MovedCm,
			R.RawSpeedCmS, R.LiftCm, R.BallLiftCm, int32(R.Plant.bOnBall), int32(R.Plant.bLocked), R.Plant.Weight, R.MovedCm);
	}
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

void UZankaAnimInstance::HoldAction(float ClipTime)
{
	if (!Action) return;
	Montage_SetPosition(Action, FMath::Clamp(ClipTime, 0.f, Action->GetPlayLength() - .001f));
	SetActionRate(0.f);
}

void UZankaAnimInstance::SetActionRate(float Rate)
{
	if (Action) Montage_SetPlayRate(Action, Rate);
}
