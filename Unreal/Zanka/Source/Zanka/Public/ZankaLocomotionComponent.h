#pragma once

#include "CoreMinimal.h"
#include "Components/ActorComponent.h"
#include "ZankaLocomotionComponent.generated.h"

class UAnimSequence;
class UBlendSpace;

UCLASS()
class ZANKA_API UZankaLocomotionComponent : public UActorComponent
{
	GENERATED_BODY()

public:
	UZankaLocomotionComponent();
	void Refresh();
	void ApplyBlendSpace(UBlendSpace* Blend);
	bool HasCrouchWalk() const { return CrouchWalk != nullptr; }
	bool HasCrouchIdle() const { return CrouchIdle != nullptr; }
	float GetCrouchWeight() const { return CrouchWeight; }
	float GetCrouchRate() const { return CrouchRate; }
	virtual void TickComponent(float Dt, ELevelTick TickType, FActorComponentTickFunction* TickFunction) override;

private:
	UPROPERTY(Transient) TObjectPtr<UBlendSpace> ActiveBlend;
	UPROPERTY(Transient) TObjectPtr<UAnimSequence> CrouchWalk;
	UPROPERTY(Transient) TObjectPtr<UAnimSequence> CrouchIdle;
	float CrouchWeight = 0.f;
	float CrouchRate = 0.f;
	bool bWarned = false;
	float DebugElapsed = 0.f;
};
