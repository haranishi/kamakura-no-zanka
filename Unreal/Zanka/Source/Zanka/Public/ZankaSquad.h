#pragma once

#include "CoreMinimal.h"
#include "ZankaCharacter.h"
#include "ZankaCombat.h"
#include "ZankaSquad.generated.h"

UCLASS()
class ZANKA_API AZankaFoe : public AZankaCharacter
{
	GENERATED_BODY()

public:
	AZankaFoe();
	void Think(AZankaCharacter& Hero, ZankaCombat::FToken& Token, int32 Slot, float Dt);
	ZankaCombat::FBrain Brain;
	// 最後に進めていた場所と、そこで止まっている秒数。
	FVector Rest = FVector::ZeroVector;
	float RestS = 0.f;
};

class UZankaUi;

struct ZANKA_API FZankaSquadState
{
	ZankaCombat::FToken Token;
	void Begin(int32 Count);
	bool MarkDown(int32 Slot);
	bool Cleared() const { return !Defeated.IsEmpty() && Kills == Defeated.Num(); }

private:
	TArray<bool> Defeated;
	int32 Kills = 0;
};

struct ZANKA_API FZankaSquad
{
	bool Spawn(AActor& Host, AZankaCharacter& Hero, const TArray<FTransform>& Points, int32 Count, bool bOnRoad = false);
	void ResetSurvivors(const TArray<FTransform>& Points, int32 Group);
	int32 CountDown(TArray<TWeakObjectPtr<AZankaFoe>>* Fallen = nullptr);
	bool Cleared() const { return State.Cleared(); }
	bool Think(AZankaCharacter& Hero, float Dt);
	void Drive(AZankaCharacter& Player, float Dt);
	static void UpdateHud(UZankaUi& Ui, const AZankaCharacter& Hero);
	void Destroy();
	const TArray<TWeakObjectPtr<AZankaFoe>>& Members() const { return Foes; }

	static constexpr float StuckSeconds = 5.f;
	static constexpr double StuckDistanceCm = 900.;

private:
	void Unstick(AZankaFoe& Foe, int32 Slot, AZankaCharacter& Hero, float Dt);
	TArray<TWeakObjectPtr<AZankaFoe>> Foes;
	FZankaSquadState State;
	bool bUsedDash = false;
	bool bRoad = false;
};
