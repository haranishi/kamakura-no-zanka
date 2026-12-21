#include "ZankaLocomotionComponent.h"

#include "Zanka.h"
#include "ZankaAnimInstance.h"
#include "ZankaMotionMath.h"
#include "ZankaNpc.h"
#include "ZankaSettings.h"
#include "ZankaSkeleton.h"
#include "Animation/AnimSequence.h"
#include "Animation/BlendSpace.h"
#include "Components/SkeletalMeshComponent.h"
#include "Engine/SkeletalMesh.h"
#include "GameFramework/Character.h"
#include "HAL/IConsoleManager.h"
#include "Kismet/GameplayStatics.h"

static TAutoConsoleVariable<int32> CVarZankaAnimDebug(TEXT("zanka.anim.debug"), 0, TEXT("Log locomotion animation state once per second"));

UZankaLocomotionComponent::UZankaLocomotionComponent()
{
	PrimaryComponentTick.bCanEverTick = true;
	PrimaryComponentTick.bStartWithTickEnabled = false;
}

void UZankaLocomotionComponent::Refresh()
{
	const UZankaSettings& S = *UZankaSettings::Get();
	UBlendSpace* Blend = S.LocomotionBlendSpace.LoadSynchronous();
	CrouchWalk = Blend ? S.CrouchWalk.LoadSynchronous() : nullptr;
	if (CrouchWalk && CrouchWalk->GetSkeleton() != Blend->GetSkeleton()) CrouchWalk = nullptr;
	CrouchIdle = Blend && !S.CrouchIdle.IsNull() ? S.CrouchIdle.LoadSynchronous() : nullptr;
	if (CrouchIdle && CrouchIdle->GetSkeleton() != Blend->GetSkeleton()) CrouchIdle = nullptr;
	ApplyBlendSpace(Blend);
}

void UZankaLocomotionComponent::ApplyBlendSpace(UBlendSpace* Blend)
{
	USkeletalMeshComponent* Mesh = CastChecked<ACharacter>(GetOwner())->GetMesh();
	if (!Blend || !Mesh->GetSkeletalMeshAsset() || Blend->GetSkeleton() != Mesh->GetSkeletalMeshAsset()->GetSkeleton())
	{
		if (ActiveBlend) Mesh->SetAnimInstanceClass(nullptr);
		ActiveBlend = nullptr;
		CrouchWalk = nullptr;
		CrouchIdle = nullptr;
		CrouchWeight = 0.f;
		SetComponentTickEnabled(false);
		if (!bWarned)
		{
			UE_LOG(LogZanka, Warning, TEXT("体に合う歩行用ブレンドスペースがありません"));
			bWarned = true;
		}
		return;
	}
	if (!Cast<UZankaAnimInstance>(Mesh->GetAnimInstance()))
	{
		Mesh->SetAnimInstanceClass(UZankaAnimInstance::StaticClass());
	}
	if (ActiveBlend != Blend)
	{
		CrouchWeight = CrouchWalk && CastChecked<ACharacter>(GetOwner())->bIsCrouched ? 1.f : 0.f;
		CrouchRate = 0.f;
	}
	ActiveBlend = Blend;
	UZankaAnimInstance* Instance = Cast<UZankaAnimInstance>(Mesh->GetAnimInstance());
	if (Instance) Instance->Configure(Blend, CrouchWalk, CrouchIdle);
	SetComponentTickEnabled(Instance != nullptr);
}

