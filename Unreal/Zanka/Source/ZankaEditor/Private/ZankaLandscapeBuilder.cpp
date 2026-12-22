#include "ZankaLandscapeBuilder.h"

#include "AssetCompilingManager.h"
#include "AssetRegistry/AssetRegistryModule.h"
#include "Editor.h"
#include "Engine/World.h"
#include "HAL/FileManager.h"
#include "IImageWrapperModule.h"
#include "ImageCore.h"
#include "Landscape.h"
#include "LandscapeComponent.h"
#include "LandscapeDataAccess.h"
#include "LandscapeEditTypes.h"
#include "LandscapeHeightfieldCollisionComponent.h"
#include "LandscapeLayerInfoObject.h"
#include "LandscapeProxy.h"
#include "Materials/MaterialInterface.h"
#include "Misc/FileHelper.h"
#include "Misc/PackageName.h"
#include "Misc/Paths.h"
#include "Modules/ModuleManager.h"
#include "RenderingThread.h"
#include "Subsystems/EditorAssetSubsystem.h"
#include "UObject/Package.h"

namespace
{
constexpr int32 Sections = 2;
constexpr int32 SectionQuads = 63;
constexpr int32 ComponentQuads = Sections * SectionQuads;

bool ReadHeights(const FString& Path, int32 N, TArray<uint16>& Heights, FString& Error)
{
	const int64 Expected = int64(N) * N * 2;
	const int64 Size = IFileManager::Get().FileSize(*Path);
	if (Size != Expected)
	{
		Error = FString::Printf(TEXT("RAW %s requires %lld bytes (%d x %d x 2), got %lld (-1 means unavailable)."),
			*FPaths::GetCleanFilename(Path), Expected, N, N, Size);
		return false;
	}

	TArray<uint8> Bytes;
	if (!FFileHelper::LoadFileToArray(Bytes, *Path) || Bytes.Num() != Expected)
	{
		Error = FString::Printf(TEXT("Could not read complete RAW %s."), *FPaths::GetCleanFilename(Path));
		return false;
	}

	// The exporter already arranged the samples in Landscape order.
	Heights.SetNumUninitialized(N * N);
	for (int32 I = 0; I < Heights.Num(); ++I)
	{
		Heights[I] = uint16(Bytes[2 * I]) | (uint16(Bytes[2 * I + 1]) << 8);
	}
	return true;
}

bool ReadMask(const FZankaLandscapeLayerInput& Input, int32 N, TArray<uint8>& Weights, FString& Error)
{
	const FString Label = Input.LayerName.ToString() / FPaths::GetCleanFilename(Input.MaskPngPath);
	TArray<uint8> Bytes;
	IImageWrapperModule& Images = FModuleManager::LoadModuleChecked<IImageWrapperModule>("ImageWrapper");
	if (!FFileHelper::LoadFileToArray(Bytes, *Input.MaskPngPath) || Bytes.Num() < 33
		|| Images.DetectImageFormat(Bytes.GetData(), Bytes.Num()) != EImageFormat::PNG
		|| FMemory::Memcmp(Bytes.GetData() + 12, "IHDR", 4) != 0)
	{
		Error = FString::Printf(TEXT("Missing or invalid PNG for %s."), *Label);
		return false;
	}

	// Validate IHDR before decoding. A decoder may expand indexed or low-bit-depth PNGs.
	auto ReadBE32 = [&Bytes](int32 Offset)
	{
		const uint8* P = Bytes.GetData() + Offset;
		return (uint32(P[0]) << 24) | (uint32(P[1]) << 16) | (uint32(P[2]) << 8) | uint32(P[3]);
	};
	const uint32 Width = ReadBE32(16);
	const uint32 Height = ReadBE32(20);
	if (Width != uint32(N) || Height != uint32(N) || Bytes[24] != 8 || Bytes[25] != 0)
	{
		Error = FString::Printf(TEXT("%s requires %d x %d 8-bit grayscale PNG (type 0), got %u x %u %d-bit type %d."),
			*Label, N, N, Width, Height, int32(Bytes[24]), int32(Bytes[25]));
		return false;
	}

	FImage Image;
	if (!Images.DecompressImage(Bytes.GetData(), Bytes.Num(), Image)
		|| Image.Format != ERawImageFormat::G8 || Image.SizeX != N || Image.SizeY != N
		|| Image.RawData.Num() != N * N)
	{
		Error = FString::Printf(TEXT("Failed to decode %s as a single G8 image."), *Label);
		return false;
	}
	Weights.Append(Image.RawData.GetData(), N * N);
	return true;
}

FString LayerPackage(const FString& Folder, FName Name)
{
	return Folder / (TEXT("LI_") + Name.ToString());
}

bool PrepareLayers(UEditorAssetSubsystem& Assets, const FString& Folder, int32 N,
	const TArray<FZankaLandscapeLayerInput>& Inputs, TArray<FLandscapeImportLayerInfo>& Infos, FString& Error)
{
	TSet<FName> Names;
	for (const FZankaLandscapeLayerInput& Input : Inputs)
	{
		const FName Name = Input.LayerName;
		const FString Path = LayerPackage(Folder, Name);
		if (Name.IsNone() || Names.Contains(Name) || Name.ToString().Contains(TEXT("/"))
			|| !FPackageName::IsValidObjectPath(Path + TEXT(".") + FPackageName::GetShortName(Path)))
		{
			Error = FString::Printf(TEXT("Invalid or duplicate layer name '%s' or invalid layer package."), *Name.ToString());
			return false;
		}
		Names.Add(Name);

		FLandscapeImportLayerInfo& Info = Infos.Emplace_GetRef(Name);
		if (!ReadMask(Input, N, Info.LayerData, Error))
		{
			return false;
		}
		Info.SourceFilePath = Input.MaskPngPath;
		if (Assets.DoesAssetExist(Path))
		{
			Info.LayerInfo = Cast<ULandscapeLayerInfoObject>(Assets.LoadAsset(Path));
			if (!Info.LayerInfo || Info.LayerInfo->GetLayerName() != Name)
			{
				Error = FString::Printf(TEXT("Existing asset LI_%s is not a matching Landscape layer info."), *Name.ToString());
				return false;
			}
		}
	}

	// No package creation, edits or actor spawning until all inputs pass.
	for (int32 I = 0; I < Inputs.Num(); ++I)
	{
		const FName Name = Inputs[I].LayerName;
		ULandscapeLayerInfoObject* Layer = Infos[I].LayerInfo.Get();
		const bool bNew = !Layer;
		if (bNew)
		{
			const FString Path = LayerPackage(Folder, Name);
			UPackage* Package = CreatePackage(*Path);
			Layer = NewObject<ULandscapeLayerInfoObject>(Package, *FPackageName::GetShortName(Path),
				RF_Public | RF_Standalone | RF_Transactional);
			Layer->SetLayerName(Name, false);
			Infos[I].LayerInfo = Layer;
		}
		const auto Method = Inputs[I].bNoWeightBlend
			? ELandscapeTargetLayerBlendMethod::None
			: ELandscapeTargetLayerBlendMethod::FinalWeightBlending;
		if (bNew || Layer->GetBlendMethod() != Method)
		{
			Layer->SetBlendMethod(Method, !bNew);
			if (bNew)
			{
				FAssetRegistryModule::AssetCreated(Layer);
			}
			Layer->MarkPackageDirty();
		}
		if (!Assets.SaveLoadedAsset(Layer, true))
		{
			Error = FString::Printf(TEXT("Failed to save layer info LI_%s."), *Name.ToString());
			return false;
		}
	}
	return true;
}
}

