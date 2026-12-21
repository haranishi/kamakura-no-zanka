#include "ZankaNpc.h"

#include "Zanka.h"
#include "ZankaLocomotionComponent.h"
#include "ZankaSettings.h"
#include "ZankaStoryData.h"
#include "Animation/AnimSequence.h"
#include "Animation/BlendSpace.h"
#include "CollisionQueryParams.h"
#include "CollisionShape.h"
#include "Components/CapsuleComponent.h"
#include "Components/SkeletalMeshComponent.h"
#include "Engine/SkeletalMesh.h"
#include "Engine/HitResult.h"
#include "Engine/World.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "UObject/UObjectGlobals.h"

namespace ZankaBody
{
constexpr float HalfHeight = 79.f;

template<class T>
static T* Asset(const FString& Folder, const FString& Name)
{
	const FString Path = Folder + Name + TEXT(".") + Name;
	return LoadObject<T>(nullptr, *Path, nullptr, LOAD_NoWarn | LOAD_Quiet);
}
}

AZankaNpc::AZankaNpc()
{
	bUseControllerRotationYaw = false;
	GetCapsuleComponent()->InitCapsuleSize(30.f, ZankaBody::HalfHeight);
	GetCapsuleComponent()->SetCollisionResponseToChannel(ECC_Pawn, ECR_Block);
	// カメラの腕が人物にぶつかって引き寄せられないように。
	GetCapsuleComponent()->SetCollisionResponseToChannel(ECC_Camera, ECR_Ignore);
	GetMesh()->SetRelativeLocationAndRotation(FVector(0, 0, -ZankaBody::HalfHeight), FRotator::ZeroRotator);
	GetMesh()->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	GetMesh()->VisibilityBasedAnimTickOption = EVisibilityBasedAnimTickOption::AlwaysTickPoseAndRefreshBones;
	auto* Move = GetCharacterMovement();
	Move->bRunPhysicsWithNoController = true;
	Move->bOrientRotationToMovement = true;
	Move->RotationRate = FRotator(0, 450, 0);
	Move->MaxWalkSpeed = 200.f;
	Move->BrakingDecelerationWalking = 1800.f;
	Locomotion = CreateDefaultSubobject<UZankaLocomotionComponent>(TEXT("Locomotion"));
}

static bool FindZankaNpcFloor(UWorld* World, FVector Site, FVector& Center)
{
	const FVector Lift(0, 0, 350);
	const FCollisionShape Shape = FCollisionShape::MakeCapsule(30.f, ZankaBody::HalfHeight);
	// 再開時や救出時には、先に着いた人物が足場をふさいでいることがある。
	for (int32 I = 0; I <= 16; ++I)
	{
		FVector Foot = Site;
		if (I > 0)
		{
			const double Angle = (I - 1) * UE_DOUBLE_PI / 4.;
			Foot += FVector(FMath::Cos(Angle), FMath::Sin(Angle), 0.) * (I <= 8 ? 85. : 160.);
		}
		FHitResult Hit;
		if (!World->LineTraceSingleByObjectType(Hit, Foot + Lift, Foot - Lift * 3.,
			FCollisionObjectQueryParams(ECC_WorldStatic)) || Hit.ImpactNormal.Z < .6) continue;
		Center = Hit.ImpactPoint + FVector(0, 0, ZankaBody::HalfHeight + 20.);
		if (World->OverlapBlockingTestByChannel(Center, FQuat::Identity, ECC_Pawn, Shape)) continue;
		return true;
	}
	return false;
}

bool AZankaNpc::Rescue(FVector Site, FVector Hero)
{
	FVector Center;
	if (!FindZankaNpcFloor(GetWorld(), Site, Center) && !FindZankaNpcFloor(GetWorld(), Hero, Center)) return false;
	if (!SetActorLocation(Center, false, nullptr, ETeleportType::TeleportPhysics)) return false;
	GetCharacterMovement()->StopMovementImmediately();
	Stalled = Sidestep = 0.f;
	return true;
}

