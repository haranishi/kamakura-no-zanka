#pragma once

#include "CoreMinimal.h"
#include "ZankaCharacter.h"
#include "ZankaCombat.h"
#include "ZankaArena.generated.h"

UCLASS()
class ZANKA_API AZankaFoe : public AZankaCharacter
{
	GENERATED_BODY()

public:
	AZankaFoe();
	void Think(AZankaCharacter& Hero, ZankaCombat::FToken& Token, int32 Slot, float Dt);
	ZankaCombat::FBrain Brain;
};

UCLASS()
class ZANKA_API AZankaArena : public AActor
{
	GENERATED_BODY()

public:
	AZankaArena();
	static bool IsArena(const UWorld* World);
	static void Travel(UWorld* World, bool bToArena);
	virtual void Tick(float DeltaSeconds) override;
	void SetBot(bool bOn);
	void Pose(FName Name, float Seconds);

private:
	bool FindStarts();
	bool SpawnGroup();
	void Respawn();
	void Complete();
	void Drive(float Dt);
	void UpdateHud();

	TWeakObjectPtr<AZankaCharacter> Hero;
	TArray<TWeakObjectPtr<AZankaFoe>> Foes;
	FTransform Start;
	TArray<FTransform> Points;
	ZankaCombat::FToken Token;
	int32 Group = 0;
	int32 Kills = 0;
	float DownS = 0.f;
	bool bDone = false;
	bool bPose = false;
	bool bBot = false;
	bool bUsedDash = false;
};
