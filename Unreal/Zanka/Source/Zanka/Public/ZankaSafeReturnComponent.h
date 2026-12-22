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
	/** ここより外へ出た人物を戻す。地形があればその外周の少し先まで、無い場所では原点からの設定の広さ。 */
	static FBox2D LimitsFor(const FBox& Land, float HalfExtentCm);
	UPROPERTY(BlueprintAssignable, Category="Zanka") FZankaReturnedToSafe OnReturnedToSafe;

protected:
	virtual void BeginPlay() override;

private:
	void CheckPosition(float Dt);
	TArray<FVector> History;
	FVector SpawnLocation = FVector::ZeroVector;
	FBox2D Limits = FBox2D(ForceInit);
	float SinceSample = .5f;
};
