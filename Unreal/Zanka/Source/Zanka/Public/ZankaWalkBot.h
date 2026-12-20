#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "ZankaWalkBot.generated.h"

class AZankaCharacter;

UCLASS()
class ZANKA_API AZankaWalkBot : public AActor
{
	GENERATED_BODY()

public:
	static void Start(UWorld* World, const FString& Path, bool bRun);
	static void Stop(UWorld* World);
	static bool IsDriving(const AZankaCharacter* Hero);
	AZankaWalkBot();
	virtual void Tick(float DeltaSeconds) override;
	virtual void EndPlay(const EEndPlayReason::Type Reason) override;

private:
	TWeakObjectPtr<AZankaCharacter> Target;
	TArray<FVector2D> Points;
	int32 Index = 0;
	bool bRunning = false;
};
