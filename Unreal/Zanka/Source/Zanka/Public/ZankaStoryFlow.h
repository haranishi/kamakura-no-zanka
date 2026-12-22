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
	FString EncounterId;
	bool bEncounterStarted = false;
	FString SaveBeat;
	bool bHasTalkStart = false;
	FVector2D TalkStart = FVector2D::ZeroVector;
	bool bSaveBanter = false;
	TArray<FString> Visible;
	TMap<FString, FVector2D> FollowTargets;
	TMap<FString, FVector> RescueTargets;
};

class ZANKA_API FZankaStoryFlow
{
public:
	// 二人がカメラ（主人公の約 3.2 m 後方）に重ならない間隔。
	static constexpr double FollowGapCm = 420.;
	static constexpr double FollowStepCm = 130.;
	static constexpr double ReachCm = 70.;
	static constexpr double TrailJumpCm = 1000.;
	static constexpr double WaitDistanceCm = 1500.;
	static constexpr double RescueDistanceCm = 2500.;
	static constexpr float StallSeconds = 6.f;
	static constexpr double StallTravelCm = 500.;
	static constexpr double RescueGapCm = 800.;
	static constexpr double GateDistanceCm = 1000.;

	// The caller keeps the immutable script alive for the duration of play.
	void Begin(const FZankaStoryData& Script, int32 AlreadyDone = 0, TArray<int32> Played = {},
		TArray<FString> Cleared = {}, const FString& RetryId = {});
	FZankaStoryFrame Step(FVector2D Hero, const TMap<FString, FVector2D>& Positions, bool bPressed, float Seconds,
		bool bGrounded = true, double HeroZ = 0.);
	void ResetTrail();
	void ConfirmRescue(const FString& Id);
	const TArray<int32>& PlayedBanter() const { return PlayedIndices; }
	void ConfirmEncounter(const FString& Id);
	void RetryEncounter();
	const TArray<FString>& ClearedEncounters() const { return ClearedIds; }

private:
	const FZankaStoryData* Data = nullptr;
	int32 Done = 0;
	int32 Line = INDEX_NONE;
	float LineAge = 0;
	bool bArrival = false;
	bool bFirst = true;
	FVector2D TalkStart = FVector2D::ZeroVector;

	TArray<FString> ClearedIds;
	const FZankaEncounter* Active = nullptr;
	FString SuppressHintId;
	bool bResumeCaption = false;
	const FZankaEncounter* PendingEncounter() const;

	TArray<float> Waited;
	TArray<int32> PlayedIndices;
	int32 Speaking = INDEX_NONE;
	int32 Cue = 0;
	float Remaining = 0;
	void TickBanter(float Seconds, FZankaStoryFrame& Frame);

	struct FFollower
	{
		int32 Cursor = INDEX_NONE;
		int32 RescueCursor = INDEX_NONE;
		double Best = 0.;
		double Travel = 0.;
		float Stalled = 0.f;
		bool bRescued = false;

		bool NeedsRescue(double Distance, double Gap, bool bAdvanced, bool bWaiting, double Moved, float Seconds);
	};
	TArray<FVector> Trail;
	FVector LastGround = FVector::ZeroVector;
	TMap<FString, FFollower> Followers;
	void Follow(FVector Hero, const TMap<FString, FVector2D>& Positions, float Seconds, bool bNear, FZankaStoryFrame& Frame);
};
