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

void FZankaStoryFlow::Begin(const FZankaStoryData& Script, int32 AlreadyDone, TArray<int32> Played,
	TArray<FString> Cleared, const FString& RetryId)
{
	*this = FZankaStoryFlow();
	Data = &Script;
	Done = AlreadyDone;
	bArrival = Done == 0 && !Script.Arrival.IsEmpty();
	if (bArrival) Line = 0;
	Waited.Init(0.f, Script.Banter.Num());
	PlayedIndices = MoveTemp(Played);
	ClearedIds = MoveTemp(Cleared);
	SuppressHintId = RetryId;
}

const FZankaEncounter* FZankaStoryFlow::PendingEncounter() const
{
	if (Done == 0) return nullptr;
	// 古い保存から再開しても、通過済みの区間の敵を背後に出さない。
	for (const auto& Fight : Data->Encounters)
		if (Fight.After == Data->Stops[Done - 1].Id && !ClearedIds.Contains(Fight.Id)) return &Fight;
	return nullptr;
}

void FZankaStoryFlow::ConfirmEncounter(const FString& Id)
{
	if (!Active || Active->Id != Id) return;
	ClearedIds.Add(Id);
	Active = nullptr;
	bResumeCaption = Speaking != INDEX_NONE;
}

void FZankaStoryFlow::RetryEncounter()
{
	if (Active) SuppressHintId = Active->Id;
	ResetTrail();
}

