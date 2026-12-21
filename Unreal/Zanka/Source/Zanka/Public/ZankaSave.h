#pragma once

#include "CoreMinimal.h"

struct FZankaStoryData;
enum class EZankaLoad { Missing, Invalid, Ready };

struct ZANKA_API FZankaSave
{
	FString Beat;
	FVector Hero = FVector::ZeroVector;
	double Yaw = 0;
	TArray<int32> Played;

	static bool Decode(const FString& Json, const FZankaStoryData& Data, FZankaSave& Out);
	static EZankaLoad Read(const FZankaStoryData& Data, FZankaSave& Out);
	bool Write() const;
	static bool Discard();
};
