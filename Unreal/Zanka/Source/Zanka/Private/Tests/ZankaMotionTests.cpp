#include "ZankaFootMetrics.h"
#include "ZankaMotionMath.h"

#if WITH_DEV_AUTOMATION_TESTS
#include "Misc/AutomationTest.h"

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaRollRulesTest, "Zanka.Motion.Roll",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaRollRulesTest::RunTest(const FString&)
{
	using EDecision = EZankaRollDecision;
	FZankaRollState Roll;
	TestTrue(TEXT("地上で受け付ける"), Roll.Check(false, true, true) == EDecision::Ready);
	TestTrue(TEXT("会話・休止中は拒否する"), Roll.Check(true, true, true) == EDecision::Locked);
	TestTrue(TEXT("空中は拒否する"), Roll.Check(false, false, true) == EDecision::Airborne);
	TestTrue(TEXT("立てないときは拒否する"), Roll.Check(false, true, false) == EDecision::NoHeadroom);
	Roll.Start(1.f);
	TestTrue(TEXT("連続して開始しない"), Roll.Check(false, true, true) == EDecision::Rolling);
	TestFalse(TEXT("動きの途中"), Roll.Advance(.75f));
	TestTrue(TEXT("最後のコマで終了する"), Roll.Advance(.25f));
	TestFalse(TEXT("転がり中の入力制限が解ける"), Roll.IsRolling());
	TestFalse(TEXT("終了を重複して返さない"), Roll.Advance(.39f));
	TestTrue(TEXT("終了直後の連打を拒否する"), Roll.Check(false, true, true) == EDecision::Cooldown);
	Roll.Advance(.02f);
	TestTrue(TEXT("待ち時間後に再開できる"), Roll.Check(false, true, true) == EDecision::Ready);
	Roll.Start(.5f);
	TestTrue(TEXT("終了をまたぐ長いコマ"), Roll.Advance(1.f));
	TestTrue(TEXT("コマの残りで待ち時間も進む"), Roll.Check(false, true, true) == EDecision::Ready);
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaCrouchBlendTest, "Zanka.Motion.CrouchBlend",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaCrouchBlendTest::RunTest(const FString&)
{
	float Weight = 0.f;
	for (int32 I = 0; I < 15; ++I) Weight = FZankaMotionMath::StepCrouch(Weight, true, 1.f / 60);
	TestEqual(TEXT("15コマで屈む"), Weight, 1.f, .0001f);
	Weight = FZankaMotionMath::StepCrouch(Weight, false, .125f);
	TestEqual(TEXT("立ち上がりの中間"), Weight, .5f, .0001f);
	TestEqual(TEXT("途中で反転できる"), FZankaMotionMath::StepCrouch(Weight, true, .05f), .7f, .0001f);
	TestEqual(TEXT("休止中は進めない"), FZankaMotionMath::StepCrouch(Weight, true, 0.f), Weight);
	TestEqual(TEXT("立ち姿を越えない"), FZankaMotionMath::StepCrouch(Weight, false, 1.f), 0.f);
	TestEqual(TEXT("停止中は屈みの姿勢を保持する"), FZankaMotionMath::CrouchRate(0, 90, .5f), 0.f);
	TestEqual(TEXT("半速で歩けば倍率も半分"), FZankaMotionMath::CrouchRate(45, 90, .5f), .25f);
	TestEqual(TEXT("自動なら速度変更に合わせる"), FZankaMotionMath::CrouchRate(120, 120, 0), 120.f / 78.4f, .0001f);
	TestEqual(TEXT("設定速度がゼロでも有限"), FZankaMotionMath::CrouchRate(90, 0, .5f), 0.f);
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaFootContactTest, "Zanka.Motion.FootContact",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaFootContactTest::RunTest(const FString&)
{
	TArray<FZankaFootSample> Frames;
	Frames.SetNum(9);
	for (int32 I = 0; I < Frames.Num(); ++I)
	{
		Frames[I].Center.X = 1.5 * I;
		Frames[I].SpeedCmS = 90.;
		Frames[I].CrouchRate = .5;
	}
	const auto Planted = FZankaFootMetrics::Contacts(Frames, 90.);
	TestEqual(TEXT("体が前進しても接地した足は滑らない"), Planted.MaxSlideCm, 0.);
	TestEqual(TEXT("等倍での後退速度を復元する"), Planted.NaturalCmS, 180.);
	TestEqual(TEXT("推奨倍率に現在の倍率を二重に掛けない"), Planted.RecommendedRate, .5);
	// 1 コマの動きは 2 cm（秒速 120 cm）以内。それより速い足は振り出し中で、接地に数えない。
	Frames[1].Feet[0].SetTranslation(FVector(1.5, 0, 2));
	Frames[2].Feet[0].SetTranslation(FVector(3, 0, 0));
	Frames[3].Feet[0].SetTranslation(FVector(1.5, 0, 2.01));
	for (int32 I = 4; I < Frames.Num(); ++I) Frames[I].Feet[0].SetTranslation(FVector(50, 0, 0));
	const auto Boundary = FZankaFootMetrics::Contacts(Frames);
	TestEqual(TEXT("2 cm を越えて浮いた後は別の接地"), Boundary.Count[0], 2);
	TestEqual(TEXT("途中で戻っても最大変位を残す"), Boundary.MaxSlideCm, 3.);
	TestTrue(TEXT("水平移動 3 cm は合格"), Boundary.Passed());
	Frames[7].Feet[0].SetTranslation(FVector(50, 1.5, 0));
	Frames[8].Feet[0].SetTranslation(FVector(50, 3.01, 0));
	TestFalse(TEXT("横滑りも検出する"), FZankaFootMetrics::Contacts(Frames).Passed());
	TArray<FZankaFootSample> Swing;
	Swing.SetNum(6);
	for (int32 I = 0; I < Swing.Num(); ++I)
	{
		Swing[I].Center.X = 1.5 * I;
		Swing[I].SpeedCmS = 90.;
		Swing[I].Feet[0].SetTranslation(FVector(5 * I, 0, 0));
	}
	TestEqual(TEXT("低くても速く振り出す足は接地に数えない"), FZankaFootMetrics::Contacts(Swing).Count[0], 0);
	Frames.SetNum(1);
	TestFalse(TEXT("1コマだけで合格にしない"), FZankaFootMetrics::Contacts(Frames).Passed());
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaFootTransitionTest, "Zanka.Motion.FootTransition",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaFootTransitionTest::RunTest(const FString&)
{
	// 体が 0→150cm/s と加速する間に、接地した足が 10cm 体と一緒に運ばれた場合。
	TArray<FZankaFootSample> Frames;
	Frames.SetNum(12);
	for (int32 I = 0; I < Frames.Num(); ++I)
	{
		Frames[I].Center.X = 2. * I;
		Frames[I].SpeedCmS = 10. + 12. * I;
		Frames[I].Feet[0].SetTranslation(FVector(FMath::Min(10., 1.5 * I), 0, 0));
		Frames[I].Feet[1].SetTranslation(FVector(0, 0, 50));
	}
	const auto Start = FZankaFootMetrics::Contacts(Frames);
	TestTrue(TEXT("加速の間の接地は加減速として数える"), Start.MaxTransitionSlideCm > 3. && Start.MaxSteadySlideCm == 0.);
	TestEqual(TEXT("全体の最大は両方を含む"), Start.MaxSlideCm, FMath::Max(Start.MaxSteadySlideCm, Start.MaxTransitionSlideCm));
	TestTrue(TEXT("10cm の滑りは加減速としては許す"), Start.Count[0] > 0 && Start.MaxTransitionSlideCm <= FZankaFootMetrics::TransitionSlideLimitCm);
	// 同じ滑りでも、速さが一定の間なら不合格。
	for (FZankaFootSample& Frame : Frames) Frame.SpeedCmS = 150.;
	const auto Steady = FZankaFootMetrics::Contacts(Frames);
	TestTrue(TEXT("等速の滑りは 3cm まで"), Steady.MaxSteadySlideCm > 3. && Steady.MaxTransitionSlideCm == 0.);
	TestFalse(TEXT("等速で滑れば歩きは不合格"), Steady.GaitPassed());
	// 加減速でも 20cm を越えれば不合格。1 コマ 1.9cm（秒速 114cm）は、接地とみなす足の速さ（秒速 120cm）の内側。
	for (int32 I = 0; I < Frames.Num(); ++I)
	{
		Frames[I].SpeedCmS = 10. + 12. * I;
		Frames[I].Feet[0].SetTranslation(FVector(1.9 * I, 0, 0));
		Frames[I].Feet[1].SetTranslation(FVector(1.9 * I, 0, 0));
	}
	const auto Far = FZankaFootMetrics::Contacts(Frames);
	TestTrue(TEXT("20cm を越える加減速の滑りを数える"), Far.MaxTransitionSlideCm > FZankaFootMetrics::TransitionSlideLimitCm);
	TestFalse(TEXT("加減速でも 20cm を越えれば不合格"), Far.GaitPassed());
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaFootAngleTest, "Zanka.Motion.FootAngles",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaFootAngleTest::RunTest(const FString&)
{
	FZankaFootSample Previous;
	Previous.Feet[0].SetRotation(FRotator(0, 179, 0).Quaternion());
	TArray<FZankaFootSample> Frames;
	Frames.SetNum(2);
	Frames[0].Feet[0].SetRotation(FRotator(0, -179, 0).Quaternion());
	Frames[0].Feet[1].SetRotation(FRotator(0, 45, 0).Quaternion());
	Frames[1] = Frames[0];
	TestEqual(TEXT("折り返しと45度ちょうどは跳ねない"), FZankaFootMetrics::Angles(Frames, &Previous).Jumps, 0);
	Previous.Feet[1].SetRotation(FRotator(0, -1, 0).Quaternion());
	const auto Angles = FZankaFootMetrics::Angles(Frames, &Previous);
	TestEqual(TEXT("段階の境界でも右足の跳ねを検出する"), Angles.Jumps, 1);
	TestTrue(TEXT("最大角度は46度"), FMath::IsNearlyEqual(Angles.MaxDegrees, 46., .0001));
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaFootStopTest, "Zanka.Motion.FootStop",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaFootStopTest::RunTest(const FString&)
{
	TArray<FZankaFootSample> Frames;
	Frames.SetNum(48);
	Frames[0].SpeedCmS = 20.;
	Frames[0].Feet[1].SetTranslation(FVector(-5, 0, 0));
	Frames[46].Feet[1].SetTranslation(FVector(0, 0, 2));
	Frames[47].Feet[1].SetTranslation(FVector(0, 0, 10));
	const auto Stop = FZankaFootMetrics::Stop(Frames);
	TestEqual(TEXT("制動後の45区間だけ上下動も含めて測る"), Stop.MaxDriftCm, 2.);
	TestTrue(TEXT("停止後 2 cm は合格"), Stop.Passed());
	Frames[3].Feet[0].SetTranslation(FVector(0, FZankaFootMetrics::DriftLimitCm, 0));
	TestTrue(TEXT("上限ちょうどは合格"), FZankaFootMetrics::Stop(Frames).Passed());
	Frames[3].Feet[0].SetTranslation(FVector(0, FZankaFootMetrics::DriftLimitCm + .01, 0));
	TestFalse(TEXT("途中で上限を越えると不合格"), FZankaFootMetrics::Stop(Frames).Passed());
	Frames.SetNum(46);
	TestFalse(TEXT("停止後の標本が足りない"), FZankaFootMetrics::Stop(Frames).bComplete);
	return true;
}
#endif