void FZankaStoryFlow::TickBanter(float Seconds, FZankaStoryFrame& Frame)
{
	for (int32 I = 0; I < Data->Banter.Num(); ++I)
		if (Data->HasDone(Done, Data->Banter[I].After)) Waited[I] += Seconds;

	if (Speaking != INDEX_NONE)
	{
		Remaining -= Seconds;
		if (bResumeCaption && Remaining > 0)
		{
			Frame.Caption = &Data->Banter[Speaking].Lines[Cue];
			Frame.CaptionSeconds = Remaining;
		}
		bResumeCaption = false;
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

void FZankaStoryFlow::ResetTrail()
{
	Trail.Reset();
	Followers.Reset();
}

bool FZankaStoryFlow::FFollower::NeedsRescue(double Distance, double Gap, bool bAdvanced, bool bWaiting,
	double Moved, float Seconds)
{
	// 横避けの往復で停滞時間をリセットしない。「二人を待つ」間は主人公が静止しても救出する。
	if (bAdvanced || Gap + 5. < Best || (!bWaiting && Gap <= 15.))
	{
		Best = Gap;
		Travel = 0.;
		Stalled = 0.f;
	}
	else
	{
		if (Best == 0.) Best = Gap;
		Travel += Moved;
		Stalled += Seconds;
	}
	return Distance > RescueDistanceCm || (Stalled >= StallSeconds && (Travel >= StallTravelCm || bWaiting));
}

void FZankaStoryFlow::ConfirmRescue(const FString& Id)
{
	FFollower& State = Followers.FindChecked(Id);
	if (State.RescueCursor == INDEX_NONE) return;
	const int32 Next = State.RescueCursor;
	State = FFollower();
	State.Cursor = Next;
	State.bRescued = true;
}

void FZankaStoryFlow::Follow(FVector Hero, const TMap<FString, FVector2D>& Positions, float Seconds,
	bool bNear, FZankaStoryFrame& Frame)
{
	constexpr double Spacing = 100.;
	if (!Trail.IsEmpty() && FVector::Dist(LastGround, Hero) > TrailJumpCm) ResetTrail();
	if (Trail.IsEmpty())
	{
		Trail.Add(Hero);
		LastGround = Hero;
	}
	const double Travel = FVector::Dist2D(LastGround, Hero);
	LastGround = Hero;
	while (FVector::Dist2D(Trail.Last(), Hero) >= Spacing)
	{
		const FVector Delta = Hero - Trail.Last();
		Trail.Add(Trail.Last() + Delta * (Spacing / Delta.Size2D()));
	}

	// 二人が追いついた後にも、救出先の足場を残しておく。
	const double Length = (Trail.Num() - 1) * Spacing + FVector::Dist2D(Trail.Last(), Hero);
	int32 Trim = FMath::Max(0, int32((Length - RescueGapCm - Spacing) / Spacing));
	int32 Rank = 0;
	for (int32 I = 0; I < Done; ++I)
	{
		for (const FString& Id : Data->Stops[I].Joins)
		{
			const FVector2D* Here = Positions.Find(Id);
			const double Limit = FMath::Max(0., Length - (FollowGapCm + FollowStepCm * Rank));
			FFollower& State = Followers.FindOrAdd(Id);
			State.RescueCursor = INDEX_NONE;
			int32& Cursor = State.Cursor;
			const int32 Before = Cursor;
			while (Here && Cursor + 1 < Trail.Num() && (Cursor + 1) * Spacing <= Limit
				&& FVector2D::Distance(*Here, FVector2D(Trail[Cursor + 1])) <= ReachCm) ++Cursor;
			FVector2D Target(Trail[0]);
			if (Cursor >= 0 && Cursor + 1 < Trail.Num())
				Target = FVector2D(Trail[Cursor]) + FVector2D(Trail[Cursor + 1] - Trail[Cursor])
					* FMath::Clamp(Limit / Spacing - Cursor, 0., 1.);
			// 戦いや復帰で離れた後は、主人公が立ち止まっていても歩み寄る。
			if (Here && Limit == 0. && FVector2D::Distance(*Here, Target) <= FollowGapCm + FollowStepCm * Rank) Target = *Here;
			Frame.FollowTargets.Add(Id, Target);
			if (!Here) Frame.bWait = true;
			else
			{
				const double Distance = FVector2D::Distance(*Here, FVector2D(Hero));
				const bool bWaiting = bNear ? FVector2D::Distance(*Here, Data->Stops.Last().Center) > GateDistanceCm
					: Distance > WaitDistanceCm;
				if (bWaiting) Frame.bWait = true;
				if (State.NeedsRescue(Distance, FVector2D::Distance(*Here, Target), Cursor != Before, bWaiting, Travel, Seconds))
				{
					// 峠の縁で同じ障害物に再度阻まれたら、主人公の足場の周囲を探す。
					const bool bAtHero = bNear && bWaiting && State.bRescued;
					const int32 Index = FMath::Max(0, int32((Length - RescueGapCm) / Spacing) - Rank);
					Frame.RescueTargets.Add(Id, bAtHero ? Hero : Trail[Index]);
					// 床が見つからなければ進めず、次のコマでも救出を試みる。
					State.RescueCursor = bAtHero ? int32(Limit / Spacing) : Index;
				}
			}
			Trim = FMath::Min(Trim, FMath::Max(0, Cursor));
			++Rank;
		}
	}
	if (Trim > 0)
	{
		Trail.RemoveAt(0, Trim, EAllowShrinking::No);
		for (auto& Entry : Followers)
		{
			Entry.Value.Cursor -= Trim;
			if (Entry.Value.RescueCursor != INDEX_NONE) Entry.Value.RescueCursor -= Trim;
		}
	}
}

FZankaStoryFrame FZankaStoryFlow::Step(FVector2D Hero, const TMap<FString, FVector2D>& Positions,
	bool bPressed, float Seconds, bool bGrounded, double HeroZ)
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
				if (!bArrival)
				{
					Frame.SaveBeat = Data->Beat(++Done);
					Frame.bHasTalkStart = true;
					Frame.TalkStart = TalkStart;
				}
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
	const FZankaEncounter* Pending = Active ? Active : PendingEncounter();
	if (Pending && Line == INDEX_NONE)
	{
		const FVector2D Center(Pending->Center);
		// 道を外れても、次の節目側へ中心を越えれば始める。
		if (!Active && (bNear || FVector2D::Distance(Hero, Center) <= Pending->Radius
			|| FVector2D::DotProduct(Hero - Center, Stop.Center - Center) > 0.))
		{
			Active = Pending;
			Frame.bEncounterStarted = true;
			Frame.SaveBeat = Data->Beat(Done);
		}
		if (Active)
		{
			Frame.EncounterId = Active->Id;
			Frame.Objective = Active->Objective;
			if (SuppressHintId != Active->Id) Frame.Prompt = Active->Hint;
			return Frame;
		}
	}
	if (bExit)
	{
		if (bGrounded) Follow(FVector(Hero.X, Hero.Y, HeroZ), Positions, Seconds, bNear, Frame);
		else Frame.bWait = true;
		if (bNear && Frame.FollowTargets.Num() != 2) Frame.bWait = true;
	}
	if (!Pending && Line == INDEX_NONE && bNear && !Frame.bWait && bPressed)
	{
		Line = 0;
		TalkStart = Hero;
	}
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
	else if (!Pending && bNear) Frame.Prompt = bExit ? TEXT("E  峠を越える") : TEXT("E  話す");
	TickBanter(Seconds, Frame);
	return Frame;
}
