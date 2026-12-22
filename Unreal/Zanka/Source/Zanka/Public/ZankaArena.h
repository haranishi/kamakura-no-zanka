#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "ZankaSquad.h"
#include "ZankaArena.generated.h"

UCLASS()
class ZANKA_API AZankaArena : public AActor
{
	GENERATED_BODY()

public:
	AZankaArena();
	static bool IsArena(const UWorld* World);
	static void Travel(UWorld* World, bool bToArena);
	static FText ReturnLabel();
	virtual void Tick(float DeltaSeconds) override;
	void SetBot(bool bOn);
	void Pose(FName Name, float Seconds);

private:
	bool FindStarts();
	bool SpawnGroup();
	void Respawn();
	void Complete();

	TWeakObjectPtr<AZankaCharacter> Hero;
	FZankaSquad Squad;
	FTransform Start;
	TArray<FTransform> Points;
	int32 Group = 0;
	int32 Kills = 0;
	float DownS = 0.f;
	bool bDone = false;
	bool bPose = false;
	bool bBot = false;
};
