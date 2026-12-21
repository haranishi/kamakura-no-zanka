#pragma once

#include "CoreMinimal.h"
#include "Components/ActorComponent.h"
#include "ZankaLocomotionComponent.generated.h"

class UBlendSpace;

UCLASS()
class ZANKA_API UZankaLocomotionComponent : public UActorComponent
{
	GENERATED_BODY()

public:
	UZankaLocomotionComponent();
	void Refresh();
	void ApplyBlendSpace(UBlendSpace* Blend);
	virtual void TickComponent(float Dt, ELevelTick TickType, FActorComponentTickFunction* TickFunction) override;

private:
	UPROPERTY(Transient) TObjectPtr<UBlendSpace> ActiveBlend;
	bool bWarned = false;
	float DebugElapsed = 0.f;
};
