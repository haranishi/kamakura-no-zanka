#pragma once

#include "CoreMinimal.h"
#include "Components/ActorComponent.h"
#include "GameFramework/Actor.h"
#include "ZankaFootMetrics.h"
#include "ZankaMotionProbe.generated.h"

class AZankaCharacter;
struct FZankaSkeleton;

UCLASS()
class UZankaMotionDriver : public UActorComponent
{
	GENERATED_BODY()

public:
	UZankaMotionDriver();
	virtual void TickComponent(float Dt, ELevelTick TickType, FActorComponentTickFunction* TickFunction) override;
};

UCLASS()
class AZankaMotionProbe : public AActor
{
	GENERATED_BODY()

public:
	AZankaMotionProbe();
	static void Start(const TArray<FString>& Args, UWorld* World);
	void Drive(float Dt);
	virtual void Tick(float Dt) override;
	virtual void EndPlay(const EEndPlayReason::Type Reason) override;

private:
	void Finish(const FString& Error = FString());
	void DriveRoot(AZankaCharacter& Hero);
	void MeasureRoot(const AZankaCharacter& Hero);
	int32 RootFrame = INDEX_NONE;
	FVector RootStart = FVector::ZeroVector;
	double DashCm = 0.;
	double SideCm = 0.;
	double HitDriftCm = 0.;
	double RollErrorCm = 0.;

	UPROPERTY() TObjectPtr<UZankaMotionDriver> Driver;
	TWeakObjectPtr<AZankaCharacter> Target;
	const FZankaSkeleton* Rig = nullptr;
	double MaxRootOffsetCm = 0.;
	bool bHandGrip = false;
	bool bSheathed = false;
	FTransform OriginalTransform = FTransform::Identity;
	bool bSafeReturnEnabled = false;
	FString Label;
	TArray<FZankaFootSample> Samples;
	int32 Phase = 0;
	int32 Frame = 0;
	int32 RecoveryFrames = 0;
	int32 RollFrames = 0;
	int32 Contacts[2] = {};
	double MaxGripError[2] = {};
	// 刀が1コマ遅れていないかの診断。前のコマの手のひらとの距離（遅れていればこちらが0に近い）。
	double MaxGripToPrevious[2] = {};
	FVector PreviousPalm = FVector::ZeroVector;
	bool bHavePreviousPalm = false;
	UFUNCTION() void RecordContact(int32 CutIndex, FVector BladeRoot, FVector BladeTip, FVector Forward);
	bool bInputSent = false;
};
