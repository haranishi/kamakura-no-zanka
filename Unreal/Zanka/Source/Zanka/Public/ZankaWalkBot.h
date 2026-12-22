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
	/** 物語の通し試験用: 道を順に歩き、会話中は止まって「押す」を送り続ける。最後の道の終わりで ZANKA_STORY_BOT_DONE を出す。 */
	static void StartStory(UWorld* World, const TArray<FString>& Paths);
	static void Stop(UWorld* World);
	static bool IsDriving(const AZankaCharacter* Hero);
	static bool IsStoryDriving(const AZankaCharacter* Hero);
	static void TransferStory(AZankaCharacter& Previous, AZankaCharacter& Replacement);
	static void SetFighting(AZankaCharacter& Hero, bool bFighting);
	static int32 ForwardIndex(const TArray<FVector2D>& Route, int32 Next, FVector2D Here);
	AZankaWalkBot();
	virtual void Tick(float DeltaSeconds) override;
	virtual void EndPlay(const EEndPlayReason::Type Reason) override;

private:
	TWeakObjectPtr<AZankaCharacter> Target;
	TArray<FVector2D> Points;
	int32 Index = 0;
	bool bRunning = false;
	// 物語の通し試験（StartStory）用
	bool bStory = false;
	TArray<TArray<FVector2D>> Legs;
	int32 Leg = 0;
	float MashTimer = 0.f;
	float LegEndWait = 0.f;
	float StuckTimer = 0.f;
};
