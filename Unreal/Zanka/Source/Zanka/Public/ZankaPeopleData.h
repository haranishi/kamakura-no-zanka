#pragma once

#include "ZankaPeopleRules.h"

struct FZankaPeopleClip
{
	FString Anim;
	double Speed = 0.;
};

struct FZankaPeopleBody
{
	FString Mesh;
	TMap<EZankaPersonClip, FZankaPeopleClip> Clips;
	int32 DyeCount = INDEX_NONE;
};

struct FZankaResident : FZankaPerson
{
	FString Id;
	int32 Body = INDEX_NONE, Route = INDEX_NONE, Guardian = INDEX_NONE;
	TArray<float> Dye;
};

struct ZANKA_API FZankaPeopleData
{
	FString Map;
	TArray<FZankaPeopleBody> Bodies;
	TArray<FZankaPersonRoute> Routes;
	TArray<FZankaResident> People;

	const FZankaPersonRoute* Path(const FZankaResident& P) const
	{
		return P.Route == INDEX_NONE ? nullptr : &Routes[P.Route];
	}
	static bool Decode(const FString& Json, FZankaPeopleData& Out);
	static bool Load(const FString& Level, FZankaPeopleData& Out, bool& bMissing);
};
