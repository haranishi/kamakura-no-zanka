#include "ZankaQuality.h"

#include "Zanka.h"
#include "ZankaSettings.h"
#include "ZankaWorlds.h"
#include "Components/InstancedStaticMeshComponent.h"
#include "Components/DirectionalLightComponent.h"
#include "Components/SkyLightComponent.h"
#include "Components/VolumetricCloudComponent.h"
#include "Containers/Ticker.h"
#include "Engine/Engine.h"
#include "Engine/GameViewportClient.h"
#include "Engine/StaticMesh.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "HAL/IConsoleManager.h"
#include "Misc/CommandLine.h"
#include "UnrealClient.h"

namespace
{
	struct FCVarValue
	{
		const TCHAR* Name;
		float Value;
	};

	// 標準: 歩いて遊ぶ。値は Evidence/perf_matrix_*.txt の測定で決める（測っていないものを足さない）。
	constexpr FCVarValue Standard[] = {
		{TEXT("r.Nanite.MaxPixelsPerEdge"), 2.f},
	};

	// 高: 静止画。標準で下げたものを戻す。
	constexpr FCVarValue High[] = {
		{TEXT("r.Nanite.MaxPixelsPerEdge"), 1.f},
		{TEXT("r.ScreenPercentage"), 100.f},
	};

	// なめらか: 1080p の窓で毎秒 60 コマを目指す（2026-12-21 の測定）。内部の解像度は画素数の予算（SmoothBudgetFactor）で決め、
	// Nanite の辺をさらに粗くする。画は標準よりやや柔らかい。
	constexpr FCVarValue Smooth[] = {
		{TEXT("r.Nanite.MaxPixelsPerEdge"), 3.f},
	};

	// なめらかの段が使う画素数の予算の倍率（標準＝1）。1080p で約 50%（約 52 万画素）になる。
	constexpr float SmoothBudgetFactor = 0.44f;

	// 景色の調整（標準／高）。草の消える距離は cm。雲の標本数の倍率と、光を止める透過率の下限は、高の段が元のレベルの値。
	// 標準は 2026-12-21 の測定（1080p・縮小率 67%）で、空の撮り直しを止め・雲の影を切り・雲の標本を半分にした組み合わせが 33→40fps。見た目は撮影した画で差が見えなかった。
	struct FSceneTier
	{
		int32 PlantCullStartCm;
		int32 PlantCullEndCm;
		float CloudViewScale;
		float CloudStopThreshold;
		bool bSunCloudShadows;
		bool bFreezeSkyCapture;
		// 昼の地図で自動に生える草の量（grass.densityScale）。夕闇の序幕と同じ量だと、株の間の地面が見えて水玉模様になる。
		// 起動の環境で決まる値（0.4〜1）には掛けない。掛けると、機械によって草の量が変わる。
		float DayGrass;
	};
	constexpr FSceneTier StandardScene{0, 7000, 0.5f, 0.05f, false, true, 3.f};
	constexpr FSceneTier HighScene{0, 7000, 1.f, 0.005f, true, false, 4.f};
	constexpr FSceneTier SmoothScene{0, 7000, 0.25f, 0.05f, false, true, 2.5f};

	// 空の撮り直しを止めるまでの秒数。起動直後の数秒で最初の撮影が終わるのを待つ。
	constexpr float SkyFreezeDelaySeconds = 4.f;

	const TCHAR* const PlantTag = TEXT("Zanka:plants");

	void SetCVar(const FCVarValue& Item)
	{
		if (IConsoleVariable* Var = IConsoleManager::Get().FindConsoleVariable(Item.Name))
		{
			Var->Set(Item.Value, ECVF_SetByGameSetting);
		}
		else
		{
			UE_LOG(LogZanka, Warning, TEXT("ZANKA_QUALITY missing cvar %s"), Item.Name);
		}
	}

	void ForEachTagged(UWorld* World, const TCHAR* Tag, TFunctionRef<void(AActor&)> Fn)
	{
		if (!World) return;
		const FName TagName(Tag);
		for (TActorIterator<AActor> It(World); It; ++It)
		{
			if (It->ActorHasTag(TagName)) Fn(**It);
		}
	}

	void SetPlantCull(UWorld* World, const TCHAR* Tag, int32 Start, int32 End)
	{
		ForEachTagged(World, Tag, [Start, End](AActor& Actor)
		{
			TArray<UInstancedStaticMeshComponent*> Comps;
			Actor.GetComponents<UInstancedStaticMeshComponent>(Comps);
			for (UInstancedStaticMeshComponent* Comp : Comps) Comp->SetCullDistances(Start, End);
		});
	}

