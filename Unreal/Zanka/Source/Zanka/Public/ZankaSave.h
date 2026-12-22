#pragma once

#include "CoreMinimal.h"

struct FZankaStoryData;
enum class EZankaLoad { Missing, Invalid, Ready };

struct ZANKA_API FZankaSave
{
	static constexpr double MaxSlideAfterTalkCm = 5000.;

	FString Beat;
	FVector Hero = FVector::ZeroVector;
	double Yaw = 0;
	bool bHasTalkStart = false;
	FVector2D TalkStart = FVector2D::ZeroVector;
	TArray<int32> Played;
	TArray<FString> Cleared;
	FString Encounter;

	static bool IsStopPositionValid(FVector2D HeroPos, bool bHasStart, FVector2D StartPos,
		FVector2D StopCenter, double StopRadius);
	static bool Decode(const FString& Json, const FZankaStoryData& Data, FZankaSave& Out);
	static EZankaLoad Read(const FZankaStoryData& Data, FZankaSave& Out);
	bool Encode(FString& Json) const;
	bool Write() const;
	static bool Discard();
};
