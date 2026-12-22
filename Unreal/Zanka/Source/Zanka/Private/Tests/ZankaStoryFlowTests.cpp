#include "ZankaStoryFlow.h"

#if WITH_DEV_AUTOMATION_TESTS
#include "Misc/AutomationTest.h"
#include "ZankaSave.h"
#include "ZankaWalkBot.h"
#include <limits>

namespace ZankaFlowTests
{
// Synthetic script: no map, assets, translated lines or filesystem required.
static FZankaStoryData Script()
{
	FZankaStoryData D;
	D.Arrival.SetNum(2);
	D.Stops.SetNum(3);
	for (int32 I = 0; I < D.Stops.Num(); ++I)
	{
		auto& S = D.Stops[I];
		S.Id = FString::FromInt(I);
		S.Label = S.Id;
		S.Center = FVector2D(I * 4000., 0.);
		S.Radius = 500.;
		S.Lines.SetNum(1);
		if (I) S.After.Add(D.Stops[I - 1].Id);
	}
	D.Stops[0].Npcs = {TEXT("x")};
	D.Stops[1].Npcs = {TEXT("a"), TEXT("b")};
	D.Stops[1].Joins = D.Stops[1].Npcs;
	D.Banter.SetNum(2);
	for (int32 I = 0; I < D.Banter.Num(); ++I)
	{
		D.Banter[I].After = D.Stops[1].Id;
		D.Banter[I].Delay = 2.f + I * 8.f;
		D.Banter[I].Lines.SetNum(2);
		D.Banter[I].Lines[0].Pause = 1.f;
	}
	return D;
}

static FZankaStoryData WithEncounters()
{
	FZankaStoryData D = Script();
	for (int32 I = 0; I < 2; ++I)
	{
		auto& Fight = D.Encounters.AddDefaulted_GetRef();
		Fight.Id = I ? TEXT("return") : TEXT("descent");
		Fight.After = D.Stops[I].Id;
		Fight.Objective = TEXT("兵を退ける");
		if (!I) Fight.Hint = TEXT("手引き");
		Fight.Center = FVector(I * 4000. + 2000., 0., 0.);
		Fight.Radius = 1400.;
		Fight.Retry = FTransform(FRotator(0., -90., 0.), Fight.Center - FVector(1200., 0., 0.));
		Fight.Foes.Init(FTransform::Identity, I + 1);
	}
	return D;
}

static TMap<FString, FVector2D> Pair(FVector2D A, FVector2D B)
{
	TMap<FString, FVector2D> Result;
	Result.Add(TEXT("a"), A);
	Result.Add(TEXT("b"), B);
	return Result;
}
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaStoryArrival, "Zanka.Story.Arrival",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaStoryArrival::RunTest(const FString& Parameters)
{
	const auto D = ZankaFlowTests::Script();
	FZankaStoryFlow F;
	F.Begin(D);
	const auto P = D.Stops[0].Center;
	const auto First = F.Step(P, {}, false, 0);
	TestTrue(TEXT("Start"), First.SaveBeat == TEXT("start") && First.Dialogue == &D.Arrival[0]);
	const auto Last = F.Step(P, {}, true, 0);
	TestTrue(TEXT("Send"), Last.Dialogue == &D.Arrival[1] && Last.bLast);
	const auto Free = F.Step(P, {}, true, 0);
	TestTrue(TEXT("Closing press consumed"), !Free.Dialogue && Free.Objective == D.Stops[0].Label);
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaStoryPrerequisite, "Zanka.Story.Prerequisite",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaStoryPrerequisite::RunTest(const FString& Parameters)
{
	auto D = ZankaFlowTests::Script();
	D.Arrival.Reset();
	FZankaStoryFlow F;
	F.Begin(D);
	const auto Early = F.Step(D.Stops[1].Center, {}, true, 0);
	TestTrue(TEXT("Hidden"), Early.Visible == D.Stops[0].Npcs && !Early.Dialogue);
	const auto Talk = F.Step(D.Stops[0].Center, {}, true, 0);
	TestTrue(TEXT("Still hidden"), Talk.Dialogue && Talk.Visible == D.Stops[0].Npcs);
	const auto Next = F.Step(D.Stops[0].Center, {}, true, 0);
	TestTrue(TEXT("Unlocked after last line"), Next.SaveBeat == D.Beat(1) && Next.Visible == D.Stops[1].Npcs);
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaStoryDistance, "Zanka.Story.Distance",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaStoryDistance::RunTest(const FString& Parameters)
{
	const auto D = ZankaFlowTests::Script();
	FZankaStoryFlow F;
	F.Begin(D, 1);
	const auto P = D.Stops[1].Center;
	TestFalse(TEXT("Too far"), F.Step(P + FVector2D(0, 501), {}, true, 0).Dialogue != nullptr);
	TestFalse(TEXT("Must press"), F.Step(P, {}, false, 0).Dialogue != nullptr);
	TestTrue(TEXT("Boundary"), F.Step(P + FVector2D(0, 500), {}, true, 0).Dialogue != nullptr);
	const auto Joined = F.Step(P, {}, true, 0);
	TestTrue(TEXT("Both join at checkpoint"), Joined.FollowTargets.Num() == 2 && Joined.SaveBeat == D.Beat(2));
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaStoryPause, "Zanka.Story.Pause",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaStoryPause::RunTest(const FString& Parameters)
{
	auto D = ZankaFlowTests::Script();
	D.Arrival[0].Pause = 1.25f;
	FZankaStoryFlow F;
	F.Begin(D);
	const auto P = FVector2D::ZeroVector;
	TestTrue(TEXT("Ignore send"), F.Step(P, {}, true, 1.f).Dialogue == &D.Arrival[0]);
	TestTrue(TEXT("Automatic"), F.Step(P, {}, false, .25f).Dialogue == &D.Arrival[1]);
	TestTrue(TEXT("No queued press"), F.Step(P, {}, false, 3.f).Dialogue == &D.Arrival[1]);
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaStoryWait, "Zanka.Story.Wait",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaStoryWait::RunTest(const FString& Parameters)
{
	const auto D = ZankaFlowTests::Script();
	FZankaStoryFlow F;
	F.Begin(D, 2);
	const auto P = D.Stops[1].Center;
	auto People = ZankaFlowTests::Pair(P, P - FVector2D(0, 1501));
	const auto Wait = F.Step(P, People, false, 0);
	TestTrue(TEXT("Wait for slower walker"), Wait.bWait && Wait.Prompt == TEXT("二人を待つ"));
	People[TEXT("b")] = P - FVector2D(0, 1500);
	TestFalse(TEXT("Caught up"), F.Step(P, People, false, 0).bWait);
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaStoryExit, "Zanka.Story.Exit",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaStoryExit::RunTest(const FString& Parameters)
{
	auto D = ZankaFlowTests::Script();
	D.Stops.Last().Radius = 600.;
	FZankaStoryFlow F;
	F.Begin(D, 2);
	const auto P = D.Stops.Last().Center;
	const auto Alone = F.Step(P, {}, true, 0);
	TestTrue(TEXT("No followers"), !Alone.Dialogue && Alone.Objective == TEXT("二人を待つ"));
	auto People = ZankaFlowTests::Pair(P, P + FVector2D(1001, 0));
	TestFalse(TEXT("Only one"), F.Step(P, People, true, 0).Dialogue != nullptr);
	People[TEXT("b")] = P + FVector2D(1000, 0);
	TestFalse(TEXT("Hero outside"), F.Step(P + FVector2D(601, 0), People, true, 0).Dialogue != nullptr);
	TestFalse(TEXT("No auto exit"), F.Step(P, People, false, 0).bCompleted);
	TestTrue(TEXT("Opposite edges"), F.Step(P - FVector2D(600, 0), People, true, 0).Dialogue == &D.Stops.Last().Lines[0]);
	const auto End = F.Step(P, People, true, 0);
	TestTrue(TEXT("After dialogue"), End.bCompleted && End.SaveBeat == TEXT("completed"));
	TestTrue(TEXT("Single save"), F.Step(P, People, true, 0).SaveBeat.IsEmpty());
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaStoryTrail, "Zanka.Story.Trail",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaStoryTrail::RunTest(const FString& Parameters)
{
	const auto D = ZankaFlowTests::Script();
	FZankaStoryFlow F;
	F.Begin(D, 2);
	const FVector2D P(0, 0), Corner(600, 0), End(600, 900);
	auto People = ZankaFlowTests::Pair(P, P);
	F.Step(P, People, false, 0);
	F.Step(Corner, People, false, 3);
	for (int32 I = 1; I <= 6; ++I)
	{
		const auto Frame = F.Step(End, People, false, .5f);
		const auto* A = Frame.FollowTargets.Find(TEXT("a"));
		TestTrue(TEXT("Follow via corner"), A && A->Equals(FVector2D(I * 100, 0), .1));
		if (!A) return false;
		People[TEXT("a")] = *A;
	}
	const auto Turn = F.Step(End, People, false, .5f);
	const auto* B = Turn.FollowTargets.Find(TEXT("b"));
	const auto* A = Turn.FollowTargets.Find(TEXT("a"));
	TestTrue(TEXT("Independent cursors"), A && B && A->Y > 0 && B->X == 100. && B->Y == 0.);
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaStoryBanter, "Zanka.Story.Banter",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaStoryBanter::RunTest(const FString& Parameters)
{
	const auto D = ZankaFlowTests::Script();
	FZankaStoryFlow F;
	F.Begin(D, 1);
	const auto P = D.Stops[1].Center;
	const auto People = ZankaFlowTests::Pair(P, P);
	TestTrue(TEXT("Before rescue"), !F.Step(P, People, false, 50).Caption);
	F.Step(P, People, true, 0);
	F.Step(P, People, true, 5);
	TestTrue(TEXT("Delay from end"), !F.Step(P, People, false, 1).Caption);
	const auto First = F.Step(P, People, false, 1);
	TestTrue(TEXT("First unlocked"), !First.Dialogue && First.Caption == &D.Banter[0].Lines[0] && First.bSaveBanter);
	TestTrue(TEXT("No repeat"), !F.Step(P, People, true, .5f).Caption);
	TestTrue(TEXT("Pause elapsed"), F.Step(P, People, false, .5f).Caption == &D.Banter[0].Lines[1]);
	TestTrue(TEXT("Second"), F.Step(P, People, false, 7).Caption == &D.Banter[1].Lines[0]);
	TestTrue(TEXT("Final cue"), F.Step(P, People, false, 1).Caption == &D.Banter[1].Lines[1]);
	TestTrue(TEXT("Exactly twice"), !F.Step(P, People, false, 100).Caption && F.PlayedBanter().Num() == 2);
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaStoryResume, "Zanka.Story.Resume",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaStoryResume::RunTest(const FString& Parameters)
{
	const auto D = ZankaFlowTests::Script();
	FZankaStoryFlow F;
	const auto P = D.Stops[1].Center;
	for (int32 I = 0; I <= D.Stops.Num(); ++I)
		TestEqual(TEXT("Beat round trip"), D.DoneAt(D.Beat(I)), I);
	TestEqual(TEXT("Unknown beat"), D.DoneAt(TEXT("invalid")), int32(INDEX_NONE));
	F.Begin(D, 1);
	TestTrue(TEXT("Second objective"), F.Step(P, {}, false, 0).Objective == D.Stops[1].Label);
	F.Begin(D, 2, {0});
	const auto Return = F.Step(P, ZankaFlowTests::Pair(P, P), false, 11);
	TestTrue(TEXT("Skip played"), Return.FollowTargets.Num() == 2 && Return.Caption == &D.Banter[1].Lines[0]);
	F.Begin(D, D.Stops.Num());
	TestTrue(TEXT("End banner"), F.Step(P, {}, false, 0).bCompleted);
	F.Begin(D);
	TestTrue(TEXT("Restart"), F.PlayedBanter().IsEmpty() && F.Step(P, {}, false, 0).Dialogue == &D.Arrival[0]);
	return true;
}
IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaStoryLag, "Zanka.Story.Lag",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaStoryLag::RunTest(const FString& Parameters)
{
	const auto D = ZankaFlowTests::Script();
	FZankaStoryFlow F;
	F.Begin(D, 2);
	const FVector2D Origin(0, 0);
	auto People = ZankaFlowTests::Pair(Origin, Origin);
	// Walk 30 m in half-metre increments, retiring consumed samples along the way.
	for (int32 I = 0; I <= 60; ++I)
	{
		const auto Frame = F.Step(FVector2D(I * 50, 0), People, false, .5f);
		TestEqual(TEXT("Both targets retained"), Frame.FollowTargets.Num(), 2);
		People = Frame.FollowTargets;
	}
	const auto* A = People.Find(TEXT("a"));
	const auto* B = People.Find(TEXT("b"));
	const double First = 3000. - FZankaStoryFlow::FollowGapCm;
	TestTrue(TEXT("二人の追従間隔"), A && B && A->Equals(FVector2D(First, 0), .1)
		&& B->Equals(FVector2D(First - FZankaStoryFlow::FollowStepCm, 0), .1));
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaStoryRescue, "Zanka.Story.Rescue",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaStoryRescue::RunTest(const FString& Parameters)
{
	const auto D = ZankaFlowTests::Script();
	FZankaStoryFlow F;
	F.Begin(D, 2);
	const FVector2D P(0, 0);
	auto People = ZankaFlowTests::Pair(P, P);
	F.Step(P, People, false, 0);
	const FVector2D H(FZankaStoryFlow::TrailJumpCm, 0);
	People[TEXT("a")] = H - FVector2D(FZankaStoryFlow::RescueDistanceCm, 0);
	TestTrue(TEXT("距離の境界は救出しない"), F.Step(H, People, false, 0).RescueTargets.IsEmpty());
	People[TEXT("a")].X -= 1.;
	const auto Far = F.Step(H, People, false, 0);
	const auto* Site = Far.RescueTargets.Find(TEXT("a"));
	TestTrue(TEXT("離れた一人だけを道の後方へ"), Site && Far.RescueTargets.Num() == 1
		&& FVector2D(*Site).Equals(H - FVector2D(FZankaStoryFlow::RescueGapCm, 0), .1));
	if (!Site) return false;
	TestTrue(TEXT("配置失敗なら再試行"), F.Step(H, People, false, 0).RescueTargets.Contains(TEXT("a")));
	F.ConfirmRescue(TEXT("a"));
	People[TEXT("a")] = FVector2D(*Site);
	const auto After = F.Step(H, People, false, 0);
	TestTrue(TEXT("救出後に元の道を逆走しない"), After.RescueTargets.IsEmpty()
		&& After.FollowTargets.FindChecked(TEXT("a")).X > Site->X);

	F.Begin(D, 2);
	People = ZankaFlowTests::Pair(P, P);
	F.Step(P, People, false, 0);
	const FVector2D Moved(FZankaStoryFlow::StallTravelCm, 0);
	TestTrue(TEXT("停滞の期限前"), F.Step(Moved, People, false, FZankaStoryFlow::StallSeconds - .5f).RescueTargets.IsEmpty());
	TestTrue(TEXT("移動量と時間が閾値に到達"), F.Step(Moved, People, false, .5f).RescueTargets.Contains(TEXT("a")));
	F.Begin(D, 2);
	F.Step(P, People, false, 0);
	TestTrue(TEXT("待機は停滞に含めない"), F.Step(P, People, false, FZankaStoryFlow::StallSeconds).RescueTargets.IsEmpty());
	F.Step(H, People, false, 0);
	People[TEXT("a")].X = 20.;
	TestFalse(TEXT("目標へ進んだ人は救出しない"),
		F.Step(H, People, false, FZankaStoryFlow::StallSeconds).RescueTargets.Contains(TEXT("a")));

	F.Begin(D, 2);
	const FVector2D Gate = D.Stops.Last().Center;
	People = ZankaFlowTests::Pair(Gate, Gate - FVector2D(FZankaStoryFlow::GateDistanceCm + 1., 0));
	F.Step(Gate, People, false, 0);
	const auto Waiting = F.Step(Gate, People, true, FZankaStoryFlow::StallSeconds);
	TestTrue(TEXT("出口で静止しても救出し、到着までは越えられない"),
		Waiting.RescueTargets.Contains(TEXT("b")) && Waiting.bWait && !Waiting.Dialogue);
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaStoryTrailReset, "Zanka.Story.TrailReset",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaStoryTrailReset::RunTest(const FString& Parameters)
{
	const auto D = ZankaFlowTests::Script();
	FZankaStoryFlow F;
	F.Begin(D, 2);
	const FVector2D P(0, 0);
	const auto People = ZankaFlowTests::Pair(P, P);
	F.Step(P, People, false, 0);
	const auto Fall = F.Step(FVector2D(0, 700), People, false, 1.f, false);
	TestTrue(TEXT("落下中は記録も救出もしない"), Fall.FollowTargets.IsEmpty() && Fall.RescueTargets.IsEmpty());
	const FVector2D Land(700, 0);
	const auto Ground = F.Step(Land, People, false, 0);
	const auto* Target = Ground.FollowTargets.Find(TEXT("a"));
	TestTrue(TEXT("落下中の曲がり角を追わない"), Target && Target->X > 0. && Target->Y == 0.);
	const FVector2D Far = Land + FVector2D(FZankaStoryFlow::TrailJumpCm + 1., 0);
	const auto Jump = F.Step(Far, People, false, 0);
	TestTrue(TEXT("飛び先を起点にし、離れた二人はそこへ歩き出す"), Jump.FollowTargets.FindChecked(TEXT("a")).Equals(Far, .1));
	F.Begin(D, 2);
	F.Step(P, People, false, 0);
	F.ResetTrail();
	const auto Safe = F.Step(Land, People, false, 0);
	TestTrue(TEXT("安全復帰時も道を作り直す"), Safe.FollowTargets.FindChecked(TEXT("a")).Equals(Land, .1));
	F.ResetTrail();
	const auto Close = F.Step(FVector2D(FZankaStoryFlow::FollowGapCm, 0), People, false, 0);
	TestTrue(TEXT("間合いの内なら立ち止まる"), Close.FollowTargets.FindChecked(TEXT("a")).Equals(P, .1));
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaStoryEncounters, "Zanka.Story.Encounters",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaStoryEncounters::RunTest(const FString&)
{
	const auto D = ZankaFlowTests::WithEncounters();
	const auto& Down = D.Encounters[0];
	const auto Temple = D.Stops[1].Center;
	FZankaStoryFlow F;
	F.Begin(D);
	TestTrue(TEXT("年寄りに会う前は始まらない"), F.Step(FVector2D(Down.Center), {}, false, 0).EncounterId.IsEmpty());
	F.Begin(D, 1);
	F.ConfirmEncounter(Down.Id);
	const auto Waiting = F.Step(FVector2D(599., 0.), {}, true, 1.f);
	TestTrue(TEXT("半径外では待機"), Waiting.EncounterId.IsEmpty() && Waiting.Objective == D.Stops[1].Label
		&& F.ClearedEncounters().IsEmpty());
	const auto Start = F.Step(FVector2D(600., 0.), {}, false, 0.f);
	TestTrue(TEXT("境界で始まり初回の手引きと保存を出す"), Start.EncounterId == Down.Id && Start.bEncounterStarted
		&& Start.SaveBeat == D.Beat(1) && Start.Objective == Down.Objective && Start.Prompt == Down.Hint);
	F.ConfirmEncounter(D.Encounters[1].Id);
	const auto Blocked = F.Step(Temple, {}, true, 10.f);
	TestTrue(TEXT("別の戦いでは解放せず会話を止める"), !Blocked.Dialogue && Blocked.EncounterId == Down.Id
		&& !Blocked.bEncounterStarted && Blocked.SaveBeat.IsEmpty());
	F.RetryEncounter();
	const auto Retry = F.Step(FVector2D(Down.Retry.GetLocation()), {}, false, 1.f);
	TestTrue(TEXT("再挑戦では手引きを繰り返さない"), Retry.EncounterId == Down.Id && Retry.Prompt.IsEmpty());
	F.ConfirmEncounter(Down.Id);
	F.ConfirmEncounter(Down.Id);
	const auto Cleared = F.ClearedEncounters();
	TestTrue(TEXT("済みは一度だけ"), Cleared.Num() == 1 && Cleared.Contains(Down.Id));
	TestTrue(TEXT("勝ったら会話を始められる"), F.Step(Temple, {}, true, 0).Dialogue != nullptr);
	F.Begin(D, 1, F.PlayedBanter(), F.ClearedEncounters());
	TestTrue(TEXT("再開時も済み"), F.Step(Temple, {}, true, 0).Dialogue != nullptr);
	F.Begin(D, 1, {}, {}, Down.Id);
	const auto Resume = F.Step(FVector2D(Down.Retry.GetLocation()), {}, false, 0);
	TestTrue(TEXT("戦いの途中から再開"), Resume.bEncounterStarted && Resume.EncounterId == Down.Id && Resume.Prompt.IsEmpty());
	F.Begin(D, 1);
	TestTrue(TEXT("回り込む前"), F.Step(FVector2D(1900., 3000.), {}, false, 0).EncounterId.IsEmpty());
	TestTrue(TEXT("半径外でも中心を通過"), F.Step(FVector2D(2100., 3000.), {}, false, 0).EncounterId == Down.Id);
	const auto Old = ZankaFlowTests::Script();
	F.Begin(Old, 1);
	TestTrue(TEXT("戦いなしなら従来どおり"), F.Step(Temple, {}, true, 0).Dialogue != nullptr);
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaStoryFightWait, "Zanka.Story.EncounterWait",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaStoryFightWait::RunTest(const FString&)
{
	const auto D = ZankaFlowTests::WithEncounters();
	const auto& Back = D.Encounters[1];
	const auto Temple = D.Stops[1].Center;
	const auto Gate = D.Stops.Last().Center;
	const auto Pair = ZankaFlowTests::Pair(Temple, Temple);
	const auto AtGate = ZankaFlowTests::Pair(Gate, Gate);
	FZankaStoryFlow F;
	F.Begin(D, 2, {}, {D.Encounters[0].Id});
	const auto Before = F.Step(Temple, Pair, false, 1.f);
	TestTrue(TEXT("戦いの前は歩く"), Before.FollowTargets.Num() == 2 && !Before.Caption);
	const auto First = F.Step(FVector2D(Back.Center), Pair, false, 20.f);
	const auto Still = F.Step(Gate, AtGate, true, 20.f);
	TestTrue(TEXT("二人はその場に残り、追従も救出もしない"), First.EncounterId == Back.Id && First.Prompt.IsEmpty()
		&& First.Visible == Before.Visible && First.FollowTargets.IsEmpty() && Still.FollowTargets.IsEmpty()
		&& First.RescueTargets.IsEmpty() && Still.RescueTargets.IsEmpty());
	TestTrue(TEXT("出口も掛け合いも止まる"), !Still.Dialogue && !Still.bCompleted
		&& !First.Caption && !Still.Caption && F.PlayedBanter().IsEmpty());
	F.ConfirmEncounter(Back.Id);
	const auto After = F.Step(Temple, Pair, false, .5f);
	TestTrue(TEXT("追従は再開し、遅延は残る"), After.FollowTargets.Num() == 2 && !After.Caption);
	TestTrue(TEXT("残りの時間後に話す"), F.Step(Temple, Pair, false, .5f).Caption == &D.Banter[0].Lines[0]);
	TestTrue(TEXT("撃破後は出口が開く"), F.Step(Gate, AtGate, true, 0).Dialogue != nullptr);

	F.Begin(D, 2);
	F.Step(Temple, Pair, false, 2.f);
	F.Step(Temple, Pair, false, .25f);
	const auto During = F.Step(FVector2D(Back.Center), Pair, false, 30.f);
	TestTrue(TEXT("旧保存でも現在の区間だけが対象"), During.EncounterId == Back.Id && !During.Caption);
	F.ConfirmEncounter(Back.Id);
	const auto Resume = F.Step(Temple, Pair, false, 0.f);
	TestTrue(TEXT("中断した字幕を残り時間だけ表示"), Resume.Caption == &D.Banter[0].Lines[0]
		&& Resume.CaptionSeconds == .75f && !Resume.bSaveBanter);
	TestTrue(TEXT("続きの行へ"), F.Step(Temple, Pair, false, .75f).Caption == &D.Banter[0].Lines[1]);
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaStoryWalkResume, "Zanka.Story.WalkResume",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaStoryWalkResume::RunTest(const FString&)
{
	const TArray<FVector2D> Route{FVector2D(0., 0.), FVector2D(500., 0.), FVector2D(1000., 0.),
		FVector2D(1000., 500.), FVector2D(1000., 1000.)};
	TestEqual(TEXT("道から外れても投影先の次の点"), AZankaWalkBot::ForwardIndex(Route, 1, FVector2D(850., 600.)), 4);
	TestEqual(TEXT("通過済みの点に近くても逆走しない"), AZankaWalkBot::ForwardIndex(Route, 3, FVector2D(0., 0.)), 3);
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaSaveDecode, "Zanka.Save.Decode",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaSaveDecode::RunTest(const FString& Parameters)
{
	const auto D = ZankaFlowTests::Script();
	FZankaSave Out;
	auto Decode = [&D, &Out](int32 Version, const TCHAR* Hero, const TCHAR* Played, int32 Done = 2)
	{
		const FString Json = FString::Printf(
			TEXT("{\"version\":%d,\"updated_utc\":\"2026-12-21T00:00:00Z\",\"beat\":\"%s\",\"hero\":[%s],\"banter_played\":[%s]}"),
			Version, *D.Beat(Done), Hero, Played);
		return FZankaSave::Decode(Json, D, Out);
	};
	const TCHAR* Valid = TEXT("4000,0,120,-90");
	TestTrue(TEXT("正常な節目"), Decode(1, Valid, TEXT("0,1")) && Out.Beat == D.Beat(2)
		&& Out.Hero.Equals(FVector(4000, 0, 120), .1) && Out.Yaw == -90.
		&& Out.Played.Num() == 2 && Out.Played[0] == 0 && Out.Played[1] == 1);
	TestFalse(TEXT("版違い"), Decode(2, Valid, TEXT("")));
	TestFalse(TEXT("非数"), Decode(1, TEXT("4000,0,NaN,0"), TEXT("")));
	TestFalse(TEXT("高さが範囲外"), Decode(1, TEXT("4000,0,50001,0"), TEXT("")));
	TestFalse(TEXT("角度が範囲外"), Decode(1, TEXT("4000,0,0,-361"), TEXT("")));
	TestFalse(TEXT("節目から遠すぎる"), Decode(1, TEXT("5000,0,0,0"), TEXT("")));
	for (const TCHAR* Invalid : {TEXT("-1"), TEXT("2"), TEXT("0.5"), TEXT("0,0")})
		TestFalse(TEXT("掛け合いの添字が不正"), Decode(1, Valid, Invalid));
	TestFalse(TEXT("未解放の掛け合い"), Decode(1, TEXT("0,0,0,0"), TEXT("0"), 1));
	TestTrue(TEXT("失敗時も直前の正常な記録を保つ"), Out.Beat == D.Beat(2) && Out.Played.Num() == 2);
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaSaveEncounters, "Zanka.Save.Encounters",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaSaveEncounters::RunTest(const FString&)
{
	const auto D = ZankaFlowTests::WithEncounters();
	const auto& Back = D.Encounters[1];
	FZankaSave In, Out;
	In.Beat = D.Beat(2);
	In.Encounter = Back.Id;
	In.Hero = Back.Retry.GetLocation();
	In.Yaw = Back.Retry.Rotator().Yaw;
	In.Played.Add(0);
	In.Cleared.Add(D.Encounters[0].Id);
	FString Json;
	auto RoundTrip = [&]() { return In.Encode(Json) && FZankaSave::Decode(Json, D, Out); };
	TestTrue(TEXT("開始時の保存と再開"), RoundTrip() && Out.Encounter == Back.Id && Out.Hero.Equals(In.Hero, .1)
		&& Out.Cleared == In.Cleared && Out.Played == In.Played);
	In.Cleared.Add(Back.Id);
	TestTrue(TEXT("勝った直後の保存"), RoundTrip() && Out.Cleared == In.Cleared);
	FZankaStoryFlow F;
	F.Begin(D, D.DoneAt(Out.Beat), Out.Played, Out.Cleared, Out.Encounter);
	TestTrue(TEXT("再開位置は半径内でも始まらない"), F.Step(FVector2D(Out.Hero), {}, false, 0).EncounterId.IsEmpty());
	In.Hero.X += 100.;
	TestFalse(TEXT("再開位置の改変は弾く"), RoundTrip());
	In.Hero = Back.Retry.GetLocation();
	In.Encounter = D.Encounters[0].Id;
	TestFalse(TEXT("区間違いの再開は弾く"), RoundTrip());

	auto Decode = [&D, &Out](const TCHAR* Extra)
	{
		const FString Old = FString::Printf(
			TEXT("{\"version\":1,\"updated_utc\":\"2026-12-21T00:00:00Z\",\"beat\":\"%s\",\"hero\":[0,0,0,0],\"banter_played\":[]%s}"),
			*D.Beat(1), Extra);
		return FZankaSave::Decode(Old, D, Out);
	};
	TestTrue(TEXT("古い保存は空"), Decode(TEXT("")) && Out.Cleared.IsEmpty() && Out.Encounter.IsEmpty());
	TestTrue(TEXT("配列でない値を無視"), Decode(TEXT(",\"encounters_cleared\":4")) && Out.Cleared.IsEmpty());
	TestTrue(TEXT("未知・重複・型違い・未解放を無視"),
		Decode(TEXT(",\"encounters_cleared\":[null,\"descent\",1,\"unknown\",\"return\",\"descent\"]"))
		&& Out.Cleared.Num() == 1 && Out.Cleared.Contains(TEXT("descent")));
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaStoryDataEncounters, "Zanka.Story.DataEncounters",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaStoryDataEncounters::RunTest(const FString&)
{
	const FString Base = TEXT(R"json({
		"schema":"zanka-story/1","cast":{"a":"A","b":"B"},"models":{"a":"A","b":"B"},
		"sites":[{"npcs":[{"id":"a","east":0,"north":0,"up":0},{"id":"b","east":1,"north":1,"up":1}]}],
		"story":{"title":"T","arrival":[{"who":"a","text":"A"}],"banter":[],
			"points":[{"id":"join","label":"J","en":[0,0],"r":5,"npcs":[{"id":"a"},{"id":"b"}],
				"joins":["a","b"],"lines":[{"who":"a","text":"A"}]}],
			"exit":{"id":"exit","after":["join"],"label":"E","en":[0,50],"r":5,"lines":[{"who":"b","text":"B"}]}}
		)json");
	const TCHAR* Extra = TEXT(R"json(,"encounters":[{"id":"gate","after":"join","objective":"O","hint":true,"hint_text":"H",
		"center":{"east":1,"north":20,"up":3},"radius_m":14,"retry":{"east":1,"north":8,"up":2,"bearing":0},
		"foes":[{"east":2,"north":29,"up":4,"bearing":180}]}])json");
	FZankaStoryData Data;
	auto Decode = [&Data, &Base](const TCHAR* Suffix)
	{
		return FZankaStoryData::Decode(Base + Suffix + TEXT("}"), Data);
	};
	if (!TestTrue(TEXT("戦いを読み込む"), Decode(Extra) && Data.Encounters.Num() == 1)) return false;
	const auto& Fight = Data.Encounters[0];
	TestTrue(TEXT("北・東・上の順でセンチへ"), Fight.Center.Equals(FVector(2000., 100., 300.), .1)
		&& Fight.Radius == 1400. && Fight.Retry.GetLocation().Equals(FVector(800., 100., 200.), .1)
		&& Fight.Foes.Num() == 1 && Fight.Foes[0].GetLocation().Equals(FVector(2900., 200., 400.), .1)
		&& Fight.Foes[0].Rotator().Vector().X < -.99 && Fight.Hint == TEXT("H"));
	TestFalse(TEXT("壊れた定義を読み飛ばさない"), Decode(TEXT(",\"encounters\":[{}]")));
	TestTrue(TEXT("項目のない台本に戻せる"), Decode(TEXT("")) && Data.Encounters.IsEmpty());
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaSaveTalkStart, "Zanka.Save.TalkStart",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaSaveTalkStart::RunTest(const FString& Parameters)
{
	const auto D = ZankaFlowTests::Script();
	FZankaSave Out;
	auto Decode = [&D, &Out](const TCHAR* Hero, const TCHAR* Extra)
	{
		const FString Json = FString::Printf(
			TEXT("{\"version\":1,\"updated_utc\":\"2026-12-21T00:00:00Z\",\"beat\":\"%s\",\"hero\":[%s]%s,\"banter_played\":[]}"),
			*D.Beat(2), Hero, Extra);
		return FZankaSave::Decode(Json, D, Out);
	};
	TestTrue(TEXT("会話中に滑っても開始位置が範囲内なら読める"),
		Decode(TEXT("5000,0,120,-90"), TEXT(",\"talk_start\":[4000,0]"))
		&& Out.bHasTalkStart && Out.TalkStart.Equals(FVector2D(4000, 0), .1)
		&& Out.Hero.Equals(FVector(5000, 0, 120), .1));
	TestTrue(TEXT("古い保存（欄が無い）は今の検証で読める"),
		Decode(TEXT("4000,0,0,0"), TEXT("")) && !Out.bHasTalkStart);
	TestFalse(TEXT("欄が無いまま範囲外なら拒否する"),
		Decode(TEXT("5000,0,0,0"), TEXT("")));
	TestFalse(TEXT("開始位置が節目から遠すぎる"),
		Decode(TEXT("4000,0,0,0"), TEXT(",\"talk_start\":[4601,0]")));
	TestFalse(TEXT("開始位置が座標の上限外"),
		Decode(TEXT("4000,0,0,0"), TEXT(",\"talk_start\":[50001,0]")));
	TestFalse(TEXT("開始位置が非数"),
		Decode(TEXT("4000,0,0,0"), TEXT(",\"talk_start\":[4000,NaN]")));
	TestFalse(TEXT("開始位置の要素数違い"),
		Decode(TEXT("4000,0,0,0"), TEXT(",\"talk_start\":[4000]")));
	TestFalse(TEXT("開始位置の型違い"),
		Decode(TEXT("4000,0,0,0"), TEXT(",\"talk_start\":\"bad\"")));

	FZankaStoryFlow F;
	F.Begin(D, 1);
	const FVector2D StartPos = D.Stops[1].Center + FVector2D(0, 400);
	const FVector2D SlidPos = D.Stops[1].Center + FVector2D(0, 900);
	TestTrue(TEXT("範囲内で会話開始"), F.Step(StartPos, {}, true, 0).Dialogue != nullptr);
	const auto Done = F.Step(SlidPos, {}, true, 0);
	TestTrue(TEXT("会話中に滑っても開始位置を保存用フレームへ渡す"),
		Done.SaveBeat == D.Beat(2) && Done.bHasTalkStart && Done.TalkStart.Equals(StartPos, .1));
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaSaveStopPosition, "Zanka.Save.StopPosition",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaSaveStopPosition::RunTest(const FString& Parameters)
{
	const FVector2D ElderCenter(14400., -9600.);
	const double Radius = 500.;
	TestFalse(TEXT("talk_start が老人の位置・hero が出発点なら拒否する"),
		FZankaSave::IsStopPositionValid(FVector2D(0., 0.), true, ElderCenter, ElderCenter, Radius));
	TestTrue(TEXT("talk_start が近く・hero が 3000 cm 滑った場合は受理する"),
		FZankaSave::IsStopPositionValid(ElderCenter + FVector2D(3100., 0.), true,
			ElderCenter + FVector2D(100., 0.), ElderCenter, Radius));
	TestTrue(TEXT("滑りの許容上限ちょうどは受理する"),
		FZankaSave::IsStopPositionValid(ElderCenter + FVector2D(FZankaSave::MaxSlideAfterTalkCm, 0.),
			true, ElderCenter, ElderCenter, Radius));
	TestFalse(TEXT("滑りの許容上限を超えたら拒否する"),
		FZankaSave::IsStopPositionValid(ElderCenter + FVector2D(FZankaSave::MaxSlideAfterTalkCm + 1., 0.),
			true, ElderCenter, ElderCenter, Radius));
	TestFalse(TEXT("talk_start が節目から遠すぎるなら拒否する"),
		FZankaSave::IsStopPositionValid(ElderCenter, true, ElderCenter + FVector2D(Radius + 101., 0.),
			ElderCenter, Radius));
	TestTrue(TEXT("古い保存（欄なし）は主人公の位置が近ければ受理する"),
		FZankaSave::IsStopPositionValid(ElderCenter + FVector2D(Radius + 100., 0.), false,
			FVector2D::ZeroVector, ElderCenter, Radius));
	TestFalse(TEXT("古い保存（欄なし）で主人公の位置が遠いなら拒否する"),
		FZankaSave::IsStopPositionValid(ElderCenter + FVector2D(Radius + 101., 0.), false,
			FVector2D::ZeroVector, ElderCenter, Radius));
	const double Nan = std::numeric_limits<double>::quiet_NaN();
	TestFalse(TEXT("非数は拒否する"),
		FZankaSave::IsStopPositionValid(FVector2D(Nan, 0.), true, ElderCenter, ElderCenter, Radius));
	TestFalse(TEXT("負の半径は拒否する"),
		FZankaSave::IsStopPositionValid(ElderCenter, true, ElderCenter, ElderCenter, -1.));

	const auto D = ZankaFlowTests::Script();
	FZankaSave Out;
	auto Decode = [&D, &Out](const TCHAR* HeroText, const TCHAR* StartText)
	{
		const FString Json = FString::Printf(
			TEXT("{\"version\":1,\"updated_utc\":\"2026-12-21T00:00:00Z\",\"beat\":\"%s\",\"hero\":[%s],\"talk_start\":[%s],\"banter_played\":[]}"),
			*D.Beat(2), HeroText, StartText);
		return FZankaSave::Decode(Json, D, Out);
	};
	TestTrue(TEXT("保存読み込みでも 3000 cm の滑りは受理する"),
		Decode(TEXT("7000,0,120,0"), TEXT("4000,0")));
	TestFalse(TEXT("保存読み込みでも 5000 cm を超える乖離は拒否する"),
		Decode(TEXT("-1001,0,120,0"), TEXT("4000,0")));
	return true;
}
#endif
