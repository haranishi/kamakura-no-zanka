#include "ZankaQuality.h"

#include "Zanka.h"
#include "ZankaSettings.h"
#include "ZankaWorlds.h"
#include "Components/InstancedStaticMeshComponent.h"
#include "Components/DirectionalLightComponent.h"
#include "Components/SkyLightComponent.h"
#include "Components/VolumetricCloudComponent.h"
#include "Containers/Ticker.h"
#include "DynamicResolutionState.h"
#include "Engine/Engine.h"
#include "Engine/GameViewportClient.h"
#include "Engine/StaticMesh.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "HAL/IConsoleManager.h"
#include "Misc/App.h"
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
		// 2 だと、葉の面積を保つ木の細かい三角形を描き込むだけで 13ms かかる。3 なら 7ms で、1080p の等倍で並べても差が見えない（2026-12-22）。
		{TEXT("r.Nanite.MaxPixelsPerEdge"), 3.f},
		// 三角形の細かさを、画面の画素でなく、実際に描く画素で決める。既定は画面の画素が基準で、描く画素を減らしても三角形は減らない。
		// 林の中（諏訪・1080p）で、標準は 43→39ms、なめらかは 33→26ms（2026-12-22）。
		{TEXT("r.Nanite.ViewMeshLODBias.Enable"), 0.f},
		// 重い所でだけ描く画素を減らして、33fps を保つ。上限と下限は UpdateRenderScale が決める。
		// 諏訪の林の中で 40→29ms。里のような軽い所では上限のまま変わらない（2026-12-22）。
		{TEXT("r.DynamicRes.FrameTimeBudget"), 30.3f},
		{TEXT("r.DynamicRes.OperationMode"), 2.f},
	};

	// 高: 静止画。標準で下げたものを戻す。
	constexpr FCVarValue High[] = {
		{TEXT("r.Nanite.MaxPixelsPerEdge"), 1.f},
		{TEXT("r.Nanite.ViewMeshLODBias.Enable"), 1.f},
		{TEXT("r.DynamicRes.OperationMode"), 0.f},
		{TEXT("r.DynamicRes.MaxScreenPercentage"), 100.f},
		{TEXT("r.DynamicRes.MinScreenPercentage"), 100.f},
		{TEXT("r.ScreenPercentage"), 100.f},
	};

	// なめらか: 1080p の窓で毎秒 60 コマを目指す（2026-12-21 の測定）。描く画素を予算（SmoothBudgetFactor）まで減らし、
	// 三角形もその画素に合わせて粗くする。画は標準よりやや柔らかい。
	constexpr FCVarValue Smooth[] = {
		{TEXT("r.Nanite.MaxPixelsPerEdge"), 3.f},
		{TEXT("r.Nanite.ViewMeshLODBias.Enable"), 0.f},
		{TEXT("r.DynamicRes.OperationMode"), 0.f},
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
		// この距離から先の木は、葉の切り抜きを省いて面のまま塗る（0 は省かない）。葉は画素より小さく、形の違いが見えない。
		float SolidLeavesCm;
	};
	constexpr FSceneTier StandardScene{0, 7000, 0.5f, 0.05f, false, true, 3.f, 3000.f};
	constexpr FSceneTier HighScene{0, 7000, 1.f, 0.005f, true, false, 4.f, 0.f};
	constexpr FSceneTier SmoothScene{0, 7000, 0.25f, 0.05f, false, true, 2.5f, 3000.f};

	// 空の撮り直しを止めるまでの秒数。起動直後の数秒で最初の撮影が終わるのを待つ。
	constexpr float SkyFreezeDelaySeconds = 4.f;

	const TCHAR* const PlantTag = TEXT("Zanka:plants");
	const TCHAR* const TreeTags[] = {TEXT("Zanka:trees"), TEXT("Zanka:dress_pines")};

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

	void SetSolidLeaves(UWorld* World, const TCHAR* Tag, float DistanceCm)
	{
		ForEachTagged(World, Tag, [DistanceCm](AActor& Actor)
		{
			TArray<UStaticMeshComponent*> Comps;
			Actor.GetComponents<UStaticMeshComponent>(Comps);
			for (UStaticMeshComponent* Comp : Comps)
			{
				if (Comp->NanitePixelProgrammableDistance == DistanceCm) continue;
				Comp->NanitePixelProgrammableDistance = DistanceCm;
				Comp->MarkRenderStateDirty();
			}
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
		for (const TCHAR* Tag : TreeTags) SetSolidLeaves(World, Tag, Scene.SolidLeavesCm);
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
	SetCVar({TEXT("r.ScreenPercentage"), Percent});
	// 標準が重い所で下げてよいのは、なめらかと同じ細かさまで。
	SetCVar({TEXT("r.DynamicRes.MaxScreenPercentage"), Percent});
	SetCVar({TEXT("r.DynamicRes.MinScreenPercentage"), ScreenPercentageFor(Size.X, Size.Y, BudgetPercentFor(2, S.RenderBudgetPercent))});
}

float ZankaQuality::DrawnPercent()
{
	FDynamicResolutionStateInfos Now;
	if (GEngine) GEngine->GetDynamicResolutionCurrentStateInfos(Now);
	if (GEngine && Now.Status == EDynamicResolutionStatus::Enabled) return Now.ResolutionFractionApproximations[GDynamicPrimaryResolutionFraction] * 100.f;
	const IConsoleVariable* Fixed = IConsoleManager::Get().FindConsoleVariable(TEXT("r.ScreenPercentage"));
	return Fixed ? Fixed->GetFloat() : -1.f;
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
	// 一定の刻みで進める撮影では、描く時間が動きに影響しない。画の細かさがコマごとに変わらないように止める。
	if (FApp::IsBenchmarking() || FApp::UseFixedTimeStep()) SetCVar({TEXT("r.DynamicRes.OperationMode"), 0.f});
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
	FString Line = FString::Printf(TEXT("ZANKA_QUALITY tier=%d budget=%.0f%% size=%dx%d drawn=%.1f%%"), S.QualityTier, S.RenderBudgetPercent, Size.X, Size.Y, DrawnPercent());
	for (const TCHAR* Name : {TEXT("r.ScreenPercentage"), TEXT("r.DynamicRes.OperationMode"), TEXT("r.DynamicRes.MinScreenPercentage"),
		TEXT("r.DynamicRes.MaxScreenPercentage"), TEXT("r.Nanite.MaxPixelsPerEdge"), TEXT("r.Nanite.ViewMeshLODBias.Enable"), TEXT("grass.densityScale")})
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
		for (const TCHAR* Tag : TreeTags)
		{
			TSet<float> Leaves;
			ForEachTagged(World, Tag, [&Leaves](AActor& Actor)
			{
				if (const UStaticMeshComponent* Comp = Actor.FindComponentByClass<UStaticMeshComponent>()) Leaves.Add(Comp->NanitePixelProgrammableDistance);
			});
			for (const float Value : Leaves) Line += FString::Printf(TEXT(" %s.solid_leaves=%g"), Tag, Value);
		}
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

static FAutoConsoleCommandWithWorldAndArgs ZankaQualitySolid(TEXT("zanka.q.solid"), TEXT("<tag> <cm> skip the leaf cut-outs of instanced meshes beyond the distance (0 = never)"),
	FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World)
	{
		if (Args.Num() < 2) return;
		SetSolidLeaves(World, *Args[0], FCString::Atof(*Args[1]));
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
