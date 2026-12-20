#pragma once

#include "CoreMinimal.h"
#include "Kismet/BlueprintFunctionLibrary.h"
#include "ZankaAnimTools.generated.h"

class UAnimSequence;
class USkeleton;
class UBlendSpace;

/** ブレンドスペースの標本 1 つ。動きと、その動きを当てる速さ（cm/s）。 */
USTRUCT(BlueprintType)
struct FZankaBlendSample
{
	GENERATED_BODY()

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Zanka")
	TObjectPtr<UAnimSequence> Animation = nullptr;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Zanka")
	float Speed = 0.f;

	/** 再生速度の倍率。動きの自然な速さと割り当てた速さの比にすると、足の滑りが減る。 */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Zanka")
	float RateScale = 1.f;
};

/** エディタ内でアニメーション資産を作る小さな道具（Python から呼ぶ）。
 *  ブレンドスペースの標本は Python に出ていないので、C++ で作る。 */
UCLASS()
class ZANKAEDITOR_API UZankaAnimTools : public UBlueprintFunctionLibrary
{
	GENERATED_BODY()

public:
	/** 速さ（cm/s）を横軸にした 1 次元のブレンドスペースを作る。保存は呼び出し側。
	 *  同じ名前の資産が既にあるときは失敗する（先に消す）。失敗したら null を返し、理由を OutError に書く。 */
	UFUNCTION(BlueprintCallable, Category = "Zanka|Anim")
	static UBlendSpace* CreateLocomotionBlendSpace1D(const FString& PackagePath, const FString& AssetName,
		USkeleton* Skeleton, const TArray<FZankaBlendSample>& Samples, float AxisMaxCmS, FString& OutError);
};
