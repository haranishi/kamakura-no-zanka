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
	/** 道を最後まで歩く。進めない所は記録して次の点へ置き直し、終わりに ZANKA_WALKBOT_DONE で数を出す。 */
	static void Start(UWorld* World, const FString& Path, bool bRun);
	/** 木の枝や屋根には乗せず、地形の上へ置く。地形が無ければ動かさない。 */
	static bool PutOnGround(AZankaCharacter& Hero, FVector2D Where);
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
	// 道がつながっていない所。歩かずに置き直す点の番号。
	TSet<int32> Jumps;
	int32 Index = 0;
	int32 Blocked = 0;
	bool bRunning = false;
	// 物語の通し試験（StartStory）用
	bool bStory = false;
	TArray<TArray<FVector2D>> Legs;
	int32 Leg = 0;
	float MashTimer = 0.f;
	float LegEndWait = 0.f;
	float StuckTimer = 0.f;
};
