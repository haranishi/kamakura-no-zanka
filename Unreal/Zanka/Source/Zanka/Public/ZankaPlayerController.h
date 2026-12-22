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
	virtual bool InputKey(const FInputKeyEventArgs& Params) override;
	/** 窓が後ろにある間に押された修飾キーか。Mac では、ほかのアプリで押した Control や Shift も、マウスが動くと届く。試験で作ったキーは通す。 */
	static bool IsStrayKey(const FKey& Key, EInputEvent Event, bool bSimulated, bool bForeground);
	/** 壁や柱に押されたカメラが、立っている人（中心と、縦の半分の高さ cm）の体の中に入ったか。 */
	static bool IsInsideBody(const FVector& View, const FVector& Center, double HalfHeight);

protected:
	virtual void UpdateHiddenActors(const FVector& ViewLocation) override;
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
