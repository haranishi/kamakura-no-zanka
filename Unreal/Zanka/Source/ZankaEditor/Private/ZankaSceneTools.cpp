#include "ZankaSceneTools.h"

#include "Components/HierarchicalInstancedStaticMeshComponent.h"
#include "Editor.h"
#include "Engine/StaticMesh.h"
#include "Engine/World.h"
#include "GameFramework/Actor.h"
#include "LevelEditorViewport.h"

AActor* UZankaSceneTools::SpawnInstancedMeshActor(UWorld* World, UStaticMesh* Mesh, const TArray<FTransform>& Transforms,
	const FString& Label, FName Tag, float EndCullDistanceCm, bool bCastShadow)
{
	if (!World || !Mesh)
	{
		return nullptr;
	}
	FActorSpawnParameters Params;
	Params.SpawnCollisionHandlingOverride = ESpawnActorCollisionHandlingMethod::AlwaysSpawn;
	AActor* Actor = World->SpawnActor<AActor>(AActor::StaticClass(), FTransform::Identity, Params);
	if (!Actor)
	{
		return nullptr;
	}
	UHierarchicalInstancedStaticMeshComponent* Comp = NewObject<UHierarchicalInstancedStaticMeshComponent>(Actor, TEXT("Instances"));
	Comp->SetStaticMesh(Mesh);
	Comp->SetMobility(EComponentMobility::Static);
	Comp->SetCastShadow(bCastShadow);
	Comp->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	if (EndCullDistanceCm > 0.f)
	{
		Comp->InstanceEndCullDistance = static_cast<int32>(EndCullDistanceCm);
	}
	Actor->SetRootComponent(Comp);
	Actor->AddInstanceComponent(Comp);
	Comp->RegisterComponent();
	Comp->AddInstances(Transforms, /*bShouldReturnIndices=*/false, /*bWorldSpace=*/true);
	Comp->BuildTreeIfOutdated(/*Async=*/false, /*ForceUpdate=*/true);
	Actor->SetActorLabel(Label);
	if (!Tag.IsNone())
	{
		Actor->Tags.Add(Tag);
	}
	return Actor;
}

static FLevelEditorViewportClient* FindPerspectiveViewport()
{
	if (!GEditor)
	{
		return nullptr;
	}
	for (FLevelEditorViewportClient* Client : GEditor->GetLevelViewportClients())
	{
		if (Client && Client->IsPerspective() && Client->GetWorld())
		{
			return Client;
		}
	}
	return nullptr;
}

bool UZankaSceneTools::SetPerspectiveViewportFov(float HorizontalFovDeg)
{
	FLevelEditorViewportClient* Client = FindPerspectiveViewport();
	if (!Client || HorizontalFovDeg < 5.f || HorizontalFovDeg > 170.f)
	{
		return false;
	}
	Client->FOVAngle = HorizontalFovDeg;
	Client->ViewFOV = HorizontalFovDeg;
	Client->Invalidate();
	return true;
}

bool UZankaSceneTools::SetPerspectiveViewportRealtime(bool bRealtime)
{
	FLevelEditorViewportClient* Client = FindPerspectiveViewport();
	if (!Client)
	{
		return false;
	}
	// 実時間の描画にすると、地形の草・GI・自動露出・質感の読み込みが毎フレーム進む（止まった画面だと進まない）。
	Client->SetRealtime(bRealtime);
	Client->Invalidate();
	return true;
}

bool UZankaSceneTools::SetPerspectiveViewportCamera(FVector LocationCm, FRotator Rotation, float HorizontalFovDeg)
{
	FLevelEditorViewportClient* Client = FindPerspectiveViewport();
	if (!Client)
	{
		return false;
	}
	Client->SetViewLocation(LocationCm);
	Client->SetViewRotation(Rotation);
	if (HorizontalFovDeg >= 5.f && HorizontalFovDeg <= 170.f)
	{
		Client->FOVAngle = HorizontalFovDeg;
		Client->ViewFOV = HorizontalFovDeg;
	}
	Client->Invalidate();
	return true;
}

float UZankaSceneTools::GetPerspectiveViewportFov()
{
	FLevelEditorViewportClient* Client = FindPerspectiveViewport();
	return Client ? Client->ViewFOV : -1.f;
}
