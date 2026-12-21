#pragma once

#include "CoreMinimal.h"
#include "ZankaStoryData.h"

struct FZankaStoryFrame
{
	FString Objective;
	FString Prompt;
	// Borrowed from the script. Dialogue is persistent, Caption is a one-shot cue.
	const FZankaStoryLine* Dialogue = nullptr;
	const FZankaStoryLine* Caption = nullptr;
	float CaptionSeconds = 0;
	bool bLast = false;
	bool bWait = false;
	bool bCompleted = false;
	FString SaveBeat;
	bool bSaveBanter = false;
	TArray<FString> Visible;
	TMap<FString, FVector2D> FollowTargets;
};

class ZANKA_API FZankaStoryFlow
{
public:
	// The caller keeps the immutable script alive for the duration of play.
	void Begin(const FZankaStoryData& Script, int32 AlreadyDone = 0, const TArray<int32>& Played = {});
	FZankaStoryFrame Step(FVector2D Hero, const TMap<FString, FVector2D>& Positions, bool bPressed, float Seconds);
	const TArray<int32>& PlayedBanter() const { return PlayedIndices; }

private:
	const FZankaStoryData* Data = nullptr;
	int32 Done = 0;
	int32 Line = INDEX_NONE;
	float LineAge = 0;
	bool bArrival = false;
	bool bFirst = true;

	TArray<float> Waited;
	TArray<int32> PlayedIndices;
	int32 Speaking = INDEX_NONE;
	int32 Cue = 0;
	float Remaining = 0;
	void TickBanter(float Seconds, FZankaStoryFrame& Frame);

	TArray<FVector2D> Trail;
	TMap<FString, int32> Cursors;
	void Follow(FVector2D Hero, const TMap<FString, FVector2D>& Positions, FZankaStoryFrame& Frame);
};
