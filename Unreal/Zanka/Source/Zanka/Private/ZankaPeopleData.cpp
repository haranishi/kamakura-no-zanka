#include "ZankaPeopleData.h"

#include "Dom/JsonObject.h"
#include "Dom/JsonValue.h"
#include "Misc/FileHelper.h"
#include "Misc/Paths.h"
#include "Serialization/JsonReader.h"
#include "Serialization/JsonSerializer.h"

namespace ZankaPeopleJson
{
using R = EZankaPersonRole;
using C = EZankaPersonClip;
using FObject = TSharedPtr<FJsonObject>;
using FValue = TSharedPtr<FJsonValue>;
using FArray = TArray<FValue>;

static const TCHAR* const Roles[] = {
	TEXT("walker"), TEXT("chat"), TEXT("sitter"), TEXT("farmer"), TEXT("worshipper"),
	TEXT("child"), TEXT("shore"), TEXT("traveller"), TEXT("idle"), TEXT("post"), TEXT("patrol")
};
static const TCHAR* const Clips[] = {
	TEXT("Walk"), TEXT("Run"), TEXT("Look"), TEXT("Stand"), TEXT("Chat"), TEXT("Talk"), TEXT("Bow"),
	TEXT("Wave"), TEXT("Pull"), TEXT("Bend"), TEXT("Sit"), TEXT("SitL2"), TEXT("SitL1"), TEXT("SitR1"), TEXT("SitR2")
};

template <typename T, int32 N>
static bool Name(const FString& Key, const TCHAR* const (&Names)[N], T& Out)
{
	for (int32 I = 0; I < N; ++I)
	{
		if (!Key.Equals(Names[I], ESearchCase::CaseSensitive)) continue;
		Out = T(I);
		return true;
	}
	return false;
}

static FObject Object(const FValue& V)
{
	const FObject* Result = nullptr;
	return V && V->TryGetObject(Result) ? *Result : nullptr;
}

// TryGetNumber は文字列や真偽値も数に直すため、変換する前に型を調べる。
static bool Number(const FValue& V, double& Out)
{
	return V && V->Type == EJson::Number && V->TryGetNumber(Out) && FMath::IsFinite(Out) && FMath::Abs(Out) <= MAX_flt;
}

static bool Integer(const FValue& V, int32& Out)
{
	double D;
	if (!Number(V, D) || D < 0. || D > MAX_int32 || D != double(int32(D))) return false;
	Out = int32(D);
	return true;
}

static bool Text(const FObject& Obj, const TCHAR* Key, FString& Out)
{
	return Obj && Obj->HasTypedField<EJson::String>(Key) && Obj->TryGetStringField(Key, Out) && !Out.TrimStartAndEnd().IsEmpty();
}

static bool Body(const FObject& Obj, FZankaPeopleBody& Out)
{
	const FObject* Dict = nullptr;
	if (!Text(Obj, TEXT("mesh"), Out.Mesh) || !Obj->TryGetObjectField(TEXT("clips"), Dict) || !Dict->IsValid()) return false;
	for (const auto& Pair : (*Dict)->Values)
	{
		C Clip;
		const FObject Item = Object(Pair.Value);
		FZankaPeopleClip Asset;
		if (!Name(FString(FStringView(Pair.Key)), Clips, Clip) || !Text(Item, TEXT("anim"), Asset.Anim)
			|| !Number(Item->TryGetField(TEXT("speed")), Asset.Speed) || Asset.Speed < 0.) return false;
		Out.Clips.Add(Clip, MoveTemp(Asset));
	}
	return Out.Clips.Contains(C::Look) || Out.Clips.Contains(C::Walk);
}

static bool Route(const FValue& Value, FZankaPersonRoute& Out)
{
	const FArray* Items = nullptr;
	if (!Value || !Value->TryGetArray(Items)) return false;
	TArray<FVector> Points;
	for (const FValue& Item : *Items)
	{
		const FArray* Point = nullptr;
		double X, Y, Z;
		if (!Item || !Item->TryGetArray(Point) || Point->Num() != 3 || !Number((*Point)[0], X)
			|| !Number((*Point)[1], Y) || !Number((*Point)[2], Z)) return false;
		Points.Emplace(X, Y, Z);
	}
	return Out.Build(Points);
}

static bool Person(const FObject& Obj, const TMap<FString, int32>& Bodies, FZankaPeopleData& Data, FZankaResident& P)
{
	FString Role, Kind;
	const FArray* Dye = nullptr;
	if (!Text(Obj, TEXT("id"), P.Id) || !Text(Obj, TEXT("role"), Role) || !Name(Role, Roles, P.Role)
		|| !Text(Obj, TEXT("body"), Kind) || !Bodies.Contains(Kind)
		|| !Number(Obj->TryGetField(TEXT("x")), P.Position.X) || !Number(Obj->TryGetField(TEXT("y")), P.Position.Y)
		|| !Number(Obj->TryGetField(TEXT("z")), P.Position.Z) || !Number(Obj->TryGetField(TEXT("yaw")), P.Yaw)
		|| !Number(Obj->TryGetField(TEXT("scale")), P.Scale) || P.Scale <= 0.
		|| !Number(Obj->TryGetField(TEXT("phase")), P.Phase) || !Integer(Obj->TryGetField(TEXT("variant")), P.Variant)
		|| !Obj->TryGetArrayField(TEXT("dye"), Dye)) return false;
	P.Yaw = FMath::Fmod(P.Yaw, 360.);
	P.Body = Bodies.FindChecked(Kind);
	int32& Count = Data.Bodies[P.Body].DyeCount;
	if (Count != INDEX_NONE && Count != Dye->Num()) return false;
	Count = Dye->Num();
	for (const FValue& V : *Dye)
	{
		double D;
		if (!Number(V, D)) return false;
		P.Dye.Add(float(D));
	}
	if (Obj->HasField(TEXT("harbor")) && (!Obj->HasTypedField<EJson::Boolean>(TEXT("harbor"))
		|| !Obj->TryGetBoolField(TEXT("harbor"), P.bHarbor))) return false;
	const bool Trip = P.Role == R::Traveller, Moving = Trip || P.Role == R::Patrol || P.Role == R::Walker || P.Role == R::Child;
	if (Moving != Obj->HasField(TEXT("route"))) return false;
	if (Moving && (!Integer(Obj->TryGetField(TEXT("route")), P.Route) || !Data.Routes.IsValidIndex(P.Route))) return false;
	if ((Trip || P.Role == R::Patrol || Obj->HasField(TEXT("speed"))) && (!Number(Obj->TryGetField(TEXT("speed")), P.Speed)
		|| ((Trip || P.Role == R::Patrol) && P.Speed <= 0.))) return false;
	if ((Trip || Obj->HasField(TEXT("start"))) && !Number(Obj->TryGetField(TEXT("start")), P.Start)) return false;
	if ((Trip || Obj->HasField(TEXT("side"))) && !Number(Obj->TryGetField(TEXT("side")), P.Side)) return false;
	return true;
}

static bool Read(const FObject& Root, FZankaPeopleData& Data)
{
	const FArray *Paths = nullptr, *Items = nullptr;
	const FObject* Dict = nullptr;
	FString Schema;
	if (!Text(Root, TEXT("schema"), Schema) || !Schema.Equals(TEXT("zanka-people-ue/1"), ESearchCase::CaseSensitive)
		|| !Text(Root, TEXT("map"), Data.Map) || !Root->TryGetObjectField(TEXT("bodies"), Dict) || !Dict->IsValid()
		|| !Root->TryGetArrayField(TEXT("routes"), Paths) || !Root->TryGetArrayField(TEXT("people"), Items)
		|| Items->IsEmpty()) return false;
	TMap<FString, int32> Bodies, Ids;
	for (const auto& Pair : (*Dict)->Values)
	{
		Bodies.Add(FString(FStringView(Pair.Key)), Data.Bodies.Num());
		if (!Body(Object(Pair.Value), Data.Bodies.AddDefaulted_GetRef())) return false;
	}
	for (const FValue& Path : *Paths)
		if (!Route(Path, Data.Routes.AddDefaulted_GetRef())) return false;
	TMap<int32, FString> Guardians;
	for (const FValue& Item : *Items)
	{
		const FObject Obj = Object(Item);
		const int32 Index = Data.People.Num();
		FZankaResident& P = Data.People.AddDefaulted_GetRef();
		if (!Person(Obj, Bodies, Data, P) || Ids.Contains(P.Id)) return false;
		Ids.Add(P.Id, Index);
		if (Obj->HasField(TEXT("guardian")) && (P.Role != R::Traveller
			|| !Text(Obj, TEXT("guardian"), Guardians.Add(Index)))) return false;
	}
	// 並び順にかかわらず、同じ道を行く大人だけを連れにできる。
	for (const auto& Pair : Guardians)
	{
		const int32* Adult = Ids.Find(Pair.Value);
		FZankaResident& P = Data.People[Pair.Key];
		if (!Adult || Guardians.Contains(*Adult) || Data.People[*Adult].Role != R::Traveller
			|| Data.People[*Adult].Route != P.Route) return false;
		P.Guardian = *Adult;
	}
	return true;
}
}

bool FZankaPeopleData::Decode(const FString& Json, FZankaPeopleData& Out)
{
	TSharedPtr<FJsonObject> Root;
	FZankaPeopleData Data;
	if (!FJsonSerializer::Deserialize(TJsonReaderFactory<>::Create(Json), Root) || !ZankaPeopleJson::Read(Root, Data)) return false;
	Out = MoveTemp(Data);
	return true;
}

bool FZankaPeopleData::Load(const FString& Level, FZankaPeopleData& Out, bool& bMissing)
{
	const FString File = FPaths::ProjectContentDir() / FString::Printf(TEXT("Zanka/Data/people_%s.json"), *Level);
	bMissing = !FPaths::FileExists(File);
	FString Json;
	return !bMissing && FFileHelper::LoadFileToString(Json, *File) && Decode(Json, Out);
}
