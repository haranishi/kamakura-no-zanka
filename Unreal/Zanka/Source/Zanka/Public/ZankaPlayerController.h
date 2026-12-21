#pragma once

#include "CoreMinimal.h"
#include "GameFramework/PlayerController.h"
#include "ZankaPlayerController.generated.h"

class UZankaInputSetup;

UCLASS()
class ZANKA_API AZankaPlayerController : public APlayerController
{
	GENERATED_BODY()

public:
	void ApplyPitchLimits();
	virtual void PostProcessInput(const float DeltaTime, const bool bGamePaused) override;

protected:
	virtual void BeginPlay() override;
	virtual void EndPlay(const EEndPlayReason::Type Reason) override;
	virtual void SetupInputComponent() override;

private:
	UPROPERTY(Transient) TObjectPtr<UZankaInputSetup> Actions;
	bool bPauseDown = false;
	bool bCrouchDown = false;
	bool bRollDown = false;
	bool bAttackDown = false;
	bool bThrustDown = false;
	bool bHeavyDown = false;
	bool bLockOnDown = false;
	bool bBlockGuard = false;
	bool bInteractDown = false;
	bool bBlockMove = false;
	bool bBlockRun = false;
	bool bBlockLook = false;
	float NoLookTime = 0.f;
};
