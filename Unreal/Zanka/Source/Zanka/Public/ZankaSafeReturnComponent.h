#pragma once

#include "CoreMinimal.h"
#include "Components/ActorComponent.h"
#include "ZankaSafeReturnComponent.generated.h"

DECLARE_DYNAMIC_MULTICAST_DELEGATE(FZankaReturnedToSafe);

UCLASS()
class ZANKA_API UZankaSafeReturnComponent : public UActorComponent
{
	GENERATED_BODY()

public:
	UZankaSafeReturnComponent();
	virtual void TickComponent(float Dt, ELevelTick TickType, FActorComponentTickFunction* TickFunction) override;
	void TestFall();
	// 別の場所へ移した人物を、移す前の足場へ戻さない。
	void Restart();
	UPROPERTY(BlueprintAssignable, Category="Zanka") FZankaReturnedToSafe OnReturnedToSafe;

protected:
	virtual void BeginPlay() override;

private:
	void CheckPosition(float Dt);
	TArray<FVector> History;
	FVector SpawnLocation = FVector::ZeroVector;
	float SinceSample = .5f;
};
