#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Character.h"
#include "ZankaMotionMath.h"
#include "ZankaSwordMath.h"
#include "ZankaCharacter.generated.h"

class AZankaWalkBot;
class UAnimSequence;
class UCameraComponent;
class UStaticMeshComponent;
struct FRootMotionSource_ConstantForce;
class USpringArmComponent;
class UZankaCombatComponent;
class UZankaLocomotionComponent;
class UZankaSafeReturnComponent;
struct FZankaSkeleton;

DECLARE_DYNAMIC_MULTICAST_DELEGATE(FZankaRollPressed);
DECLARE_DYNAMIC_MULTICAST_DELEGATE(FZankaAttackPressed);
DECLARE_DYNAMIC_MULTICAST_DELEGATE_FourParams(FZankaSwordContact, int32, CutIndex, FVector, BladeRoot, FVector, BladeTip, FVector, Forward);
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
	UPROPERTY(VisibleAnywhere, Category="Zanka") TObjectPtr<UZankaCombatComponent> Combat;
	UPROPERTY(BlueprintReadWrite, Category="Zanka") bool bInputLocked = false;
	UPROPERTY(BlueprintAssignable, Category="Zanka") FZankaRollPressed OnRollPressed;
	UPROPERTY(BlueprintAssignable, Category="Zanka") FZankaAttackPressed OnAttackPressed;
	UPROPERTY(BlueprintAssignable, Category="Zanka") FZankaSwordContact OnSwordContact;
	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category="Zanka") TObjectPtr<UStaticMeshComponent> Katana;
	// 左腰の鞘。刀は納めているあいだここにあり、斬りの始まりで手へ抜き、構えが解けると納める。
	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category="Zanka") TObjectPtr<UStaticMeshComponent> Saya;
	UPROPERTY(BlueprintAssignable, Category="Zanka") FZankaInteractPressed OnInteractPressed;

	void ApplyTuning();
	void MoveInDirection(const FVector& Direction, float Amount, bool bRun, bool bStick, float Dt);
	void StopInput(bool bImmediate);
	void Interact();
	bool IsInputLocked() const;
	bool IsRolling() const { return Roll.IsRolling(); }

	bool IsCutting() const;
	bool WantsGuardPose() const { return Sword.UseGuardPose(); }
	int32 CurrentCut() const { return Sword.Cut; }
	void PrepareSwordInput(const FVector& Move, bool bAttack, bool bRoll, float Dt);
	void CancelSword();
	void UpdateKatana();
	bool GetKatanaGrip(FTransform& Pose) const;

protected:
	virtual void BeginPlay() override;
	virtual void EndPlay(const EEndPlayReason::Type Reason) override;

private:
	friend class AZankaWalkBot;
	friend class UZankaCombatComponent;
	float RollSeconds = 0.f;
	TWeakObjectPtr<AZankaWalkBot> WalkBot;
	void FitBody();
	UFUNCTION() void HandleRollPressed();
	void EndRoll(bool bInterrupted);
	UPROPERTY(Transient) TObjectPtr<UAnimSequence> RollClip;
	FZankaRollState Roll;
	uint16 RollSourceId = 0;
	bool bRunning = false;
	float YawVelDegS = 0.f;
	// 体を進行方向へ向けている状態。入るときは速め、出るときは遅めの閾値にして、境目でちらつかせない。
	bool bFacingVelocity = false;
	// 刀の位置: 0＝鞘の中、1＝手の中。抜く・納めるあいだの途中の値。
	float KatanaBlend = 0.f;
	uint64 KatanaBlendFrame = 0;
	const FZankaSkeleton* BodyRig = nullptr;
	FTransform SayaRestHips = FTransform::Identity;
	bool bSayaRestHips = false;
	FTransform SayaWorld() const;
	bool HasSaya() const;
	// 走りで広げた画角の分（度）と、その変化の速さ。
	float FovKickDeg = 0.f;
	float FovKickVelocity = 0.f;

	UFUNCTION() void HandleAttackPressed();
	void StartCut();
	FDelegateHandle BonesFinalizedHandle;
	void AdvanceSword(float Dt);
	void StopSwordTravel();
	void LoadSword();
	UPROPERTY(Transient) TObjectPtr<UAnimSequence> GuardClip;
	UPROPERTY(Transient) TObjectPtr<UAnimSequence> CutAClip;
	UPROPERTY(Transient) TObjectPtr<UAnimSequence> CutBClip;
	ZankaSword::FState Sword;
	FVector SwordInput = FVector::ZeroVector;
	FVector CutForward = FVector::ForwardVector;
	FVector TailForward = FVector::ZeroVector;
	double TailTime = 0.;
	TSharedPtr<FRootMotionSource_ConstantForce> SwordSource;
	uint16 SwordSourceId = 0;
	int32 PendingContact = INDEX_NONE;
};
