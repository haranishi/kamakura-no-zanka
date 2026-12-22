#pragma once

#include "CoreMinimal.h"

struct FZankaStoryLine
{
	FString Who;
	FString Text;
	float Pause = 0;
	FString Kind;
};

struct FZankaStoryStop
{
	FString Id;
	FString Label;
	FVector2D Center = FVector2D::ZeroVector;
	double Radius = 0;
	TArray<FString> After;
	TArray<FString> Npcs;
	TArray<FString> Joins;
	TArray<FZankaStoryLine> Lines;
};

struct FZankaBanter
{
	FString After;
	float Delay = 0;
	TArray<FZankaStoryLine> Lines;
};

struct FZankaEncounter
{
	FString Id;
	FString After;
	FString Objective;
	FString Hint;
	FVector Center = FVector::ZeroVector;
	double Radius = 0.;
	FTransform Retry = FTransform::Identity;
	TArray<FTransform> Foes;
};

struct ZANKA_API FZankaStoryData
{
	FString Title;
	TMap<FString, FString> Cast;
	TMap<FString, FString> Models;
	TMap<FString, FVector> Feet;
	TArray<FZankaStoryLine> Arrival;
	TArray<FZankaStoryStop> Stops; // points followed by exit, in script order
	TArray<FZankaBanter> Banter;
	TArray<FZankaEncounter> Encounters;

	static bool Load(FZankaStoryData& Out);
	static bool Decode(const FString& Json, FZankaStoryData& Out);
	const FZankaEncounter* FindEncounter(const FString& Id) const;
	FString Beat(int32 Done) const;
	int32 DoneAt(const FString& BeatName) const;
	bool HasDone(int32 Done, const FString& Id) const;
};
