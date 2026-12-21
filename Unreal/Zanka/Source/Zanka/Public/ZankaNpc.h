#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Character.h"
#include "ZankaNpc.generated.h"

class UAnimSequence;
class UZankaLocomotionComponent;
struct FZankaStoryData;

UCLASS()
class ZANKA_API AZankaNpc : public ACharacter
{
	GENERATED_BODY()

public:
	AZankaNpc();
	static AZankaNpc* Place(UWorld* World, const FZankaStoryData& Script, const FString& Id, FVector LookAt);
	bool Rescue(FVector Site, FVector Hero);
	void Guide(const FVector2D* Target, FVector LookAt, float Seconds);

private:
	UPROPERTY(Transient) TObjectPtr<UZankaLocomotionComponent> Locomotion;
	UPROPERTY(Transient) TObjectPtr<UAnimSequence> Idle;
	UPROPERTY(Transient) TObjectPtr<UAnimSequence> Walk;
	bool bWalking = false;
	float Stalled = 0;
	bool bReverseSide = false;
	float Sidestep = 0;
	FVector Side = FVector::ZeroVector;
	void Dress(const FString& Model);
};