void UZankaLocomotionComponent::TickComponent(float Dt, ELevelTick TickType, FActorComponentTickFunction* TickFunction)
{
	Super::TickComponent(Dt, TickType, TickFunction);
	const ACharacter* Character = CastChecked<ACharacter>(GetOwner());
	USkeletalMeshComponent* Mesh = Character->GetMesh();
	if (UZankaAnimInstance* Instance = Cast<UZankaAnimInstance>(Mesh->GetAnimInstance()))
	{
		const UZankaSettings& S = *UZankaSettings::Get();
		const FZankaSkeleton* Rig = FZankaSkeleton::Find(Mesh);
		const float Speed = Character->GetVelocity().Size2D();
		CrouchWeight = CrouchWalk ? FZankaMotionMath::StepCrouch(CrouchWeight, Character->bIsCrouched, Dt) : 0.f;
		// 標準の屈み歩きは根が 2 秒で 156.9 cm 進む。縮めた歩幅に合わせて拍を速める。
		const bool bManny = Rig && Rig->IsManny();
		const float FullRate = bManny && S.CrouchPlayRate <= 0.f ? S.CrouchSpeedCm / (78.45f * S.BodyScale) : S.CrouchPlayRate;
		CrouchRate = FZankaMotionMath::CrouchRate(Speed, S.CrouchSpeedCm, FullRate);
		// 歩幅の補正は主人公の動きで測った値。ほかの人物には掛けない。
		const bool bNpc = Character->IsA<AZankaNpc>();
		const float Stride = bNpc ? 1.f
			: FZankaMotionMath::StrideScale(Speed, S.WalkSpeedCm, S.RunSpeedCm, S.WalkStrideScale, S.RunStrideScale);
		// 旧体の走りの最後の標本は 380 cm/s。上限を越えたぶんは再生倍率で補う。
		const float Extra = !bManny && !bNpc ? FMath::Max(1.f, Speed / 380.f) : 1.f;
		const float Rate = S.PlayRateScale * Stride * Extra;
		Instance->SetGait(Speed, Rate, FMath::SmoothStep(0.f, 1.f, CrouchWeight), CrouchRate);
		DebugElapsed += Dt;
		if (DebugElapsed >= 1.f && CVarZankaAnimDebug.GetValueOnGameThread() != 0 && Rig)
		{
			DebugElapsed = 0.f;
			const bool bIdle = CrouchIdle && Speed < 22.5f;
			const UAnimationAsset* Asset = CrouchWeight > .5f
				? static_cast<UAnimationAsset*>(bIdle ? CrouchIdle.Get() : CrouchWalk.Get()) : ActiveBlend.Get();
			UE_LOG(LogZanka, Display, TEXT("ZANKA_ANIM mode=%d asset=%s speed=%.1f time=%.3f playing=%d leftFootZ=%.2f leftHandX=%.2f"),
				int32(Mesh->GetAnimationMode()), Asset ? *Asset->GetName() : TEXT("none"), GetOwner()->GetVelocity().Size2D(),
				Instance->GaitTime(), (CrouchWeight > .5f ? bIdle || CrouchRate > 0.f : Rate > 0.f) ? 1 : 0,
				Mesh->GetBoneLocation(Rig->Legs[0][2], EBoneSpaces::ComponentSpace).Z,
				Mesh->GetBoneLocation(Rig->Hands[0], EBoneSpaces::ComponentSpace).X);
		}
	}
}

// 検証用: 主人公に動き 1 つだけを再生させる（ブレンドスペースが動かない原因の切り分け）。zanka.anim.play <資産パス>
static FAutoConsoleCommandWithWorldAndArgs ZankaAnimPlay(TEXT("zanka.anim.play"), TEXT("AssetPath - debug: play one animation asset on the player's mesh"),
	FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World)
	{
		ACharacter* Hero = World && !Args.IsEmpty() ? Cast<ACharacter>(UGameplayStatics::GetPlayerPawn(World, 0)) : nullptr;
		UAnimationAsset* Asset = Hero ? LoadObject<UAnimationAsset>(nullptr, *Args[0]) : nullptr;
		if (!Asset)
		{
			UE_LOG(LogZanka, Warning, TEXT("zanka.anim.play <asset path>: no player or asset not found"));
			return;
		}
		Hero->GetMesh()->SetAnimationMode(EAnimationMode::AnimationSingleNode);
		Hero->GetMesh()->SetAnimation(Asset);
		Hero->GetMesh()->Play(true);
		UE_LOG(LogZanka, Display, TEXT("ZANKA_ANIM_PLAY %s"), *Asset->GetName());
	}));
