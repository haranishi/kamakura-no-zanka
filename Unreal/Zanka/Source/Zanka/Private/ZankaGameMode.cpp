#include "ZankaGameMode.h"

#include "ZankaCharacter.h"
#include "ZankaPlayerController.h"
#include "ZankaSettings.h"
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