	void SetCloud(UWorld* World, float ViewScale, float StopThreshold)
	{
		if (!World) return;
		for (TActorIterator<AActor> It(World); It; ++It)
		{
			if (UVolumetricCloudComponent* Cloud = It->FindComponentByClass<UVolumetricCloudComponent>())
			{
				Cloud->SetViewSampleCountScale(ViewScale);
				Cloud->SetStopTracingTransmittanceThreshold(StopThreshold);
			}
		}
	}

	// 草の量。値が変わると、エンジンが草を生やし直す。
	void SetGrass(UWorld* World, float DayAmount)
	{
		static IConsoleVariable* Var = IConsoleManager::Get().FindConsoleVariable(TEXT("grass.densityScale"));
		if (!World || !Var) return;
		static const float Startup = Var->GetFloat();
		const float Value = ZankaWorlds::Find(World->GetMapName()) > 0 ? DayAmount : Startup;
		if (!FMath::IsNearlyEqual(Var->GetFloat(), Value)) Var->Set(Value, ECVF_SetByGameSetting);
	}

	// 空の光（SkyLight）の実時間の撮り直しを切る/入れる。時刻が固定の序幕では、一度撮れば足りる（毎フレームの撮り直しは数 ms かかる）。
	void SetSkyRealtime(UWorld* World, bool bRealtime)
	{
		if (!World) return;
		for (TActorIterator<AActor> It(World); It; ++It)
		{
			if (USkyLightComponent* Sky = It->FindComponentByClass<USkyLightComponent>())
			{
				Sky->bRealTimeCapture = bRealtime;
				Sky->SetCaptureIsDirty();
			}
		}
	}

	// 太陽の雲の影（雲の影を地面へ落とす）。影の強さが小さい序幕では見えにくく、描画に 1 ms 以上かかる。
	void SetSunCloudShadows(UWorld* World, bool bOn)
	{
		if (!World) return;
		for (TActorIterator<AActor> It(World); It; ++It)
		{
			if (UDirectionalLightComponent* Sun = It->FindComponentByClass<UDirectionalLightComponent>())
			{
				Sun->bCastCloudShadows = bOn;
				Sun->MarkRenderStateDirty();
			}
		}
	}

	// 空の撮り直しを止める遅延処理。段を切り替えたとき、前の段の予約が後から効かないよう保持して外す。
	FTSTicker::FDelegateHandle SkyFreezeHandle;

	void ApplyScene(UWorld* World, int32 Tier)
	{
		const FSceneTier& Scene = Tier == 1 ? HighScene : (Tier == 2 ? SmoothScene : StandardScene);
		SetPlantCull(World, PlantTag, Scene.PlantCullStartCm, Scene.PlantCullEndCm);
		SetGrass(World, Scene.DayGrass);
		SetCloud(World, Scene.CloudViewScale, Scene.CloudStopThreshold);
		SetSunCloudShadows(World, Scene.bSunCloudShadows);
		SetSkyRealtime(World, true);
		if (SkyFreezeHandle.IsValid())
		{
			FTSTicker::GetCoreTicker().RemoveTicker(SkyFreezeHandle);
			SkyFreezeHandle.Reset();
		}
		if (Scene.bFreezeSkyCapture)
		{
			const TWeakObjectPtr<UWorld> WeakWorld(World);
			SkyFreezeHandle = FTSTicker::GetCoreTicker().AddTicker(FTickerDelegate::CreateLambda([WeakWorld](float)
			{
				SetSkyRealtime(WeakWorld.Get(), false);
				return false;
			}), SkyFreezeDelaySeconds);
		}
	}

	FDelegateHandle ResizeHandle;
}

float ZankaQuality::ScreenPercentageFor(int32 WidthPx, int32 HeightPx, float BudgetPercent)
{
	// 窓が無い・負の大きさ・数でない予算は縮小しない（負どうしの積が正になって通り抜けないように、辺ごとに見る）。
	if (WidthPx <= 0 || HeightPx <= 0 || !FMath::IsFinite(BudgetPercent)) return 100.f;
	const double Pixels = double(WidthPx) * double(HeightPx);
	const double Target = BudgetPixels * FMath::Clamp(double(BudgetPercent), 25.0, 400.0) / 100.0;
	return float(FMath::Clamp(FMath::Sqrt(Target / Pixels) * 100.0, 35.0, 100.0));
}

float ZankaQuality::BudgetPercentFor(int32 Tier, float BudgetPercent)
{
	return Tier == 2 ? BudgetPercent * SmoothBudgetFactor : BudgetPercent;
}

