#pragma once

#include "CoreMinimal.h"
#include "Subsystems/GameInstanceSubsystem.h"
#include "Tickable.h"
#include "ZankaPerfProbe.generated.h"

UCLASS()
class ZANKA_API UZankaPerfProbe : public UGameInstanceSubsystem, public FTickableGameObject
{
	GENERATED_BODY()

public:
	void Start(double Seconds, const FString& InLabel);
	virtual void Deinitialize() override;
	virtual bool IsTickable() const override { return Duration > 0. && !IsTemplate(); }
	virtual UWorld* GetTickableGameObjectWorld() const override;
	virtual TStatId GetStatId() const override;
	virtual void Tick(float DeltaTime) override;

private:
	void Finish();
	TArray<double> FrameMs;
	double Duration = 0.;
	double Elapsed = 0.;
	double DrawnPercentSum = 0.;
	int32 OverBudget = 0;
	FString Label;
};
