#pragma once

#include "CoreMinimal.h"
#include "Kismet/BlueprintFunctionLibrary.h"
#include "ZankaLandscapeBuilder.generated.h"

class ALandscape;
class UMaterialInterface;
class UWorld;

USTRUCT(BlueprintType)
struct ZANKAEDITOR_API FZankaLandscapeLayerInput
{
	GENERATED_BODY()

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Zanka|Landscape")
	FName LayerName = NAME_None;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Zanka|Landscape")
	FString MaskPngPath;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Zanka|Landscape")
	bool bNoWeightBlend = false;
};

UCLASS()
class ZANKAEDITOR_API UZankaLandscapeBuilder : public UBlueprintFunctionLibrary
{
	GENERATED_BODY()

public:
	/** Vertex (0,0) is the actor origin. Columns advance along X, rows along Y. */
	UFUNCTION(BlueprintCallable, Category = "Zanka|Landscape")
	static ALandscape* ImportLandscape(UWorld* World, const FString& HeightRawPath,
		int32 VertexCount, FVector ActorLocationCm, FVector QuadScaleCm,
		const TArray<FZankaLandscapeLayerInput>& Layers, UMaterialInterface* LandscapeMaterial,
		const FString& LayerInfoFolder, FString& OutError);

	/** Returns false when there is no collision height at this world XY. */
	UFUNCTION(BlueprintCallable, Category = "Zanka|Landscape")
	static bool SampleHeightCm(ALandscape* Landscape, double XCm, double YCm, double& OutZCm);

	/** Re-renders the grass maps saved with the level and compares them with the terrain. False when any component could not be built. */
	UFUNCTION(BlueprintCallable, Category = "Zanka|Landscape")
	static bool RebuildGrassMaps(ALandscape* Landscape, int32& OutChecked, double& OutWorstCm);

	UFUNCTION(BlueprintCallable, Category = "Zanka|Landscape")
	static bool SaveLandscapeAssets(const FString& LayerInfoFolder);
};