ALandscape* UZankaLandscapeBuilder::ImportLandscape(UWorld* World, const FString& HeightRawPath,
	int32 VertexCount, FVector ActorLocationCm, FVector QuadScaleCm,
	const TArray<FZankaLandscapeLayerInput>& Layers, UMaterialInterface* LandscapeMaterial,
	const FString& LayerInfoFolder, FString& OutError)
{
	OutError.Reset();
	if (!IsValid(World) || World->WorldType != EWorldType::Editor || !GEditor)
	{
		OutError = TEXT("A live editor world is required.");
		return nullptr;
	}
	if (VertexCount <= 1 || (VertexCount - 1) % ComponentQuads != 0)
	{
		OutError = FString::Printf(TEXT("VertexCount must be 126*k+1 (k >= 1), got %d."), VertexCount);
		return nullptr;
	}
	if (int64(VertexCount) * VertexCount > (MAX_int32 - 2) / 2)
	{
		OutError = TEXT("RAW exceeds the 32-bit byte array limit.");
		return nullptr;
	}
	if (ActorLocationCm.ContainsNaN() || QuadScaleCm.ContainsNaN()
		|| QuadScaleCm.X <= 0 || QuadScaleCm.Y <= 0 || QuadScaleCm.Z <= 0)
	{
		OutError = TEXT("Location and scale must be finite, with all scale components positive.");
		return nullptr;
	}

	TMap<FGuid, TArray<uint16>> Heights;
	TMap<FGuid, TArray<FLandscapeImportLayerInfo>> Weights;
	// The zero GUID identifies the default layer. Do not add any edit layers.
	if (!ReadHeights(HeightRawPath, VertexCount, Heights.Add(FGuid()), OutError))
	{
		return nullptr;
	}
	TArray<FLandscapeImportLayerInfo>& Infos = Weights.Add(FGuid());
	if (!Layers.IsEmpty())
	{
		UEditorAssetSubsystem* Assets = GEditor->GetEditorSubsystem<UEditorAssetSubsystem>();
		if (!Assets || !FPackageName::IsValidLongPackageName(LayerInfoFolder))
		{
			OutError = TEXT("Editor asset subsystem unavailable or invalid LayerInfoFolder (expected /Game/...).");
			return nullptr;
		}
		if (!PrepareLayers(*Assets, LayerInfoFolder, VertexCount, Layers, Infos, OutError))
		{
			return nullptr;
		}
	}

	FActorSpawnParameters Spawn;
	Spawn.SpawnCollisionHandlingOverride = ESpawnActorCollisionHandlingMethod::AlwaysSpawn;
	ALandscape* Landscape = World->SpawnActor<ALandscape>(ActorLocationCm, FRotator::ZeroRotator, Spawn);
	if (!Landscape)
	{
		OutError = TEXT("Could not spawn Landscape in the editor world.");
		return nullptr;
	}
	Landscape->SetActorScale3D(QuadScaleCm);
	if (LandscapeMaterial)
	{
		// リンクできない編集用の関数は使わず、公開されたプロパティへ直接入れる
		Landscape->LandscapeMaterial = LandscapeMaterial;
	}
	Landscape->Import(FGuid::NewGuid(), 0, 0, VertexCount - 1, VertexCount - 1,
		Sections, SectionQuads, Heights, *HeightRawPath, Weights,
		ELandscapeImportAlphamapType::Additive, TArrayView<const FLandscapeLayer>());
	Landscape->RegisterAllComponents();
	Landscape->PostEditChange();
	Landscape->ForceUpdateLayersContent();
	return Landscape;
}

