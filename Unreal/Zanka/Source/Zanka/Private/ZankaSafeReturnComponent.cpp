#include "ZankaSafeReturnComponent.h"

#include "Zanka.h"
#include "ZankaCharacter.h"
#include "ZankaSettings.h"
#include "Components/CapsuleComponent.h"
#include "Camera/PlayerCameraManager.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "GameFramework/PlayerController.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "HAL/IConsoleManager.h"
#include "Kismet/GameplayStatics.h"
#include "LandscapeProxy.h"

UZankaSafeReturnComponent::UZankaSafeReturnComponent()
{
	PrimaryComponentTick.bCanEverTick = true;
	PrimaryComponentTick.TickGroup = TG_PostPhysics;
}

void UZankaSafeReturnComponent::BeginPlay()
{
	Super::BeginPlay();
	SpawnLocation = GetOwner()->GetActorLocation();
	History.Reserve(32);
	FBox Land(ForceInit);
	for (TActorIterator<ALandscapeProxy> It(GetWorld()); It; ++It) Land += It->GetComponentsBoundingBox(true);
	Limits = LimitsFor(Land, UZankaSettings::Get()->WorldHalfExtentCm);
}

FBox2D UZankaSafeReturnComponent::LimitsFor(const FBox& Land, float HalfExtentCm)
{
	// 広さは地図ごとに違う。決まった広さで判定すると、広い地図では出発点から原点へ飛ばされる。
	constexpr double MarginCm = 6000.;
	if (!Land.IsValid) return FBox2D(FVector2D(-HalfExtentCm), FVector2D(HalfExtentCm));
	return FBox2D(FVector2D(Land.Min), FVector2D(Land.Max)).ExpandBy(MarginCm);
}

void UZankaSafeReturnComponent::TickComponent(float Dt, ELevelTick TickType, FActorComponentTickFunction* TickFunction)
{
	Super::TickComponent(Dt, TickType, TickFunction);
	CheckPosition(Dt);
}

void UZankaSafeReturnComponent::CheckPosition(float Dt)
{
	AZankaCharacter* Hero = CastChecked<AZankaCharacter>(GetOwner());
	UCharacterMovementComponent* Movement = Hero->GetCharacterMovement();
	const UZankaSettings& S = *UZankaSettings::Get();
	const FVector Here = Hero->GetActorLocation();
	// 屈みと立位をまたいで復帰しても地面に埋まらないよう、足元で記録する。
	const FVector Height = FVector::UpVector * Hero->GetCapsuleComponent()->GetScaledCapsuleHalfHeight();
	const auto Outside = [this](const FVector& Point) { return !Limits.IsInsideOrOn(FVector2D(Point)); };
	SinceSample += Dt;
	// 落下先が歩ける床でも、復帰判定より先に履歴へ入れない。
	const FVector Last = History.IsEmpty() ? SpawnLocation : History.Last() + Height;
	if (Outside(Here) || Last.Z - Here.Z >= S.FallLimitCm)
	{
		while (!History.IsEmpty() && Outside(History.Last())) History.Pop();
		const FVector Fallback = Outside(SpawnLocation) ? S.FallbackStartCm : SpawnLocation;
		const FVector Target = History.IsEmpty() ? Fallback : History.Last() + Height;
		if (Hero->SetActorLocation(Target, false, nullptr, ETeleportType::TeleportPhysics))
		{
			Hero->StopInput(true);
			SinceSample = 0.f;
			// 瞬間移動の 1 コマで、動きのぼかしが長い尾を引かないよう、カメラの切り替えとして知らせる。
			if (const APlayerController* PC = Cast<APlayerController>(Hero->GetController()))
			{
				if (PC->PlayerCameraManager) PC->PlayerCameraManager->SetGameCameraCutThisFrame();
			}
			UE_LOG(LogZanka, Display, TEXT("ZANKA_SAFE_RETURN from=(%.0f,%.0f,%.0f) to=(%.0f,%.0f,%.0f)"),
				Here.X, Here.Y, Here.Z, Target.X, Target.Y, Target.Z);
			OnReturnedToSafe.Broadcast();
		}
		return;
	}
	if (SinceSample >= .5f && Movement->IsMovingOnGround() && Movement->CurrentFloor.IsWalkableFloor()
		&& Movement->IsWalkable(Movement->CurrentFloor.HitResult))
	{
		if (History.Num() == 32) History.RemoveAt(0, 1, EAllowShrinking::No);
		History.Add(Here - Height);
		SinceSample = 0.f;
	}
}

void UZankaSafeReturnComponent::Restart()
{
	History.Reset();
	SpawnLocation = GetOwner()->GetActorLocation();
	SinceSample = .5f;
}

void UZankaSafeReturnComponent::TestFall()
{
	// KillZ に先に処理されないよう、同じ呼び出しで通常の判定を通す。
	GetOwner()->AddActorWorldOffset(FVector(0, 0, -3000), false, nullptr, ETeleportType::TeleportPhysics);
	CheckPosition(0.f);
}

static FAutoConsoleCommandWithWorld ZankaSafeTest(TEXT("zanka.safe.test"), TEXT("Drop 30 m"),
	FConsoleCommandWithWorldDelegate::CreateLambda([](UWorld* World)
	{
		if (auto* Hero = Cast<AZankaCharacter>(UGameplayStatics::GetPlayerPawn(World, 0)))
		{
			Hero->SafeReturn->TestFall();
		}
	}));
