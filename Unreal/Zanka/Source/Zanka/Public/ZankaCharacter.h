#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Character.h"
#include "ZankaMotionMath.h"
#include "ZankaCharacter.generated.h"

class AZankaWalkBot;
class UAnimSequence;
class UCameraComponent;
class USpringArmComponent;
class UZankaLocomotionComponent;
class UZankaSafeReturnComponent;

DECLARE_DYNAMIC_MULTICAST_DELEGATE(FZankaRollPressed);
/** 操作の「話す／送る」を押した（入力を止めている間、会話の送りにも使う。休止中は出さない）。 */
DECLARE_DYNAMIC_MULTICAST_DELEGATE(FZankaInteractPressed);

UCLASS()
class ZANKA_API AZankaCharacter : public ACharacter
{
	GENERATED_BODY()

public:
	AZankaCharacter();
	virtual void Tick(float DeltaSeconds) override;
	virtual void OnStartCrouch(float HalfHeightAdjust, float ScaledHalfHeightAdjust) override;
	virtual void OnEndCrouch(float HalfHeightAdjust, float ScaledHalfHeightAdjust) override;

	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category="Zanka") TObjectPtr<USpringArmComponent> CameraBoom;
	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category="Zanka") TObjectPtr<UCameraComponent> FollowCamera;
	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category="Zanka") TObjectPtr<UZankaLocomotionComponent> Locomotion;
	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category="Zanka") TObjectPtr<UZankaSafeReturnComponent> SafeReturn;
	UPROPERTY(BlueprintReadWrite, Category="Zanka") bool bInputLocked = false;
	UPROPERTY(BlueprintAssignable, Category="Zanka") FZankaRollPressed OnRollPressed;
	UPROPERTY(BlueprintAssignable, Category="Zanka") FZankaInteractPressed OnInteractPressed;

	void ApplyTuning();
	void MoveInDirection(const FVector& Direction, float Amount, bool bRun, bool bStick, float Dt);
	void StopInput(bool bImmediate);
	void Interact();
	bool IsInputLocked() const;
	bool IsRolling() const { return Roll.IsRolling(); }

protected:
	virtual void BeginPlay() override;

private:
	friend class AZankaWalkBot;
	TWeakObjectPtr<AZankaWalkBot> WalkBot;
	void FitBody();
	UFUNCTION() void HandleRollPressed();
	void EndRoll(bool bInterrupted);
	UPROPERTY(Transient) TObjectPtr<UAnimSequence> RollClip;
	FZankaRollState Roll;
	uint16 RollSourceId = 0;
	bool bRunning = false;
};
