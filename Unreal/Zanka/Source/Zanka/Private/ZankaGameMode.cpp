#include "ZankaGameMode.h"

#include "ZankaCharacter.h"
#include "ZankaArena.h"
#include "ZankaPlayerController.h"
#include "ZankaQuality.h"
#include "ZankaSettings.h"
#include "ZankaStoryDirector.h"
#include "ZankaWorlds.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "GameFramework/PlayerStart.h"

AZankaGameMode::AZankaGameMode()
{
	DefaultPawnClass = AZankaCharacter::StaticClass();
	PlayerControllerClass = AZankaPlayerController::StaticClass();
	HUDClass = nullptr;
}

void AZankaGameMode::RestartPlayer(AController* NewPlayer)
{
	if (!IsValid(NewPlayer)) return;
	if (TActorIterator<APlayerStart>(GetWorld()))
	{
		Super::RestartPlayer(NewPlayer);
		return;
	}
	RestartPlayerAtTransform(NewPlayer, FTransform(UZankaSettings::Get()->FallbackStartCm));
}

void AZankaGameMode::StartPlay()
{
	Super::StartPlay();
	UWorld* World = GetWorld();
	ZankaQuality::Apply(World);
	ZankaWorlds::Enter(World);
	if (AZankaArena::IsArena(World) && !TActorIterator<AZankaArena>(World))
		World->SpawnActor<AZankaArena>();
	if (ZankaWorlds::Find(World->GetMapName()) == 0 && !TActorIterator<AZankaStoryDirector>(World))
		World->SpawnActor<AZankaStoryDirector>();
}
