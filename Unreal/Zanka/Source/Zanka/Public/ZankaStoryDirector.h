#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "ZankaSave.h"
#include "ZankaSquad.h"
#include "ZankaStoryFlow.h"
#include "ZankaStoryDirector.generated.h"

class AZankaCharacter;
class AZankaNpc;
class UZankaUi;

UCLASS()
class ZANKA_API AZankaStoryDirector : public AActor
{
	GENERATED_BODY()

public:
	AZankaStoryDirector();
	virtual void Tick(float DeltaSeconds) override;
	virtual void EndPlay(const EEndPlayReason::Type Reason) override;

private:
	UPROPERTY(Transient) TObjectPtr<AZankaCharacter> Hero;
	UPROPERTY(Transient) TObjectPtr<UZankaUi> Ui;
	UPROPERTY(Transient) TMap<FString, TObjectPtr<AZankaNpc>> People;
	FZankaStoryData Story;
	FZankaStoryFlow Flow;
	FZankaSave Checkpoint;
	FZankaSquad Squad;
	TArray<TWeakObjectPtr<AZankaFoe>> Fallen;
	float DownS = 0.f;
	float SpawnWait = 0.f;
	bool bRetry = false;
	bool bLoggedBodySkip = false;
	FVector StartLocation = FVector::ZeroVector;
	double StartYaw = 0;
	const FZankaStoryLine* OnScreen = nullptr;
	FString Objective;
	FString Prompt;
	enum class EStage { Init, Warmup, Menu, Resume, Restart, Play, End, Closed };
	EStage Stage = EStage::Init;
	bool bPressed = false;
	float LogClock = 0.f;
	// 会話中のカメラ。近くの相手を主人公の陰に隠さない二人の構図へ、向きをなめらかに寄せる。
	// 起動直後の準備待ち（テクスチャ・シェーダーなどの用意）。終わるまで幕で覆い、主人公も止める。
	float WarmClock = 0.f;
	float WarmQuiet = 0.f;
	int32 WarmShown = -1;
	bool bFrameConversation = false;
	bool bRestoreCamera = false;
	bool bHasSavedCameraPitch = false;
	bool bHasLastRestoredPitch = false;
	float ConversationYaw = 0.f;
	float SavedCameraPitch = 0.f;
	float LastRestoredPitch = 0.f;

	UFUNCTION() void InteractPressed();
	UFUNCTION() void ReturnedToSafe();
	void BindHero(AZankaCharacter* Player);
	void InitializeStory();
	void TickWarmup(float DeltaSeconds);
	void FinishWarmup();
	void Start(bool bResume);
	bool PlaceHero(FVector Location, double Yaw, bool bAtFeet = false);
	bool TickEncounter(const FZankaEncounter& Fight, bool bStarted, float Seconds);
	void ClearFallen(bool bAll);
	void Lock(bool bLocked);
	void ShowMenu(bool bEnd);
	void UpdatePeople(const FZankaStoryFrame& Frame, float Seconds);
	void Present(const FZankaStoryFrame& Frame);
	void Save(const FZankaStoryFrame& Frame);
	void AimConversationCamera();
	void FrameConversation(float DeltaSeconds);
	void RestoreConversationCamera(float DeltaSeconds);
	void ResetConversationCamera();
};
