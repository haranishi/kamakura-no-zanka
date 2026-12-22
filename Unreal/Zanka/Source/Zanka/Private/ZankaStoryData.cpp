#include "ZankaStoryData.h"

#include "Dom/JsonObject.h"
#include "Dom/JsonValue.h"
#include "Misc/FileHelper.h"
#include "Misc/Paths.h"
#include "Serialization/JsonReader.h"
#include "Serialization/JsonSerializer.h"

namespace ZankaScript
{
using FObject = TSharedPtr<FJsonObject>;
using FValue = TSharedPtr<FJsonValue>;
using FArray = TArray<FValue>;

static FObject Object(const FValue& Value)
{
	const FObject* Result = nullptr;
	return Value && Value->TryGetObject(Result) ? *Result : nullptr;
}

static bool Text(const FObject& Obj, const TCHAR* Key, FString& Out)
{
	return Obj && Obj->TryGetStringField(Key, Out) && !Out.TrimStartAndEnd().IsEmpty();
}

static bool Number(const FObject& Obj, const TCHAR* Key, double& Out)
{
	return Obj && Obj->TryGetNumberField(Key, Out) && FMath::IsFinite(Out) && FMath::Abs(Out) < 100000.;
}

static bool Dictionary(const FObject& Root, const TCHAR* Key, TMap<FString, FString>& Out)
{
	const FObject* Dict = nullptr;
	if (!Root->TryGetObjectField(Key, Dict) || !Dict->IsValid()) return false;
	for (const auto& Entry : (*Dict)->Values)
	{
		FString Value;
		if (!Entry.Value->TryGetString(Value) || Value.IsEmpty()) return false;
		Out.Add(FString(FStringView(Entry.Key)), Value);
	}
	return !Out.IsEmpty();
}

// The development scene lacks the two dictionaries. Read only the flat string
// literals in the Web module, never execute it. Packaged games use the export.
static bool WebDictionary(const FString& Source, const FString& Name, TMap<FString, FString>& Out)
{
	FString Tail, Body;
	if (!Source.Split(TEXT("export const ") + Name + TEXT(" = freeze({"), nullptr, &Tail)
		|| !Tail.Split(TEXT("});"), &Body, nullptr)) return false;
	TArray<FString> Pairs;
	Body.ParseIntoArray(Pairs, TEXT(","), true);
	for (const FString& Pair : Pairs)
	{
		if (Pair.TrimStartAndEnd().IsEmpty()) continue;
		FString Key, Value;
		if (!Pair.Split(TEXT(":"), &Key, &Value)) return false;
		Value.TrimStartAndEndInline();
		if (!Value.StartsWith(TEXT("'")) || !Value.EndsWith(TEXT("'")) || Value.Len() < 3) return false;
		Out.Add(Key.TrimStartAndEnd(), Value.Mid(1, Value.Len() - 2));
	}
	return !Out.IsEmpty();
}

static bool Lines(const FObject& Obj, const TCHAR* Key, const FZankaStoryData& Data, TArray<FZankaStoryLine>& Out)
{
	const FArray* Items = nullptr;
	if (!Obj->TryGetArrayField(Key, Items) || Items->IsEmpty()) return false;
	for (const auto& Value : *Items)
	{
		const FObject L = Object(Value);
		FZankaStoryLine& Line = Out.AddDefaulted_GetRef();
		if (!Text(L, TEXT("who"), Line.Who) || !Data.Cast.Contains(Line.Who)
			|| !Text(L, TEXT("text"), Line.Text)) return false;
		L->TryGetStringField(TEXT("kind"), Line.Kind);
		if (L->HasField(TEXT("pause")))
		{
			double Pause;
			if (!Number(L, TEXT("pause"), Pause) || Pause <= 0) return false;
			Line.Pause = float(Pause);
		}
	}
	return true;
}

static bool ReadStop(const FObject& Obj, FZankaStoryData& Data, bool bExit)
{
	FZankaStoryStop Stop;
	const FArray* Items = nullptr;
	double E, N, R;
	if (!Text(Obj, TEXT("id"), Stop.Id) || Data.HasDone(Data.Stops.Num(), Stop.Id)
		|| !Text(Obj, TEXT("label"), Stop.Label) || !Number(Obj, TEXT("r"), R) || R <= 0
		|| !Obj->TryGetArrayField(TEXT("en"), Items) || Items->Num() != 2
		|| !(*Items)[0]->TryGetNumber(E) || !(*Items)[1]->TryGetNumber(N)
		|| !FMath::IsFinite(E) || !FMath::IsFinite(N)
		|| !Lines(Obj, TEXT("lines"), Data, Stop.Lines)) return false;
	Stop.Center = FVector2D(N, E) * 100.;
	Stop.Radius = R * 100.;
	if (Obj->TryGetArrayField(TEXT("after"), Items))
	{
		for (const auto& V : *Items)
		{
			FString Id;
			if (!V->TryGetString(Id) || !Data.HasDone(Data.Stops.Num(), Id)) return false;
			Stop.After.Add(Id);
		}
	}
	if (!Data.Stops.IsEmpty() && !Stop.After.Contains(Data.Stops.Last().Id)) return false;
	if (!bExit)
	{
		if (!Obj->TryGetArrayField(TEXT("npcs"), Items) || Items->IsEmpty()) return false;
		for (const auto& V : *Items)
		{
			FString Id;
			if (!Text(Object(V), TEXT("id"), Id) || !Data.Feet.Contains(Id) || !Data.Models.Contains(Id)
				|| !Data.Cast.Contains(Id) || Stop.Npcs.Contains(Id)) return false;
			Stop.Npcs.Add(Id);
		}
		if (Obj->TryGetArrayField(TEXT("joins"), Items))
		{
			for (const auto& V : *Items)
			{
				FString Id;
				if (!V->TryGetString(Id) || !Stop.Npcs.Contains(Id) || Stop.Joins.Contains(Id)) return false;
				Stop.Joins.Add(Id);
			}
		}
	}
	Data.Stops.Add(MoveTemp(Stop));
	return true;
}

static bool Location(const FObject& Obj, FVector& Out)
{
	double E, N, H;
	if (!Number(Obj, TEXT("east"), E) || !Number(Obj, TEXT("north"), N) || !Number(Obj, TEXT("up"), H)) return false;
	Out = FVector(N, E, H) * 100.;
	return true;
}

static bool Standing(const FObject& Obj, FTransform& Out)
{
	FVector Feet;
	double Bearing;
	if (!Location(Obj, Feet) || !Number(Obj, TEXT("bearing"), Bearing) || Bearing < 0. || Bearing >= 360.) return false;
	Out = FTransform(FRotator(0., Bearing, 0.), Feet);
	return true;
}

static bool ReadEncounter(const FObject& Obj, FZankaStoryData& Data)
{
	FZankaEncounter Fight;
	const FObject* Point = nullptr;
	const FArray* Foes = nullptr;
	bool bHint = false;
	if (!Text(Obj, TEXT("id"), Fight.Id) || Data.FindEncounter(Fight.Id)
		|| !Text(Obj, TEXT("after"), Fight.After) || !Data.HasDone(Data.Stops.Num() - 1, Fight.After)
		|| !Text(Obj, TEXT("objective"), Fight.Objective) || !Obj->TryGetBoolField(TEXT("hint"), bHint)
		|| (bHint && !Text(Obj, TEXT("hint_text"), Fight.Hint))
		|| !Obj->TryGetObjectField(TEXT("center"), Point) || !Location(*Point, Fight.Center)
		|| !Number(Obj, TEXT("radius_m"), Fight.Radius) || Fight.Radius <= 0.
		|| !Obj->TryGetObjectField(TEXT("retry"), Point) || !Standing(*Point, Fight.Retry)
		|| !Obj->TryGetArrayField(TEXT("foes"), Foes) || Foes->IsEmpty()) return false;
	Fight.Radius *= 100.;
	for (const auto& Foe : *Foes)
		if (!Standing(Object(Foe), Fight.Foes.AddDefaulted_GetRef())) return false;
	Data.Encounters.Add(MoveTemp(Fight));
	return true;
}

static bool Parse(const FObject& Root, FZankaStoryData& Data)
{
	const FObject* Story = nullptr;
	const FArray* Items = nullptr;
	if (!Root->TryGetObjectField(TEXT("story"), Story) || !Story->IsValid()
		|| !Text(*Story, TEXT("title"), Data.Title)
		|| !Lines(*Story, TEXT("arrival"), Data, Data.Arrival)
		|| !Root->TryGetArrayField(TEXT("sites"), Items)) return false;
	for (const auto& Site : *Items)
	{
		const FObject S = Object(Site);
		const FArray* People = nullptr;
		if (!S || !S->TryGetArrayField(TEXT("npcs"), People)) continue;
		for (const auto& Person : *People)
		{
			const FObject P = Object(Person);
			FString Id;
			FVector Feet;
			if (!Text(P, TEXT("id"), Id) || Data.Feet.Contains(Id) || !Location(P, Feet)) return false;
			Data.Feet.Add(Id, Feet);
		}
	}
	if (!(*Story)->TryGetArrayField(TEXT("points"), Items) || Items->IsEmpty()) return false;
	for (const auto& Item : *Items)
		if (!ReadStop(Object(Item), Data, false)) return false;
	const FObject* Exit = nullptr;
	if (Data.Stops.Last().Joins.Num() != 2 || !(*Story)->TryGetObjectField(TEXT("exit"), Exit)
		|| !ReadStop(*Exit, Data, true) || !(*Story)->TryGetArrayField(TEXT("banter"), Items)) return false;
	for (const auto& Item : *Items)
	{
		const FObject Obj = Object(Item);
		FZankaBanter& B = Data.Banter.AddDefaulted_GetRef();
		double Delay;
		if (!Text(Obj, TEXT("after"), B.After) || !Data.HasDone(Data.Stops.Num() - 1, B.After)
			|| !Number(Obj, TEXT("delay"), Delay) || Delay < 0
			|| !Lines(Obj, TEXT("lines"), Data, B.Lines)) return false;
		B.Delay = float(Delay);
	}
	if (Root->HasField(TEXT("encounters")))
	{
		if (!Root->TryGetArrayField(TEXT("encounters"), Items)) return false;
		for (const auto& Item : *Items)
			if (!ReadEncounter(Object(Item), Data)) return false;
	}
	return true;
}

static bool Decode(const FString& Json, bool bScene, FZankaStoryData& Out)
{
	TSharedPtr<FJsonObject> Root;
	if (!FJsonSerializer::Deserialize(TJsonReaderFactory<>::Create(Json), Root) || !Root) return false;
	FZankaStoryData Data;
	if (bScene)
	{
		FString Source;
		if (!FFileHelper::LoadFileToString(Source, *(FPaths::ProjectDir() / TEXT("../../dist/valley/campaign-story.js")))
			|| !ZankaScript::WebDictionary(Source, TEXT("CAST"), Data.Cast)
			|| !ZankaScript::WebDictionary(Source, TEXT("MODELS"), Data.Models)) return false;
	}
	else
	{
		FString Schema;
		if (!Root->TryGetStringField(TEXT("schema"), Schema) || Schema != TEXT("zanka-story/1")
			|| !ZankaScript::Dictionary(Root, TEXT("cast"), Data.Cast)
			|| !ZankaScript::Dictionary(Root, TEXT("models"), Data.Models)) return false;
	}
	if (!ZankaScript::Parse(Root, Data)) return false;
	Out = MoveTemp(Data);
	return true;
}
}

bool FZankaStoryData::Load(FZankaStoryData& Out)
{
	const FString File = FPaths::ProjectContentDir() / TEXT("Zanka/Data/story_prologue.json");
	const bool bScene = !FPaths::FileExists(File);
	const FString Path = bScene ? FPaths::ProjectDir() / TEXT("../Generated/kamakura-escape/scene.json") : File;
	FString Json;
	return FFileHelper::LoadFileToString(Json, *Path) && ZankaScript::Decode(Json, bScene, Out);
}

bool FZankaStoryData::Decode(const FString& Json, FZankaStoryData& Out)
{
	return ZankaScript::Decode(Json, false, Out);
}

const FZankaEncounter* FZankaStoryData::FindEncounter(const FString& Id) const
{
	return Encounters.FindByPredicate([&Id](const FZankaEncounter& Fight) { return Fight.Id == Id; });
}
