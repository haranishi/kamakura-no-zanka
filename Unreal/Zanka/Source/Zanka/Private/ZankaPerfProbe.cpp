#include "ZankaPerfProbe.h"

#include "Zanka.h"
#include "ZankaQuality.h"
#include "Dom/JsonObject.h"
#include "Engine/GameInstance.h"
#include "Engine/World.h"
#include "GameFramework/PlayerController.h"
#include "Kismet/GameplayStatics.h"
#include "HAL/FileManager.h"
#include "HAL/IConsoleManager.h"
#include "Misc/App.h"
#include "Misc/EngineVersion.h"
#include "Misc/FileHelper.h"
#include "Misc/Paths.h"
#include "Policies/CondensedJsonPrintPolicy.h"
#include "Serialization/JsonSerializer.h"
#include "Serialization/JsonWriter.h"

void UZankaPerfProbe::Start(double Seconds, const FString& InLabel)
{
	if (Duration > 0. || !FMath::IsFinite(Seconds) || Seconds <= 0.)
	{
		UE_LOG(LogZanka, Warning, TEXT("Measurement already active or invalid duration"));
		return;
	}
	Label = FPaths::MakeValidFileName(InLabel.Left(64), TEXT('_'));
	if (Label.IsEmpty()) Label = TEXT("walk");
	Duration = Seconds;
	Elapsed = 0.;
	DrawnPercentSum = 0.;
	OverBudget = 0;
	FrameMs.Reset();
}

void UZankaPerfProbe::Deinitialize()
{
	Duration = 0.;
	FrameMs.Empty();
	Super::Deinitialize();
}

UWorld* UZankaPerfProbe::GetTickableGameObjectWorld() const
{
	UGameInstance* Instance = GetTypedOuter<UGameInstance>();
	return Instance ? Instance->GetWorld() : nullptr;
}

TStatId UZankaPerfProbe::GetStatId() const
{
	RETURN_QUICK_DECLARE_CYCLE_STAT(UZankaPerfProbe, STATGROUP_Tickables);
}

void UZankaPerfProbe::Tick(float DeltaTime)
{
	const double Seconds = FApp::GetDeltaTime();
	if (Seconds <= 0. || !FMath::IsFinite(Seconds)) return;
	Elapsed += Seconds;
	FrameMs.Add(Seconds * 1000.);
	DrawnPercentSum += ZankaQuality::DrawnPercent();
	if (FrameMs.Last() > 33.3) ++OverBudget;
	if (Elapsed >= Duration) Finish();
}

void UZankaPerfProbe::Finish()
{
	Duration = 0.;
	FrameMs.Sort();
	const int32 Count = FrameMs.Num();
	// 実際に観測したフレームを返す最近順位法。
	auto Percentile = [this, Count](double P)
	{
		return FrameMs[FMath::Clamp(int32(FMath::CeilToInt(P * Count)) - 1, 0, Count - 1)];
	};
	int32 Width = 0;
	int32 Height = 0;
	UWorld* World = GetTickableGameObjectWorld();
	if (APlayerController* PC = World ? World->GetFirstPlayerController() : nullptr)
	{
		PC->GetViewportSize(Width, Height);
	}
	const IConsoleVariable* Screen = IConsoleManager::Get().FindConsoleVariable(TEXT("r.ScreenPercentage"));
	const FString UTC = FDateTime::UtcNow().ToString(TEXT("%Y%m%dT%H%M%S_%sZ"));
	TSharedRef<FJsonObject> Result = MakeShared<FJsonObject>();
	Result->SetStringField(TEXT("label"), Label);
	Result->SetStringField(TEXT("utc"), UTC);
	Result->SetNumberField(TEXT("frames"), Count);
	Result->SetNumberField(TEXT("seconds"), Elapsed);
	Result->SetNumberField(TEXT("avg_fps"), Count / Elapsed);
	Result->SetNumberField(TEXT("p50_ms"), Percentile(.50));
	Result->SetNumberField(TEXT("p95_ms"), Percentile(.95));
	Result->SetNumberField(TEXT("p99_ms"), Percentile(.99));
	Result->SetNumberField(TEXT("max_ms"), FrameMs.Last());
	Result->SetNumberField(TEXT("over_33_3_ratio"), double(OverBudget) / Count);
	Result->SetNumberField(TEXT("width"), Width);
	Result->SetNumberField(TEXT("height"), Height);
	Result->SetNumberField(TEXT("r.ScreenPercentage"), Screen ? Screen->GetFloat() : -1.f);
	// 標準の段は、重い所で描く画素を減らす。実際に描いた縮小率を残さないと、速さだけを見て比べ違える。
	Result->SetNumberField(TEXT("drawn_percent_avg"), DrawnPercentSum / Count);
	Result->SetStringField(TEXT("platform"), UGameplayStatics::GetPlatformName());
	Result->SetStringField(TEXT("engine"), FEngineVersion::Current().ToString());
	Result->SetStringField(TEXT("map"), World ? World->GetMapName() : FString());

	FString Json;
	auto Writer = TJsonWriterFactory<TCHAR, TCondensedJsonPrintPolicy<TCHAR>>::Create(&Json);
	if (!FJsonSerializer::Serialize(Result, Writer))
	{
		UE_LOG(LogZanka, Error, TEXT("Could not serialize performance result"));
		return;
	}
	const FString Directory = FPaths::Combine(FPaths::ProjectSavedDir(), TEXT("Evidence"));
	const FString File = FPaths::Combine(Directory, FString::Printf(TEXT("perf_%s_%s.json"), *Label, *UTC));
	if (!IFileManager::Get().MakeDirectory(*Directory, true)
		|| !FFileHelper::SaveStringToFile(Json, *File, FFileHelper::EEncodingOptions::ForceUTF8WithoutBOM))
	{
		UE_LOG(LogZanka, Error, TEXT("Could not write performance evidence"));
	}
	UE_LOG(LogZanka, Display, TEXT("ZANKA_PERF_RESULT %s"), *Json);
}

static FAutoConsoleCommandWithWorldAndArgs ZankaPerfStart(TEXT("zanka.perf.start"), TEXT("Seconds [label]"),
	FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World)
	{
		UGameInstance* Game = World ? World->GetGameInstance() : nullptr;
		if (!Game || Args.IsEmpty() || !Args[0].IsNumeric())
		{
			UE_LOG(LogZanka, Warning, TEXT("zanka.perf.start <seconds> [label]"));
			return;
		}
		if (auto* Probe = Game->GetSubsystem<UZankaPerfProbe>())
		{
			Probe->Start(FCString::Atod(*Args[0]), Args.Num() > 1 ? Args[1] : TEXT("walk"));
		}
	}));
