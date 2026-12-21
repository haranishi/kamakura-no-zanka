#pragma once

#include "CoreMinimal.h"
#include "GameFramework/GameModeBase.h"
#include "ZankaGameMode.generated.h"

UCLASS()
class ZANKA_API AZankaGameMode : public AGameModeBase
{
	GENERATED_BODY()

public:
	AZankaGameMode();
	virtual void StartPlay() override;
	virtual void RestartPlayer(AController* NewPlayer) override;
};
