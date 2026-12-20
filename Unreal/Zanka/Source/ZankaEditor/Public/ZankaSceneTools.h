#pragma once

#include "CoreMinimal.h"
#include "Kismet/BlueprintFunctionLibrary.h"
#include "ZankaSceneTools.generated.h"

class AActor;
class UStaticMesh;
class UWorld;

/** エディタ内で世界を組み立てるための小さな道具（Python から呼ぶ）。 */
UCLASS()
class ZANKAEDITOR_API UZankaSceneTools : public UBlueprintFunctionLibrary
{
	GENERATED_BODY()

public:
	/** 同じメッシュを多数置く。1 つのアクターに階層インスタンスのコンポーネントを付ける。
	 *  EndCullDistanceCm が 0 以下なら距離で消さない。 */
	UFUNCTION(BlueprintCallable, Category = "Zanka|Scene")
	static AActor* SpawnInstancedMeshActor(UWorld* World, UStaticMesh* Mesh, const TArray<FTransform>& Transforms,
		const FString& Label, FName Tag, float EndCullDistanceCm, bool bCastShadow);

	/** 開いている透視ビューの水平画角（度）を直す。成功すると true。 */
	UFUNCTION(BlueprintCallable, Category = "Zanka|Scene")
	static bool SetPerspectiveViewportFov(float HorizontalFovDeg);

	/** 透視ビューポートを実時間描画にする（草・GI・露出・質感が進む）。 */
	UFUNCTION(BlueprintCallable, Category = "Zanka|Scene")
	static bool SetPerspectiveViewportRealtime(bool bRealtime);

	/** 開いている透視ビューのカメラを置く。位置は cm、向きは度（Pitch は下向きが負）。 */
	UFUNCTION(BlueprintCallable, Category = "Zanka|Scene")
	static bool SetPerspectiveViewportCamera(FVector LocationCm, FRotator Rotation, float HorizontalFovDeg);

	/** 開いている透視ビューの現在の水平画角を返す。取れなければ負の値。 */
	UFUNCTION(BlueprintCallable, Category = "Zanka|Scene")
	static float GetPerspectiveViewportFov();
};
