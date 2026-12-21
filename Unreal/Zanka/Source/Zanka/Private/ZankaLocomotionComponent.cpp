#include "ZankaLocomotionComponent.h"

#include "Zanka.h"
#include "ZankaSettings.h"
#include "Animation/AnimSingleNodeInstance.h"
#include "Animation/BlendSpace.h"
#include "Components/SkeletalMeshComponent.h"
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
	ApplyBlendSpace(UZankaSettings::Get()->LocomotionBlendSpace.LoadSynchronous());
}

void UZankaLocomotionComponent::ApplyBlendSpace(UBlendSpace* Blend)
{
	USkeletalMeshComponent* Mesh = CastChecked<ACharacter>(GetOwner())->GetMesh();
	if (!Blend || !Mesh->GetSkeletalMeshAsset())
	{
		if (ActiveBlend) Mesh->SetAnimation(nullptr);
		ActiveBlend = nullptr;
		SetComponentTickEnabled(false);
		if (!bWarned)
		{
			UE_LOG(LogZanka, Warning, TEXT("Locomotion disabled: missing body or LocomotionBlendSpace"));
			bWarned = true;
		}
		return;
	}
	if (ActiveBlend != Blend || !Mesh->GetSingleNodeInstance() || Mesh->GetSingleNodeInstance()->GetCurrentAsset() != Blend)
	{
		ActiveBlend = Blend;
		Mesh->SetAnimationMode(EAnimationMode::AnimationSingleNode);
		Mesh->SetAnimation(Blend);
		Mesh->Play(true);
	}
	Mesh->SetPlayRate(UZankaSettings::Get()->PlayRateScale);
	SetComponentTickEnabled(true);
}

void UZankaLocomotionComponent::TickComponent(float Dt, ELevelTick TickType, FActorComponentTickFunction* TickFunction)
{
	Super::TickComponent(Dt, TickType, TickFunction);
	USkeletalMeshComponent* Mesh = CastChecked<ACharacter>(GetOwner())->GetMesh();
	if (UAnimSingleNodeInstance* Instance = Mesh->GetSingleNodeInstance())
	{
		Instance->SetBlendSpacePosition(FVector(GetOwner()->GetVelocity().Size2D(), 0, 0));
		DebugElapsed += Dt;
		if (DebugElapsed >= 1.f && CVarZankaAnimDebug.GetValueOnGameThread() != 0)
		{
			DebugElapsed = 0.f;
			const UAnimationAsset* Asset = Instance->GetCurrentAsset();
			UE_LOG(LogZanka, Display, TEXT("ZANKA_ANIM mode=%d asset=%s speed=%.1f time=%.3f playing=%d leftFootZ=%.2f leftHandX=%.2f"),
				int32(Mesh->GetAnimationMode()), Asset ? *Asset->GetName() : TEXT("none"), GetOwner()->GetVelocity().Size2D(),
				Instance->GetCurrentTime(), Instance->IsPlaying() ? 1 : 0,
				Mesh->GetBoneLocation(TEXT("LeftFoot"), EBoneSpaces::ComponentSpace).Z,
				Mesh->GetBoneLocation(TEXT("LeftHand"), EBoneSpaces::ComponentSpace).X);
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
