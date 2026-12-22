#include "ZankaSave.h"

#include "ZankaStoryData.h"
#include "Dom/JsonObject.h"
#include "Dom/JsonValue.h"
#include "HAL/FileManager.h"
#include "Misc/CommandLine.h"
#include "Misc/DateTime.h"
#include "Misc/FileHelper.h"
#include "Misc/Parse.h"
#include "Misc/Paths.h"
#include "Serialization/JsonReader.h"
#include "Serialization/JsonSerializer.h"
#include "Serialization/JsonWriter.h"

namespace ZankaCheckpoint
{
constexpr int32 Version = 1;

static FString Path()
{
	// 試験は -ZankaSave=<名前> で別の記録を使う。遊んでいる人の記録を消さない。
	FString Name = TEXT("zanka_prologue");
	FParse::Value(FCommandLine::Get(), TEXT("ZankaSave="), Name);
	return FPaths::ProjectSavedDir() / TEXT("SaveGames") / FPaths::MakeValidFileName(Name) + TEXT(".json");
}

static bool Number(const TSharedPtr<FJsonValue>& V, double& Out)
{
	return V && V->Type == EJson::Number && V->TryGetNumber(Out) && FMath::IsFinite(Out);
}

static bool Decode(const FString& Json, const FZankaStoryData& Data, FZankaSave& Save)
{
	TSharedPtr<FJsonObject> Root;
	const TArray<TSharedPtr<FJsonValue>>* Values = nullptr;
	FString Date;
	FDateTime Parsed;
	double Format;
	if (!FJsonSerializer::Deserialize(TJsonReaderFactory<>::Create(Json), Root) || !Root
		|| !Root->HasTypedField<EJson::Number>(TEXT("version"))
		|| !Root->TryGetNumberField(TEXT("version"), Format) || Format != Version
		|| !Root->TryGetStringField(TEXT("updated_utc"), Date) || !FDateTime::ParseIso8601(*Date, Parsed)
		|| !Root->TryGetStringField(TEXT("beat"), Save.Beat)
		|| !Root->TryGetArrayField(TEXT("hero"), Values) || Values->Num() != 4
		|| !Number((*Values)[0], Save.Hero.X) || !Number((*Values)[1], Save.Hero.Y)
		|| !Number((*Values)[2], Save.Hero.Z) || !Number((*Values)[3], Save.Yaw)
		|| Save.Hero.GetAbsMax() > 50000. || FMath::Abs(Save.Yaw) > 360.) return false;
	if (Root->HasField(TEXT("talk_start")))
	{
		const TArray<TSharedPtr<FJsonValue>>* TalkStart = nullptr;
		if (!Root->TryGetArrayField(TEXT("talk_start"), TalkStart) || TalkStart->Num() != 2
			|| !Number((*TalkStart)[0], Save.TalkStart.X) || !Number((*TalkStart)[1], Save.TalkStart.Y)
			|| FMath::Max(FMath::Abs(Save.TalkStart.X), FMath::Abs(Save.TalkStart.Y)) > 50000.) return false;
		Save.bHasTalkStart = true;
	}
	const int32 Done = Data.DoneAt(Save.Beat);
	if (Done == INDEX_NONE || !Root->TryGetArrayField(TEXT("banter_played"), Values)) return false;
	if (Root->HasField(TEXT("encounter")))
	{
		// 戦いの再開位置だけは会話地点から離れるため、台本の足元と照合する。
		if (!Done || Save.bHasTalkStart || !Root->TryGetStringField(TEXT("encounter"), Save.Encounter)) return false;
		const auto* Fight = Data.FindEncounter(Save.Encounter);
		if (!Fight || Fight->After != Data.Stops[Done - 1].Id
			|| !Save.Hero.Equals(Fight->Retry.GetLocation(), .1)
			|| !FMath::IsNearlyEqual(Save.Yaw, Fight->Retry.Rotator().Yaw, .01)) return false;
	}
	else if (Done > 0)
	{
		const auto& Stop = Data.Stops[Done - 1];
		// 会話中の斜面滑りがあっても、開始位置が節目の近くかつ再開位置が開始位置から許容距離内であることを確かめる。
		if (!FZankaSave::IsStopPositionValid(FVector2D(Save.Hero), Save.bHasTalkStart, Save.TalkStart,
			Stop.Center, Stop.Radius)) return false;
	}
	for (const auto& V : *Values)
	{
		double Index;
		if (!Number(V, Index) || Index < 0 || Index >= Data.Banter.Num() || Index != int32(Index)
			|| Save.Played.Contains(int32(Index)) || !Data.HasDone(Done, Data.Banter[int32(Index)].After)) return false;
		Save.Played.Add(int32(Index));
	}
	if (Root->TryGetArrayField(TEXT("encounters_cleared"), Values))
	{
		for (const auto& V : *Values)
		{
			FString Id;
			if (!V || V->Type != EJson::String || !V->TryGetString(Id)) continue;
			const auto* Fight = Data.FindEncounter(Id);
			if (Fight && Data.HasDone(Done, Fight->After)) Save.Cleared.AddUnique(Id);
		}
	}
	return true;
}
}

