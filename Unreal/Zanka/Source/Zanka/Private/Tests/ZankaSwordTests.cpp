#include "ZankaSwordMath.h"
#include "CoreMinimal.h"

#if WITH_DEV_AUTOMATION_TESTS
#include "Misc/AutomationTest.h"

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaSwordTravelTest, "Zanka.Motion.Sword.Travel",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaSwordTravelTest::RunTest(const FString&)
{
	for (int I = 0; I < 2; ++I)
	{
		const auto& Cut = ZankaSword::Clip(I);
		TestEqual(TEXT("秒数"), Cut.Seconds, I ? 1.2 : 1.3);
		TestEqual(TEXT("標本数"), Cut.Count, I ? 37 : 40);
		TestTrue(TEXT("当たり位相"), Cut.ContactPhase > 0. && Cut.ContactPhase < 1.);
		TestEqual(TEXT("開始"), Cut.Curve[0].Phase, 0.);
		TestEqual(TEXT("終了"), Cut.Curve[Cut.Count - 1].Phase, 1.);
		for (int J = 1; J < Cut.Count; ++J)
		{
			const auto& A = Cut.Curve[J - 1];
			const auto& B = Cut.Curve[J];
			TestTrue(TEXT("位相と距離の単調性"), B.Phase > A.Phase && B.Meters >= A.Meters);
			const double Dt = (B.Phase - A.Phase) * Cut.Seconds;
			TestEqual(TEXT("区間の傾き cm/s"), Cut.SpeedCmS(A.Phase * Cut.Seconds, Dt),
				100. * (B.Meters - A.Meters) / Dt, .00001);
		}
		TestEqual(TEXT("停止中は進まない"), Cut.SpeedCmS(.45, 0.), 0.);
		for (int Hz : {15, 24, 30, 60, 90, 120, 144})
		{
			ZankaSword::FState State;
			State.Start(I);
			double Cm = 0.;
			int Hits = 0;
			const double Dt = 1. / Hz;
			for (int Frame = 0; State.Cutting() && Frame < 2 * Hz; ++Frame)
			{
				Cm += Cut.SpeedCmS(State.Time, Dt) * Dt;
				if (State.Advance(Dt, 2.5)) ++Hits;
			}
			TestEqual(TEXT("総移動量"), Cm, 29.93, .5);
			TestEqual(TEXT("当たりの回数"), Hits, 1);
			TestTrue(TEXT("構えに戻る"), State.Guarding());
		}
	}
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaSwordComboTest, "Zanka.Motion.Sword.Combo",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaSwordComboTest::RunTest(const FString&)
{
	using namespace ZankaSword;
	FState S;
	TestTrue(TEXT("初手はA"), S.Press() == EPress::Start && S.Next() == 0);
	S.Start(S.Next());
	TestFalse(TEXT("当たる前"), S.Advance(.69, 2.5));
	TestTrue(TEXT("連打も転がりも無視"), S.Press() == EPress::Ignore && !S.CanRoll());
	TestTrue(TEXT("当たり"), S.Advance(.01, 2.5) && S.CanRoll());
	TestTrue(TEXT("予約は一度"), S.Press() == EPress::Buffer && S.Press() == EPress::Ignore);
	TestFalse(TEXT("当たりを繰り返さない"), S.Advance(.24, 2.5));
	TestFalse(TEXT("まだつながない"), S.Recovering());
	S.Advance(.01, 2.5);
	TestTrue(TEXT("戻り始めにB"), S.Recovering() && S.bBuffered && S.Next() == 1);
	S.Start(S.Next());
	TestTrue(TEXT("つなぎでは構えを維持"), S.UseGuardPose());
	TestTrue(TEXT("Bの当たり"), !S.bBuffered && S.Advance(.81, 2.5));
	TestTrue(TEXT("戻り中はすぐA"), S.Press() == EPress::Start && S.Next() == 0);
	S.Start(S.Next());
	S.Advance(1.3, 2.5);
	S.Advance(.4, 2.5);
	TestTrue(TEXT("0.4秒までB"), S.Guarding() && S.Next() == 1);
	S.Advance(.001, 2.5);
	TestEqual(TEXT("期限後はA"), S.Next(), 0);
	S.Advance(2.1, 2.5);
	TestFalse(TEXT("構えが終わる"), S.Guarding());
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaSwordGateTest, "Zanka.Motion.Sword.Gate",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaSwordGateTest::RunTest(const FString&)
{
	ZankaSword::FState S;
	for (int Mask = 0; Mask < 16; ++Mask)
	{
		const bool bLocked = (Mask & 1) != 0, bGround = (Mask & 2) != 0;
		TestEqual(TEXT("停止・接地・転がり・天井"), ZankaSword::CanAttack(bLocked, bGround,
			(Mask & 4) != 0, (Mask & 8) != 0), Mask == 10);
		TestEqual(TEXT("停止か離地で中断"), S.MustCancel(bLocked, bGround), (Mask & 3) != 2);
	}
	S.Start(0);
	S.Advance(.8, 2.5);
	S.Press();
	S.Cancel();
	TestTrue(TEXT("中断で予約と構えを消す"), !S.bBuffered && !S.Guarding() && !S.Cutting() && S.Next() == 0);
	S.Start(0);
	S.bMovingOut = true;
	S.Advance(1.3, 2.5);
	TestFalse(TEXT("移動で構えを解く"), S.Guarding());
	return true;
}
#endif