void ZankaQuality::UpdateRenderScale()
{
	if (FParse::Param(FCommandLine::Get(), TEXT("ZankaNoQuality"))) return;
	const UZankaSettings& S = *UZankaSettings::Get();
	if (S.QualityTier == 1 || !GEngine || !GEngine->GameViewport || !GEngine->GameViewport->Viewport) return;
	const FIntPoint Size = GEngine->GameViewport->Viewport->GetSizeXY();
	const float Budget = BudgetPercentFor(S.QualityTier, S.RenderBudgetPercent);
	const float Percent = ScreenPercentageFor(Size.X, Size.Y, Budget);
	if (IConsoleVariable* Var = IConsoleManager::Get().FindConsoleVariable(TEXT("r.ScreenPercentage")))
	{
		Var->Set(Percent, ECVF_SetByGameSetting);
	}
}

void ZankaQuality::Apply(UWorld* World)
{
	if (FParse::Param(FCommandLine::Get(), TEXT("ZankaNoQuality"))) return;
	// 範囲外（壊れた保存）は設定そのものを直し、縮小率の計算（UpdateRenderScale）と同じ段にそろえる。
	UZankaSettings::Get()->QualityTier = FMath::Clamp(UZankaSettings::Get()->QualityTier, 0, 2);
	const int32 Tier = UZankaSettings::Get()->QualityTier;
	if (Tier == 1)
	{
		for (const FCVarValue& Item : High) SetCVar(Item);
	}
	else if (Tier == 2)
	{
		for (const FCVarValue& Item : Smooth) SetCVar(Item);
	}
	else
	{
		for (const FCVarValue& Item : Standard) SetCVar(Item);
	}
	UpdateRenderScale();
	ApplyScene(World, Tier);
	if (!ResizeHandle.IsValid())
	{
		// 窓の大きさが変わったら、画素数の予算に合わせて縮小率を取り直す。
		ResizeHandle = FViewport::ViewportResizedEvent.AddLambda([](FViewport*, uint32) { UpdateRenderScale(); });
	}
	LogState(World);
	// 起動直後は窓がまだ無く、縮小率を決められないことがある。少し待って取り直し、効いた値を記録する。
	const TWeakObjectPtr<UWorld> WeakWorld(World);
	FTSTicker::GetCoreTicker().AddTicker(FTickerDelegate::CreateLambda([WeakWorld](float)
	{
		UpdateRenderScale();
		LogState(WeakWorld.Get());
		return false;
	}), 1.5f);
}

void ZankaQuality::LogState(UWorld* World)
{
	const UZankaSettings& S = *UZankaSettings::Get();
	FIntPoint Size(0, 0);
	if (GEngine && GEngine->GameViewport && GEngine->GameViewport->Viewport) Size = GEngine->GameViewport->Viewport->GetSizeXY();
	FString Line = FString::Printf(TEXT("ZANKA_QUALITY tier=%d budget=%.0f%% size=%dx%d"), S.QualityTier, S.RenderBudgetPercent, Size.X, Size.Y);
	for (const TCHAR* Name : {TEXT("r.ScreenPercentage"), TEXT("r.Nanite.MaxPixelsPerEdge"), TEXT("grass.densityScale")})
	{
		if (IConsoleVariable* Var = IConsoleManager::Get().FindConsoleVariable(Name)) Line += FString::Printf(TEXT(" %s=%g"), Name, Var->GetFloat());
		else Line += FString::Printf(TEXT(" %s=MISSING"), Name);
	}
	if (World)
	{
		for (TActorIterator<AActor> It(World); It; ++It)
		{
			if (UVolumetricCloudComponent* Cloud = It->FindComponentByClass<UVolumetricCloudComponent>())
			{
				Line += FString::Printf(TEXT(" cloud_view_scale=%g stop=%g"), Cloud->ViewSampleCountScale, Cloud->StopTracingTransmittanceThreshold);
				break;
			}
		}
		FString Cull;
		ForEachTagged(World, PlantTag, [&Cull](AActor& Actor)
		{
			if (!Cull.IsEmpty()) return;
			if (UInstancedStaticMeshComponent* Comp = Actor.FindComponentByClass<UInstancedStaticMeshComponent>())
				Cull = FString::Printf(TEXT(" plant_cull=%d-%d"), Comp->InstanceStartCullDistance, Comp->InstanceEndCullDistance);
		});
		Line += Cull;
	}
	UE_LOG(LogZanka, Display, TEXT("%s"), *Line);
}

// ---- 実験用のコンソール命令（測定で値を決めるため。出荷の動作には使わない） ----

static FAutoConsoleCommandWithWorldAndArgs ZankaQualityDump(TEXT("zanka.q.dump"), TEXT("log the quality state"),
	FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>&, UWorld* World) { ZankaQuality::LogState(World); }));

