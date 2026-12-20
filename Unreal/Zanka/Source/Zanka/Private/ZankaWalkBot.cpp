#include "ZankaWalkBot.h"

#include "Zanka.h"
#include "ZankaCharacter.h"
#include "Dom/JsonObject.h"
#include "Dom/JsonValue.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "HAL/IConsoleManager.h"
#include "Kismet/GameplayStatics.h"
#include "Misc/FileHelper.h"
#include "Misc/Paths.h"
#include "Serialization/JsonReader.h"
#include "Serialization/JsonSerializer.h"

static bool ReadZankaRoute(FString Path, TArray<FVector2D>& OutPoints)
{
	FPaths::NormalizeFilename(Path);
	if (FPaths::IsRelative(Path)) Path = FPaths::Combine(FPaths::ProjectDir(), Path);
	FString Json;
	if (!FFileHelper::LoadFileToString(Json, *Path)) return false;
	TSharedPtr<FJsonObject> Root;
	const TArray<TSharedPtr<FJsonValue>>* Array = nullptr;
	if (!FJsonSerializer::Deserialize(TJsonReaderFactory<>::Create(Json), Root) || !Root.IsValid()
		|| !Root->TryGetArrayField(TEXT("points"), Array) || Array->IsEmpty()) return false;

	for (const TSharedPtr<FJsonValue>& Entry : *Array)
	{
		const TSharedPtr<FJsonObject>* Point = nullptr;
		double X, Y;
		if (!Entry.IsValid() || !Entry->TryGetObject(Point) || !Point->IsValid()
			|| !(*Point)->TryGetNumberField(TEXT("x"), X) || !(*Point)->TryGetNumberField(TEXT("y"), Y)
			|| !FMath::IsFinite(X) || !FMath::IsFinite(Y)) return false;
		OutPoints.Emplace(X, Y);
	}
	return true;
}

AZankaWalkBot::AZankaWalkBot()
{
	PrimaryActorTick.bCanEverTick = true;
	PrimaryActorTick.TickGroup = TG_PrePhysics;
}

void AZankaWalkBot::Start(UWorld* World, const FString& Path, bool bRun)
{
	AZankaCharacter* Hero = Cast<AZankaCharacter>(UGameplayStatics::GetPlayerPawn(World, 0));
	TArray<FVector2D> Route;
	if (!Hero || !ReadZankaRoute(Path, Route))
	{
		UE_LOG(LogZanka, Warning, TEXT("WalkBot requires a player and a valid nonempty route"));
		return;
	}
	Stop(World);
	if (AZankaWalkBot* Bot = World->SpawnActor<AZankaWalkBot>())
	{
		Bot->Target = Hero;
		Hero->WalkBot = Bot;
		Bot->Points = MoveTemp(Route);
		Bot->bRunning = bRun;
		Hero->GetCharacterMovement()->AddTickPrerequisiteActor(Bot);
	}
}

bool AZankaWalkBot::IsDriving(const AZankaCharacter* Hero)
{
	return Hero && Hero->WalkBot.IsValid();
}

void AZankaWalkBot::Stop(UWorld* World)
{
	if (!World) return;
	for (TActorIterator<AZankaWalkBot> It(World); It; ++It) It->Destroy();
}

void AZankaWalkBot::EndPlay(const EEndPlayReason::Type Reason)
{
	if (AZankaCharacter* Hero = Target.Get())
	{
		Hero->GetCharacterMovement()->RemoveTickPrerequisiteActor(this);
		Hero->WalkBot.Reset();
		Hero->StopInput(true);
	}
	Super::EndPlay(Reason);
}

void AZankaWalkBot::Tick(float DeltaSeconds)
{
	Super::Tick(DeltaSeconds);
	AZankaCharacter* Hero = Target.Get();
	if (!Hero || !Hero->IsPlayerControlled())
	{
		Destroy();
		return;
	}
	if (Hero->IsInputLocked()) return;
	const FVector2D Here(Hero->GetActorLocation());
	while (Points.IsValidIndex(Index) && (Points[Index] - Here).SizeSquared() <= 150. * 150.) ++Index;
	if (!Points.IsValidIndex(Index))
	{
		Destroy();
		UE_LOG(LogZanka, Display, TEXT("ZANKA_WALKBOT_DONE"));
		return;
	}
	const FVector Heading(Points[Index] - Here, 0);
	// 画面の確認用: 視点を進む向きへゆっくり回す（人が操作するときの視点の追従に近い）。
	if (AController* Controller = Hero->GetController())
	{
		Controller->SetControlRotation(FMath::RInterpTo(Controller->GetControlRotation(),
			FRotator(-12.f, Heading.Rotation().Yaw, 0.f), DeltaSeconds, 2.5f));
	}
	Hero->MoveInDirection(Heading, 1.f, bRunning, false, DeltaSeconds);
}

static FAutoConsoleCommandWithWorldAndArgs ZankaBotStart(TEXT("zanka.walkbot.start"), TEXT("Route.json [0|1]"),
	FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World)
	{
		if (Args.IsEmpty() || Args.Num() > 2 || (Args.Num() == 2 && Args[1] != TEXT("0") && Args[1] != TEXT("1")))
		{
			UE_LOG(LogZanka, Warning, TEXT("zanka.walkbot.start <route.json> [0|1]"));
			return;
		}
		AZankaWalkBot::Start(World, Args[0], Args.Num() == 2 && Args[1] == TEXT("1"));
	}));

static FAutoConsoleCommandWithWorld ZankaBotStop(TEXT("zanka.walkbot.stop"), TEXT("Stop automated walking"),
	FConsoleCommandWithWorldDelegate::CreateStatic(&AZankaWalkBot::Stop));
