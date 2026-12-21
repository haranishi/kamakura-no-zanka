#pragma once

#include "CoreMinimal.h"
#include "InputModifiers.h"
#include "ZankaInputSetup.generated.h"

class UInputAction;
class UInputMappingContext;

UCLASS()
class ZANKA_API UZankaLookModifier : public UInputModifier
{
	GENERATED_BODY()

public:
	UPROPERTY() bool bPad = false;
	virtual FInputActionValue ModifyRaw_Implementation(const UEnhancedPlayerInput* PlayerInput,
		FInputActionValue CurrentValue, float DeltaTime) override;
};

UCLASS()
class ZANKA_API UZankaInputSetup : public UObject
{
	GENERATED_BODY()

public:
	void Build();
	UPROPERTY(Transient) TObjectPtr<UInputMappingContext> Context;
	UPROPERTY(Transient) TObjectPtr<UInputAction> Move;
	UPROPERTY(Transient) TObjectPtr<UInputAction> Look;
	UPROPERTY(Transient) TObjectPtr<UInputAction> Run;
	UPROPERTY(Transient) TObjectPtr<UInputAction> Crouch;
	UPROPERTY(Transient) TObjectPtr<UInputAction> Roll;
	UPROPERTY(Transient) TObjectPtr<UInputAction> Attack;
	UPROPERTY(Transient) TObjectPtr<UInputAction> Thrust;
	UPROPERTY(Transient) TObjectPtr<UInputAction> Heavy;
	UPROPERTY(Transient) TObjectPtr<UInputAction> Guard;
	UPROPERTY(Transient) TObjectPtr<UInputAction> LockOn;
	UPROPERTY(Transient) TObjectPtr<UInputAction> Interact;
	UPROPERTY(Transient) TObjectPtr<UInputAction> Pause;
};