static FAutoConsoleCommandWithWorldAndArgs ZankaQualityTier(TEXT("zanka.q.tier"), TEXT("<0|1|2> switch the quality tier (0 standard, 1 high, 2 smooth)"),
	FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World)
	{
		if (Args.Num() < 1) return;
		UZankaSettings::Get()->QualityTier = FMath::Clamp(FCString::Atoi(*Args[0]), 0, 2);
		ZankaQuality::Apply(World);
	}));

static FAutoConsoleCommandWithWorldAndArgs ZankaQualityCull(TEXT("zanka.q.cull"), TEXT("<tag> <startCm> <endCm> per-instance cull distance for instanced meshes"),
	FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World)
	{
		if (Args.Num() < 3) return;
		SetPlantCull(World, *Args[0], FCString::Atoi(*Args[1]), FCString::Atoi(*Args[2]));
	}));

static FAutoConsoleCommandWithWorldAndArgs ZankaQualityHide(TEXT("zanka.q.hide"), TEXT("<tag> <0|1> hide actors with the tag (cost test)"),
	FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World)
	{
		if (Args.Num() < 2) return;
		const bool bHide = FCString::Atoi(*Args[1]) != 0;
		ForEachTagged(World, *Args[0], [bHide](AActor& Actor) { Actor.SetActorHiddenInGame(bHide); });
	}));

static FAutoConsoleCommandWithWorldAndArgs ZankaQualityMesh(TEXT("zanka.q.mesh"), TEXT("<tag> <folder> swap instanced meshes for the ones of the same name in the folder (look and cost test)"),
	FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World)
	{
		if (Args.Num() < 2) return;
		int32 Swapped = 0;
		ForEachTagged(World, *Args[0], [&Args, &Swapped](AActor& Actor)
		{
			TArray<UInstancedStaticMeshComponent*> Comps;
			Actor.GetComponents<UInstancedStaticMeshComponent>(Comps);
			for (UInstancedStaticMeshComponent* Comp : Comps)
			{
				const FString Name = GetNameSafe(Comp->GetStaticMesh());
				UStaticMesh* Mesh = LoadObject<UStaticMesh>(nullptr, *FString::Printf(TEXT("%s/%s.%s"), *Args[1], *Name, *Name));
				if (!Mesh) continue;
				// 固定の部品は動作中に形を替えられない。
				const EComponentMobility::Type Mobility = Comp->Mobility;
				Comp->SetMobility(EComponentMobility::Movable);
				if (Comp->SetStaticMesh(Mesh)) ++Swapped;
				Comp->SetMobility(Mobility);
			}
		});
		UE_LOG(LogZanka, Display, TEXT("ZANKA_MESH %s -> %s swapped=%d"), *Args[0], *Args[1], Swapped);
	}));

static FAutoConsoleCommandWithWorldAndArgs ZankaQualityShadow(TEXT("zanka.q.shadow"), TEXT("<tag> <0|1> cast shadow on/off for actors with the tag"),
	FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World)
	{
		if (Args.Num() < 2) return;
		const bool bCast = FCString::Atoi(*Args[1]) != 0;
		ForEachTagged(World, *Args[0], [bCast](AActor& Actor)
		{
			TArray<UPrimitiveComponent*> Comps;
			Actor.GetComponents<UPrimitiveComponent>(Comps);
			for (UPrimitiveComponent* Comp : Comps) Comp->SetCastShadow(bCast);
		});
	}));

static FAutoConsoleCommandWithWorldAndArgs ZankaQualityCloud(TEXT("zanka.q.cloud"), TEXT("<viewScale> [stopThreshold] volumetric cloud cost"),
	FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World)
	{
		if (Args.Num() < 1) return;
		SetCloud(World, FCString::Atof(*Args[0]), Args.Num() > 1 ? FCString::Atof(*Args[1]) : 0.01f);
	}));

static FAutoConsoleCommandWithWorldAndArgs ZankaQualitySky(TEXT("zanka.q.sky"), TEXT("<0|1> SkyLight real-time capture off/on"),
	FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World)
	{
		if (Args.Num() < 1) return;
		SetSkyRealtime(World, FCString::Atoi(*Args[0]) != 0);
	}));

static FAutoConsoleCommandWithWorldAndArgs ZankaQualityCloudShadow(TEXT("zanka.q.cloudshadow"), TEXT("<0|1> sun cloud shadows off/on"),
	FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World)
	{
		if (Args.Num() < 1) return;
		SetSunCloudShadows(World, FCString::Atoi(*Args[0]) != 0);
	}));
