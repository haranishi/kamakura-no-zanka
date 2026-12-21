#include "ZankaSave.h"

#include "ZankaStoryData.h"
#include "Dom/JsonObject.h"
#include "Dom/JsonValue.h"
#include "HAL/FileManager.h"
#include "Misc/DateTime.h"
#include "Misc/FileHelper.h"
#include "Misc/Paths.h"
#include "Serialization/JsonReader.h"
#include "Serialization/JsonSerializer.h"
#include "Serialization/JsonWriter.h"

namespace ZankaCheckpoint
{
constexpr int32 Version = 1;

static FString Path()
{
	return FPaths::ProjectSavedDir() / TEXT("SaveGames/zanka_prologue.json");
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
	const int32 Done = Data.DoneAt(Save.Beat);
	if (Done == INDEX_NONE || !Root->TryGetArrayField(TEXT("banter_played"), Values)) return false;
	if (Done > 0)
	{
		const auto& Stop = Data.Stops[Done - 1];
		if (FVector2D::Distance(FVector2D(Save.Hero), Stop.Center) > Stop.Radius + 100.) return false;
	}
	for (const auto& V : *Values)
	{
		double Index;
		if (!Number(V, Index) || Index < 0 || Index >= Data.Banter.Num() || Index != int32(Index)
			|| Save.Played.Contains(int32(Index)) || !Data.HasDone(Done, Data.Banter[int32(Index)].After)) return false;
		Save.Played.Add(int32(Index));
	}
	return true;
}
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

bool FZankaSave::Write() const
{
	FString Json;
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
	Writer->WriteArrayStart(TEXT("banter_played"));
	for (int32 Index : Played) Writer->WriteValue(Index);
	Writer->WriteArrayEnd();
	Writer->WriteObjectEnd();
	if (!Writer->Close()) return false;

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
