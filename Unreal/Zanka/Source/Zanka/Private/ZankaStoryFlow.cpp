#include "ZankaStoryFlow.h"

FString FZankaStoryData::Beat(int32 Done) const
{
	if (Done == 0) return TEXT("start");
	return Done == Stops.Num() ? FString(TEXT("completed")) : Stops[Done - 1].Id + TEXT("_done");
}

int32 FZankaStoryData::DoneAt(const FString& BeatName) const
{
	for (int32 I = 0; I <= Stops.Num(); ++I)
		if (Beat(I) == BeatName) return I;
	return INDEX_NONE;
}

bool FZankaStoryData::HasDone(int32 Done, const FString& Id) const
{
	for (int32 I = 0; I < Done; ++I)
		if (Stops[I].Id == Id) return true;
	return false;
}

void FZankaStoryFlow::Begin(const FZankaStoryData& Script, int32 AlreadyDone, const TArray<int32>& Played)
{
	*this = FZankaStoryFlow();
	Data = &Script;
	Done = AlreadyDone;
	bArrival = Done == 0 && !Script.Arrival.IsEmpty();
	if (bArrival) Line = 0;
	Waited.Init(0.f, Script.Banter.Num());
	PlayedIndices = Played;
}

void FZankaStoryFlow::TickBanter(float Seconds, FZankaStoryFrame& Frame)
{
	for (int32 I = 0; I < Data->Banter.Num(); ++I)
		if (Data->HasDone(Done, Data->Banter[I].After)) Waited[I] += Seconds;

	if (Speaking != INDEX_NONE)
	{
		Remaining -= Seconds;
		if (Remaining > 0) return;
		if (++Cue == Data->Banter[Speaking].Lines.Num()) Speaking = INDEX_NONE;
	}
	if (Speaking == INDEX_NONE)
	{
		for (int32 I = 0; I < Data->Banter.Num(); ++I)
		{
			const FZankaBanter& B = Data->Banter[I];
			if (PlayedIndices.Contains(I) || !Data->HasDone(Done, B.After) || Waited[I] < B.Delay) continue;
			Speaking = I;
			Cue = 0;
			PlayedIndices.Add(I);
			Frame.bSaveBanter = true;
			break;
		}
	}
	if (Speaking == INDEX_NONE) return;
	Frame.Caption = &Data->Banter[Speaking].Lines[Cue];
	const float Pause = Frame.Caption->Pause;
	Remaining = Pause > 0 ? Pause : FMath::Clamp(1.4f + .11f * Frame.Caption->Text.Len(), 2.4f, 4.6f);
	Frame.CaptionSeconds = Remaining;
}

// 二人はカメラ（主人公の約 3.2m 後ろ）より後ろを歩く。近すぎるとカメラと重なる。
static constexpr double FollowGapCm = 420.;
static constexpr double FollowStepCm = 130.;

void FZankaStoryFlow::Follow(FVector2D Hero, const TMap<FString, FVector2D>& Positions, FZankaStoryFrame& Frame)
{
	if (Trail.IsEmpty()) Trail.Add(Hero);
	while (FVector2D::Distance(Trail.Last(), Hero) >= 100.)
		Trail.Add(Trail.Last() + (Hero - Trail.Last()).GetSafeNormal() * 100.);

	// Each cursor advances only when its own capsule reaches the next bend.
	const double Length = (Trail.Num() - 1) * 100. + FVector2D::Distance(Trail.Last(), Hero);
	int32 Trim = Trail.Num() - 1;
	int32 Rank = 0;
	for (int32 I = 0; I < Done; ++I)
	{
		for (const FString& Id : Data->Stops[I].Joins)
		{
			const FVector2D* Here = Positions.Find(Id);
			const double Limit = FMath::Max(0., Length - (FollowGapCm + FollowStepCm * Rank++));
			int32& Cursor = Cursors.FindOrAdd(Id, INDEX_NONE);
			while (Here && Cursor + 1 < Trail.Num() && (Cursor + 1) * 100. <= Limit
				&& FVector2D::Distance(*Here, Trail[Cursor + 1]) <= 35.) ++Cursor;
			Trim = FMath::Min(Trim, FMath::Max(0, Cursor));
			FVector2D Target = Trail[0];
			if (Cursor >= 0 && Cursor + 1 < Trail.Num())
				Target = Trail[Cursor] + (Trail[Cursor + 1] - Trail[Cursor])
					* FMath::Clamp(Limit / 100. - Cursor, 0., 1.);
			if (Here && Limit == 0.) Target = *Here;
			Frame.FollowTargets.Add(Id, Target);
			if (!Here || FVector2D::Distance(*Here, Hero) > 1500.) Frame.bWait = true;
		}
	}
	if (Trim > 0)
	{
		Trail.RemoveAt(0, Trim, EAllowShrinking::No);
		for (auto& Entry : Cursors) Entry.Value -= Trim;
	}
}

FZankaStoryFrame FZankaStoryFlow::Step(FVector2D Hero, const TMap<FString, FVector2D>& Positions,
	bool bPressed, float Seconds)
{
	FZankaStoryFrame Frame;
	if (!Data) return Frame;
	if (bFirst && Done == 0) Frame.SaveBeat = Data->Beat(0);
	bFirst = false;
	if (Line != INDEX_NONE)
	{
		const auto& Lines = bArrival ? Data->Arrival : Data->Stops[Done].Lines;
		LineAge += Seconds;
		const float Pause = Lines[Line].Pause;
		if (Pause > 0 ? LineAge >= Pause : bPressed)
		{
			LineAge = 0;
			if (++Line == Lines.Num())
			{
				Line = INDEX_NONE;
				if (!bArrival) Frame.SaveBeat = Data->Beat(++Done);
				bArrival = false;
			}
		}
		bPressed = false;
		Seconds = 0;
	}
	if (Done == Data->Stops.Num())
	{
		Frame.bCompleted = true;
		return Frame;
	}
	const auto& Stop = Data->Stops[Done];
	for (const FString& Id : Stop.After)
		if (!Data->HasDone(Done, Id)) return Frame;
	Frame.Visible = Stop.Npcs;
	for (int32 I = 0; I < Done; ++I) Frame.Visible.Append(Data->Stops[I].Joins);

	const bool bExit = Done + 1 == Data->Stops.Num();
	const bool bNear = FVector2D::Distance(Hero, Stop.Center) <= Stop.Radius;
	if (bExit)
	{
		Follow(Hero, Positions, Frame);
		if (bNear)
		{
			// At the gate only the two distances to the gate matter.
			Frame.bWait = Frame.FollowTargets.Num() != 2;
			for (const auto& Entry : Frame.FollowTargets)
			{
				const FVector2D* Here = Positions.Find(Entry.Key);
				if (!Here || FVector2D::Distance(*Here, Stop.Center) > 1000.) Frame.bWait = true;
			}
		}
	}
	if (Line == INDEX_NONE && bNear && !Frame.bWait && bPressed) Line = 0;
	if (Line != INDEX_NONE)
	{
		const auto& Lines = bArrival ? Data->Arrival : Stop.Lines;
		Frame.Dialogue = &Lines[Line];
		Frame.bLast = Line + 1 == Lines.Num();
		return Frame;
	}
	Frame.Objective = Stop.Label;
	if (Frame.bWait)
	{
		Frame.Prompt = TEXT("二人を待つ");
		if (bNear) Frame.Objective = Frame.Prompt;
	}
	else if (bNear) Frame.Prompt = bExit ? TEXT("E  峠を越える") : TEXT("E  話す");
	TickBanter(Seconds, Frame);
	return Frame;
}
