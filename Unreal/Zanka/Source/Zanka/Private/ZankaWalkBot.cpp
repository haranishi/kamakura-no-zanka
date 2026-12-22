#include "ZankaWalkBot.h"

#include "Zanka.h"
#include "ZankaCharacter.h"
#include "ZankaCombatComponent.h"
#include "ZankaStoryDirector.h"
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

void AZankaWalkBot::StartStory(UWorld* World, const TArray<FString>& Paths)
{
	AZankaCharacter* Hero = Cast<AZankaCharacter>(UGameplayStatics::GetPlayerPawn(World, 0));
	TArray<TArray<FVector2D>> Routes;
	for (const FString& Path : Paths)
	{
		TArray<FVector2D>& Route = Routes.AddDefaulted_GetRef();
		if (!ReadZankaRoute(Path, Route)) Routes.Pop();
	}
	if (!Hero || Routes.IsEmpty())
	{
		UE_LOG(LogZanka, Warning, TEXT("StoryBot requires a player and at least one valid route"));
		return;
	}
	Stop(World);
	if (AZankaWalkBot* Bot = World->SpawnActor<AZankaWalkBot>())
	{
		Bot->Target = Hero;
		Hero->WalkBot = Bot;
		Bot->bStory = true;
		for (TActorIterator<AZankaStoryDirector> It(World); It; ++It) Bot->AddTickPrerequisiteActor(*It);
		Bot->Legs = MoveTemp(Routes);
		Bot->Points = Bot->Legs[0];
		// 途中から始めたとき（保存からの再開など）のため、最初の道も立っている場所に近い点から。
		const FVector2D Here(Hero->GetActorLocation());
		double Best = 2000. * 2000.;
		for (int32 I = 0; I < Bot->Points.Num(); ++I)
		{
			const double D = (Bot->Points[I] - Here).SizeSquared();
			if (D < Best) { Best = D; Bot->Index = I; }
		}
		Hero->GetCharacterMovement()->AddTickPrerequisiteActor(Bot);
	}
}

bool AZankaWalkBot::IsDriving(const AZankaCharacter* Hero)
{
	return Hero && Hero->WalkBot.IsValid();
}

bool AZankaWalkBot::IsStoryDriving(const AZankaCharacter* Hero)
{
	return Hero && Hero->WalkBot.IsValid() && Hero->WalkBot->bStory;
}

void AZankaWalkBot::TransferStory(AZankaCharacter& Previous, AZankaCharacter& Replacement)
{
	if (!IsStoryDriving(&Previous)) return;
	AZankaWalkBot* Bot = Previous.WalkBot.Get();
	Previous.GetCharacterMovement()->RemoveTickPrerequisiteActor(Bot);
	Previous.WalkBot.Reset();
	Bot->Target = &Replacement;
	Replacement.WalkBot = Bot;
	Replacement.GetCharacterMovement()->AddTickPrerequisiteActor(Bot);
}

int32 AZankaWalkBot::ForwardIndex(const TArray<FVector2D>& Route, int32 Next, FVector2D Here)
{
	// 戦いで道を外れたら、未通過の線分に投影してその先端を目指す。
	double Best = TNumericLimits<double>::Max();
	int32 Result = Next;
	for (int32 I = FMath::Max(1, Next); I < Route.Num(); ++I)
	{
		const FVector2D Edge = Route[I] - Route[I - 1];
		const double LengthSq = Edge.SizeSquared();
		if (LengthSq == 0.) continue;
		const double T = FMath::Clamp(FVector2D::DotProduct(Here - Route[I - 1], Edge) / LengthSq, 0., 1.);
		const double DistanceSq = (Here - Route[I - 1] - Edge * T).SizeSquared();
		if (DistanceSq < Best)
		{
			Best = DistanceSq;
			Result = I;
		}
	}
	return Result;
}

void AZankaWalkBot::SetFighting(AZankaCharacter& Hero, bool bFighting)
{
	if (!IsStoryDriving(&Hero) || Hero.Combat->IsDriven() == bFighting) return;
	Hero.Combat->SetDriven(bFighting);
	Hero.StopInput(true);
	if (bFighting) return;
	Hero.Combat->CancelInput();
	auto& Bot = *Hero.WalkBot.Get();
	Bot.Index = ForwardIndex(Bot.Points, Bot.Index, FVector2D(Hero.GetActorLocation()));
	Bot.StuckTimer = Bot.LegEndWait = Bot.MashTimer = 0.f;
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
		if (bStory && Hero->Combat->IsDriven())
		{
			Hero->Combat->SetDriven(false);
			Hero->Combat->CancelInput();
		}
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
	if (bStory)
	{
		if (Hero->Combat->IsDriven()) return;
		// 人が「押す」を連打する代わり。会話の送り・目的地での話しかけに使う。
		MashTimer += DeltaSeconds;
		if (MashTimer >= 0.6f)
		{
			MashTimer = 0.f;
			Hero->OnInteractPressed.Broadcast();
		}
	}
	if (Hero->IsInputLocked()) return;
	const FVector2D Here(Hero->GetActorLocation());
	const int32 IndexBefore = Index;
	while (Points.IsValidIndex(Index) && (Points[Index] - Here).SizeSquared() <= 150. * 150.) ++Index;
	// 物語の試験では、道の最後の点が建物の判定の中でも止まらないよう、10 秒進まなければその道は終わりとみなす。
	const bool bStuck = bStory && Points.IsValidIndex(Index) && (StuckTimer = (Index != IndexBefore ? 0.f : StuckTimer + DeltaSeconds)) > 10.f;
	if (bStuck && LegEndWait == 0.f) UE_LOG(LogZanka, Display, TEXT("ZANKA_STORY_BOT_STUCK leg=%d index=%d/%d"), Leg, Index, Points.Num());
	if (!Points.IsValidIndex(Index) || bStuck)
	{
		if (bStory)
		{
			// 道の終わりでは、話しかけと会話が終わるのを待ってから次の道へ。
			LegEndWait += DeltaSeconds;
			if (LegEndWait < 12.f) return;
			LegEndWait = 0.f;
			StuckTimer = 0.f;
			if (Legs.IsValidIndex(Leg + 1))
			{
				Points = Legs[++Leg];
				// 次の道は、いま立っている場所に一番近い点から始める。
				Index = 0;
				double Best = TNumericLimits<double>::Max();
				for (int32 I = 0; I < Points.Num(); ++I)
				{
					const double D = (Points[I] - Here).SizeSquared();
					if (D < Best) { Best = D; Index = I; }
				}
				UE_LOG(LogZanka, Display, TEXT("ZANKA_STORY_BOT_LEG %d from index %d"), Leg, Index);
				return;
			}
			Destroy();
			UE_LOG(LogZanka, Display, TEXT("ZANKA_STORY_BOT_DONE"));
			return;
		}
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

static FAutoConsoleCommandWithWorldAndArgs ZankaBotStory(TEXT("zanka.walkbot.story"), TEXT("Route.json [Route.json...] (story test: walks, advances dialogue)"),
	FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World)
	{
		if (Args.IsEmpty())
		{
			UE_LOG(LogZanka, Warning, TEXT("zanka.walkbot.story <route.json> [route.json...]"));
			return;
		}
		AZankaWalkBot::StartStory(World, Args);
	}));

static FAutoConsoleCommandWithWorld ZankaBotStop(TEXT("zanka.walkbot.stop"), TEXT("Stop automated walking"),
	FConsoleCommandWithWorldDelegate::CreateStatic(&AZankaWalkBot::Stop));