bool FZankaSave::IsStopPositionValid(FVector2D HeroPos, bool bHasStart, FVector2D StartPos,
	FVector2D StopCenter, double StopRadius)
{
	if (!FMath::IsFinite(HeroPos.X) || !FMath::IsFinite(HeroPos.Y)
		|| !FMath::IsFinite(StopCenter.X) || !FMath::IsFinite(StopCenter.Y)
		|| !FMath::IsFinite(StopRadius) || StopRadius < 0.) return false;
	const double StopLimit = StopRadius + 100.;
	if (!bHasStart) return FVector2D::Distance(HeroPos, StopCenter) <= StopLimit;
	if (!FMath::IsFinite(StartPos.X) || !FMath::IsFinite(StartPos.Y)) return false;
	return FVector2D::Distance(StartPos, StopCenter) <= StopLimit
		&& FVector2D::Distance(HeroPos, StartPos) <= MaxSlideAfterTalkCm;
}

bool FZankaSave::Decode(const FString& Json, const FZankaStoryData& Data, FZankaSave& Out)
{
	FZankaSave Save;
	if (!ZankaCheckpoint::Decode(Json, Data, Save)) return false;
	Out = MoveTemp(Save);
	return true;
}

EZankaLoad FZankaSave::Read(const FZankaStoryData& Data, FZankaSave& Out)
{
	const FString Path = ZankaCheckpoint::Path();
	if (!FPaths::FileExists(Path)) return EZankaLoad::Missing;
	FString Json;
	if (!FFileHelper::LoadFileToString(Json, *Path) || !Decode(Json, Data, Out)) return EZankaLoad::Invalid;
	return EZankaLoad::Ready;
}

bool FZankaSave::Encode(FString& Json) const
{
	Json.Reset();
	auto Writer = TJsonWriterFactory<>::Create(&Json);
	Writer->WriteObjectStart();
	Writer->WriteValue(TEXT("version"), ZankaCheckpoint::Version);
	Writer->WriteValue(TEXT("beat"), Beat);
	Writer->WriteValue(TEXT("updated_utc"), FDateTime::UtcNow().ToIso8601());
	Writer->WriteArrayStart(TEXT("hero"));
	Writer->WriteValue(Hero.X);
	Writer->WriteValue(Hero.Y);
	Writer->WriteValue(Hero.Z);
	Writer->WriteValue(Yaw);
	Writer->WriteArrayEnd();
	if (bHasTalkStart)
	{
		Writer->WriteArrayStart(TEXT("talk_start"));
		Writer->WriteValue(TalkStart.X);
		Writer->WriteValue(TalkStart.Y);
		Writer->WriteArrayEnd();
	}
	Writer->WriteArrayStart(TEXT("banter_played"));
	for (int32 Index : Played) Writer->WriteValue(Index);
	Writer->WriteArrayEnd();
	if (!Encounter.IsEmpty()) Writer->WriteValue(TEXT("encounter"), Encounter);
	Writer->WriteArrayStart(TEXT("encounters_cleared"));
	for (const FString& Id : Cleared) Writer->WriteValue(Id);
	Writer->WriteArrayEnd();
	Writer->WriteObjectEnd();
	return Writer->Close();
}

bool FZankaSave::Write() const
{
	FString Json;
	if (!Encode(Json)) return false;
	IFileManager& Files = IFileManager::Get();
	const FString Path = ZankaCheckpoint::Path();
	const FString Temp = Path + TEXT(".tmp");
	if (!Files.MakeDirectory(*FPaths::GetPath(Path), true)) return false;
	if (FFileHelper::SaveStringToFile(Json, *Temp, FFileHelper::EEncodingOptions::ForceUTF8WithoutBOM)
		&& Files.Move(*Path, *Temp, true)) return true;
	Files.Delete(*Temp);
	return false;
}

bool FZankaSave::Discard()
{
	return IFileManager::Get().Delete(*ZankaCheckpoint::Path(), false);
}