AZankaNpc* AZankaNpc::Place(UWorld* World, const FZankaStoryData& Script, const FString& Id, FVector LookAt)
{
	FVector Center;
	if (!FindZankaNpcFloor(World, Script.Feet.FindChecked(Id), Center)) return nullptr;
	FActorSpawnParameters Params;
	Params.SpawnCollisionHandlingOverride = ESpawnActorCollisionHandlingMethod::AdjustIfPossibleButDontSpawnIfColliding;
	AZankaNpc* Npc = World->SpawnActor<AZankaNpc>(Center, FRotator(0, (LookAt - Center).Rotation().Yaw, 0), Params);
	if (!Npc) return nullptr;
	Npc->GetCharacterMovement()->SetWalkableFloorAngle(UZankaSettings::Get()->WalkableFloorAngle);
	Npc->GetCharacterMovement()->MaxStepHeight = UZankaSettings::Get()->MaxStepHeight;
	Npc->Dress(Script.Models.FindChecked(Id));
	return Npc;
}

void AZankaNpc::Dress(const FString& Model)
{
	const FString Folder = TEXT("/Game/Zanka/Characters/") + Model + TEXT("/");
	USkeletalMesh* Body = ZankaBody::Asset<USkeletalMesh>(Folder, TEXT("SK_") + Model);
	if (!Body)
	{
		UE_LOG(LogZanka, Warning, TEXT("Missing NPC mesh for %s"), *Model);
		return;
	}
	GetMesh()->SetSkeletalMeshAsset(Body);
	CacheInitialMeshOffset(GetMesh()->GetRelativeLocation(), GetMesh()->GetRelativeRotation());
	if (UBlendSpace* Blend = ZankaBody::Asset<UBlendSpace>(Folder, TEXT("BS_") + Model + TEXT("_Locomotion")))
	{
		Locomotion->AddTickPrerequisiteComponent(GetCharacterMovement());
		GetMesh()->AddTickPrerequisiteComponent(Locomotion);
		Locomotion->ApplyBlendSpace(Blend);
		return;
	}
	UE_LOG(LogZanka, Warning, TEXT("Missing locomotion blend for %s, using sequences"), *Model);
	const FString Base = TEXT("A_") + Model + TEXT("_");
	const FString Anims = Folder + TEXT("Anims/");
	Idle = ZankaBody::Asset<UAnimSequence>(Anims, Base + TEXT("Alert"));
	if (!Idle) Idle = ZankaBody::Asset<UAnimSequence>(Anims, Base + TEXT("Stand_and_Chat"));
	Walk = ZankaBody::Asset<UAnimSequence>(Anims, Base + TEXT("CMU_Walk"));
	if (!Walk) Walk = ZankaBody::Asset<UAnimSequence>(Anims, Base + TEXT("Casual_Walk"));
	if (Idle) GetMesh()->PlayAnimation(Idle.Get(), true);
}

void AZankaNpc::Guide(const FVector2D* Target, FVector LookAt, float Seconds)
{
	const FVector Here = GetActorLocation();
	const FVector Delta = Target ? FVector(Target->X - Here.X, Target->Y - Here.Y, 0) : FVector::ZeroVector;
	const double Speed = GetVelocity().Size2D();
	if (Delta.SizeSquared() > 15. * 15.)
	{
		// Give the other capsule room when both approach the same bend.
		FVector Direction = Delta.GetSafeNormal();
		Stalled = Speed < 10. ? Stalled + Seconds : 0.f;
		if (Stalled > .45f)
		{
			Side = FVector(-Direction.Y, Direction.X, 0) * (bReverseSide ? -1. : 1.);
			bReverseSide = !bReverseSide;
			Sidestep = .4f;
			Stalled = 0;
		}
		if (Sidestep > 0)
		{
			Direction = Side;
			Sidestep -= Seconds;
		}
		AddMovementInput(Direction, 1.f, true);
	}
	else
	{
		Stalled = Sidestep = 0;
		if (!Target && FVector::Dist2D(Here, LookAt) < 750.)
		{
			const FRotator Facing(0, (LookAt - Here).Rotation().Yaw, 0);
			SetActorRotation(FMath::RInterpConstantTo(GetActorRotation(), Facing, Seconds, 180.f));
		}
	}
	if (bWalking != (Speed > 8.))
	{
		bWalking = !bWalking;
		if (UAnimSequence* Clip = bWalking ? Walk.Get() : Idle.Get()) GetMesh()->PlayAnimation(Clip, true);
	}
}
