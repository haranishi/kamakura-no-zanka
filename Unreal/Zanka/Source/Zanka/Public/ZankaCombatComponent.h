#pragma once

#include "CoreMinimal.h"
#include "Components/ActorComponent.h"
#include "ZankaCombat.h"
#include "ZankaCombatComponent.generated.h"

class AZankaCharacter;
class UAnimSequence;
class UMaterialInstanceDynamic;
class UZankaAnimInstance;

UCLASS()
class ZANKA_API UZankaCombatComponent : public UActorComponent
{
	GENERATED_BODY()

public:
	UZankaCombatComponent();
	void Configure(bool bManny);
	virtual void TickComponent(float Dt, ELevelTick TickType, FActorComponentTickFunction* TickFunction) override;

	bool Enabled() const { return bEnabled; }
	bool IsDriven() const { return bDriven; }
	void SetDriven(bool bValue) { bDriven = bValue; }
	bool Busy() const { return State != ZankaCombat::EState::Idle; }
	bool Down() const { return State == ZankaCombat::EState::Down; }
	bool DownPoseFinished() const { return Down() && bHoldingEnd; }
	bool Attacking() const { return State == ZankaCombat::EState::Attack; }
	bool CanRoll() const;
	bool Drawn() const;
	int32 HP() const { return Health; }
	void SetHP(int32 Value) { Health = FMath::Clamp(Value, 1, MaxHP()); } // 試験用
	int32 MaxHP() const;
	ZankaCombat::EState Phase() const { return State; }
	FName ActionName() const { return Action; }
	float ClipTime() const { return Time; }

	bool Attack(FName Name, FVector Direction);
	void Guard(bool bHeld, FVector Direction);
	bool Windup(FVector Direction);
	void CancelInput();
	void ResetFight();
	bool Pose(FName Name, float Seconds);
	void React(FName Hit, FVector ToSource);
	void UpdateView(FRotator& View, bool bToggle, float Dt);
	AZankaCharacter* Target() const;

private:
	AZankaCharacter* Person() const;
	UZankaAnimInstance* Anim() const;
	bool Start(ZankaCombat::EState Next, FName Clip, float Rate = 1.f);
	void Stop(bool bKeepPose = false);
	void Face(FVector Direction);
	void Trace(const ZankaCombat::FSweep& Sweep, const ZankaCombat::FMove& Move);
	void Freeze();
	void Receive(AZankaCharacter& Source, const ZankaCombat::FMove& Move);
	void UpdateFlash(float Dt);

	UPROPERTY(Transient) TMap<FName, TObjectPtr<UAnimSequence>> Clips;
	UPROPERTY(Transient) TArray<TObjectPtr<UMaterialInstanceDynamic>> Cloth;
	TWeakObjectPtr<AZankaCharacter> Locked;
	ZankaCombat::EState State = ZankaCombat::EState::Idle;
	ZankaCombat::FChain Chain;
	ZankaCombat::FSwing Swing;
	FName Action;
	int32 Health = 0;
	bool bEnabled = false;
	bool bDriven = false;
	bool bFoe = false;
	bool bFraming = false;
	bool bHoldingEnd = false;
	float Time = 0.f;
	float Length = 0.f;
	float RateNow = 1.f;
	float Linger = 0.f;
	float FlashLeft = 0.f;
	float PushLeft = 0.f;
	float FreezeLeft = 0.f;
	uint64 FreezeFrame = 0;
};
