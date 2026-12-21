#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "ZankaAuditMetrics.h"
#include "ZankaNpcAudit.generated.h"

class ACharacter;

struct FZankaAuditTrack
{
	TWeakObjectPtr<ACharacter> Person;
	FString Name;
	FZankaAuditCapsule Body;
	TArray<FZankaAuditSample> Samples;
	bool bReportedFeet = false;
	bool bReportedWall = false;
};

UCLASS()
class AZankaNpcAudit : public AActor
{
	GENERATED_BODY()

public:
	AZankaNpcAudit();
	static void Start(const TArray<FString>& Args, UWorld* World);
	static void Stop(UWorld* World);
	virtual void Tick(float DeltaSeconds) override;
	virtual void EndPlay(const EEndPlayReason::Type Reason) override;

private:
	void Finish();
	FString AuditLabel;
	TArray<FZankaAuditTrack> Tracks;
	int32 AuditFrame = 0;
	bool bFinished = false;
};