bool UZankaLandscapeBuilder::SampleHeightCm(ALandscape* Landscape, double XCm, double YCm, double& OutZCm)
{
	OutZCm = 0;
	if (!IsValid(Landscape) || !FMath::IsFinite(XCm) || !FMath::IsFinite(YCm))
	{
		return false;
	}
	const TOptional<float> Height = Landscape->GetHeightAtLocation(
		FVector(XCm, YCm, 0.0), EHeightfieldSource::Complex);
	if (!Height.IsSet() || !FMath::IsFinite(Height.GetValue()))
	{
		return false;
	}
	OutZCm = Height.GetValue();
	return true;
}

bool UZankaLandscapeBuilder::RebuildGrassMaps(ALandscape* Landscape, int32& OutChecked, double& OutWorstCm)
{
	OutChecked = 0;
	OutWorstCm = 0;
	if (!IsValid(Landscape))
	{
		return false;
	}
	// 描画側の控えは、作られた瞬間の高さの絵の寸法で、区画の後半の読み位置を決める。
	// 絵の準備が済む前に作られた控えで描くと、草の 3/4 が地形と関係のない高さに生える。
	FAssetCompilingManager::Get().FinishAllCompilation();
	for (ULandscapeComponent* Component : Landscape->LandscapeComponents)
	{
		Component->RecreateRenderState_Concurrent();
		Component->GrassData = MakeShared<FLandscapeComponentGrassData>();
	}
	FlushRenderingCommands();
	Landscape->BuildGrassMaps();

	// 区画のふちでは当たりの側が隣の値を返すので避ける。63 は前半と後半の境目。
	constexpr int32 Edge = 3, Step = 12;
	for (ULandscapeComponent* Component : Landscape->LandscapeComponents)
	{
		const FLandscapeComponentGrassData& Data = *Component->GrassData;
		const int32 Side = Component->ComponentSizeQuads + 1;
		if (Data.NumElements == 0)
		{
			continue; // 草の生えない区画
		}
		if (Data.NumElements != Side * Side || Data.HeightWeightData.Num() < Data.NumElements * int32(sizeof(uint16)))
		{
			return false;
		}
		const uint16* Heights = reinterpret_cast<const uint16*>(Data.HeightWeightData.GetData());
		for (int32 Y = Edge; Y < Side; Y += Step)
		{
			for (int32 X = Edge; X < Side; X += Step)
			{
				const FVector Point = Component->GetComponentTransform().TransformPosition(
					FVector(X, Y, LandscapeDataAccess::GetLocalHeight(Heights[X + Y * Side])));
				double Ground = 0;
				if (SampleHeightCm(Landscape, Point.X, Point.Y, Ground))
				{
					OutWorstCm = FMath::Max(OutWorstCm, FMath::Abs(Point.Z - Ground));
					++OutChecked;
				}
			}
		}
	}
	Landscape->MarkPackageDirty();
	return OutChecked > 0;
}

bool UZankaLandscapeBuilder::SaveLandscapeAssets(const FString& LayerInfoFolder)
{
	UEditorAssetSubsystem* Assets = GEditor ? GEditor->GetEditorSubsystem<UEditorAssetSubsystem>() : nullptr;
	if (!Assets || !FPackageName::IsValidLongPackageName(LayerInfoFolder))
	{
		return false;
	}
	for (const FString& Path : Assets->ListAssets(LayerInfoFolder, false, false))
	{
		if (!FPackageName::GetShortName(Path).StartsWith(TEXT("LI_")))
		{
			continue;
		}
		ULandscapeLayerInfoObject* Layer = Cast<ULandscapeLayerInfoObject>(Assets->LoadAsset(Path));
		if (!Layer || !Assets->SaveLoadedAsset(Layer, true))
		{
			return false;
		}
	}
	return true;
}
