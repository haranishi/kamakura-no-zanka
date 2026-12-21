#include "ZankaLeanMath.h"
#include <limits>

#if WITH_DEV_AUTOMATION_TESTS
#include "Misc/AutomationTest.h"

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaLeanTarget, "Zanka.Lean.Target",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaLeanTarget::RunTest(const FString& Parameters)
{
	const FZankaLeanTuning T;
	const FZankaLean Still = FZankaLeanMath::Target(0.f, 0.f, 0.f, T);
	TestEqual(TEXT("止まっていれば傾けない(前後)"), Still.PitchDeg, 0.f);
	TestEqual(TEXT("止まっていれば傾けない(横)"), Still.RollDeg, 0.f);
	TestEqual(TEXT("向きが変わらなければ捻らない"), Still.TwistDeg, 0.f);

	const FZankaLean Walk = FZankaLeanMath::Target(150.f, 0.f, 0.f, T);
	const FZankaLean Run = FZankaLeanMath::Target(T.RunSpeedCm, 0.f, 0.f, T);
	TestTrue(TEXT("速いほど前へ傾く"), Run.PitchDeg > Walk.PitchDeg && Walk.PitchDeg > 0.f);
	TestEqual(TEXT("全速の前傾"), Run.PitchDeg, T.SpeedLeanDeg);

	const FZankaLean Speeding = FZankaLeanMath::Target(T.RunSpeedCm, 650.f, 0.f, T);
	const FZankaLean Slowing = FZankaLeanMath::Target(T.RunSpeedCm, -650.f, 0.f, T);
	TestTrue(TEXT("加速で更に前へ"), Speeding.PitchDeg > Run.PitchDeg);
	TestTrue(TEXT("減速で後ろへ戻る"), Slowing.PitchDeg < Run.PitchDeg);
	TestTrue(TEXT("加減速の傾きは上限で止まる"),
		FMath::IsNearlyEqual(FZankaLeanMath::Target(T.RunSpeedCm, 99999.f, 0.f, T).PitchDeg, Speeding.PitchDeg, .001f));
	// ほぼ静止のときは、加減速の細かな揺れで傾かない。
	TestEqual(TEXT("静止間際の揺れは傾けない"), FZankaLeanMath::Target(0.f, -650.f, 0.f, T).PitchDeg, 0.f);

	const FZankaLean Right = FZankaLeanMath::Target(T.RunSpeedCm, 0.f, 200.f, T);
	const FZankaLean Left = FZankaLeanMath::Target(T.RunSpeedCm, 0.f, -200.f, T);
	TestTrue(TEXT("右へ曲がると右へ傾く"), Right.RollDeg > 1.f);
	TestTrue(TEXT("左へ曲がると左へ傾く"), Left.RollDeg < -1.f);
	TestTrue(TEXT("左右の傾きは対称"), FMath::IsNearlyEqual(Right.RollDeg, -Left.RollDeg, .001f));
	TestTrue(TEXT("傾きは上限を超えない"), FMath::Abs(FZankaLeanMath::Target(T.RunSpeedCm, 0.f, 720.f, T).RollDeg) <= T.BankDeg + .001f);
	const FZankaLean SlowTurn = FZankaLeanMath::Target(150.f, 0.f, 200.f, T);
	TestTrue(TEXT("歩きの向き替えは走りより傾けない"), SlowTurn.RollDeg < Right.RollDeg);

	TestTrue(TEXT("右へ回ると上半身は遅れて左へ捻る"), Right.TwistDeg < 0.f && Right.LeadDeg > 0.f);
	TestTrue(TEXT("捻りの上限"), FMath::Abs(FZankaLeanMath::Target(0.f, 0.f, 720.f, T).TwistDeg) <= T.TwistMaxDeg + .001f);
	TestTrue(TEXT("頭の先行の上限"), FMath::Abs(FZankaLeanMath::Target(0.f, 0.f, -720.f, T).LeadDeg) <= T.HeadLeadMaxDeg + .001f);
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaLeanSmooth, "Zanka.Lean.SmoothDamp",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaLeanSmooth::RunTest(const FString& Parameters)
{
	const float Dt = 1.f / 60;
	float Value = 0.f, Velocity = 0.f, Peak = 0.f, PrevVelocity = 0.f, MaxJump = 0.f;
	for (int32 I = 0; I < 120; ++I)
	{
		Value = FZankaLeanMath::SmoothDamp(Value, 10.f, Velocity, .14f, Dt);
		Peak = FMath::Max(Peak, Value);
		MaxJump = FMath::Max(MaxJump, FMath::Abs(Velocity - PrevVelocity));
		PrevVelocity = Velocity;
	}
	TestTrue(TEXT("行き過ぎない"), Peak <= 10.f + .0001f);
	TestTrue(TEXT("2 秒で目標に着く"), FMath::IsNearlyEqual(Value, 10.f, .01f));
	// 目標が一度に 10 度動く入力でも、1 コマの速度の変化は ω²×差×Dt（≒34 度/秒）以内。ばねなので速度が飛ばない。
	TestTrue(TEXT("速度が飛ばない(1 コマの変化が小さい)"), MaxJump < 40.f);
	// 上から近づいても下から近づいても、行き過ぎずに目標で止まる（対称）。
	for (const float Start : {10.f, -10.f})
	{
		float Pos = Start, Vel = 0.f, Extreme = 0.f;
		for (int32 I = 0; I < 180; ++I)
		{
			Pos = FZankaLeanMath::SmoothDamp(Pos, 0.f, Vel, .14f, Dt);
			Extreme = FMath::Max(Extreme, Start > 0.f ? -Pos : Pos);
		}
		TestTrue(TEXT("反対側へ行き過ぎない"), Extreme <= .0001f);
		TestTrue(TEXT("目標で止まる"), FMath::Abs(Pos) < .01f);
	}
	// 目標にいて、動いている速度だけがあるときは、目標から離れすぎずに戻る（どちら向きでも同じ大きさ）。
	float PosA = 0.f, VelA = 30.f, PosB = 0.f, VelB = -30.f, PeakA = 0.f, PeakB = 0.f;
	for (int32 I = 0; I < 120; ++I)
	{
		PosA = FZankaLeanMath::SmoothDamp(PosA, 0.f, VelA, .14f, Dt);
		PosB = FZankaLeanMath::SmoothDamp(PosB, 0.f, VelB, .14f, Dt);
		PeakA = FMath::Max(PeakA, FMath::Abs(PosA));
		PeakB = FMath::Max(PeakB, FMath::Abs(PosB));
	}
	TestTrue(TEXT("初速の向きに左右されない"), FMath::IsNearlyEqual(PeakA, PeakB, .001f) && PeakA < 5.f);
	// 数でない値・無限大・巨大な時間を入れても、数でない値を返さない。
	float Bad = std::numeric_limits<float>::quiet_NaN();
	TestTrue(TEXT("NaN の時間でも有限"), FMath::IsFinite(FZankaLeanMath::SmoothDamp(3.f, 10.f, Bad, .14f, std::numeric_limits<float>::quiet_NaN())) && FMath::IsFinite(Bad));
	float Hug = 0.f;
	TestTrue(TEXT("巨大な時間でも有限"), FMath::IsFinite(FZankaLeanMath::SmoothDamp(3.f, 10.f, Hug, .14f, 1.0e30f)));
	float Inf = 0.f;
	TestTrue(TEXT("無限大の目標でも有限"), FMath::IsFinite(FZankaLeanMath::SmoothDamp(3.f, std::numeric_limits<float>::infinity(), Inf, .14f, Dt)));
	float V = 7.f;
	TestEqual(TEXT("時間 0 では動かない"), FZankaLeanMath::SmoothDamp(3.f, 10.f, V, .14f, 0.f), 3.f);
	TestEqual(TEXT("平滑時間 0 は即座"), FZankaLeanMath::SmoothDamp(3.f, 10.f, V, 0.f, Dt), 10.f);
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaFovKickTest, "Zanka.Lean.FovKick",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaFovKickTest::RunTest(const FString&)
{
	TestEqual(TEXT("止まっていれば広げない"), FZankaLeanMath::FovKick(0.f, 380.f, 5.f), 0.f);
	TestEqual(TEXT("歩き（走りの 35%）以下は広げない"), FZankaLeanMath::FovKick(130.f, 380.f, 5.f), 0.f);
	TestEqual(TEXT("走りの速さで最大"), FZankaLeanMath::FovKick(380.f, 380.f, 5.f), 5.f);
	TestEqual(TEXT("走りより速くても最大を越えない"), FZankaLeanMath::FovKick(900.f, 380.f, 5.f), 5.f);
	float Last = 0.f;
	bool bMonotonic = true;
	for (int32 I = 0; I <= 40; ++I)
	{
		const float Kick = FZankaLeanMath::FovKick(380.f * I / 40.f, 380.f, 5.f);
		bMonotonic = bMonotonic && Kick >= Last - 1.0e-5f;
		Last = Kick;
	}
	TestTrue(TEXT("速さに対して増えるだけ"), bMonotonic);
	TestEqual(TEXT("設定が 0 なら無効"), FZankaLeanMath::FovKick(380.f, 380.f, 0.f), 0.f);
	TestEqual(TEXT("負の設定は 0"), FZankaLeanMath::FovKick(380.f, 380.f, -3.f), 0.f);
	TestEqual(TEXT("走りの速さが 0 でも有限"), FZankaLeanMath::FovKick(380.f, 0.f, 5.f), 0.f);
	TestEqual(TEXT("数でない速さは 0"), FZankaLeanMath::FovKick(std::numeric_limits<float>::quiet_NaN(), 380.f, 5.f), 0.f);
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaBendLimitTest, "Zanka.Lean.BendLimit",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaBendLimitTest::RunTest(const FString&)
{
	TestEqual(TEXT("膝より十分浅ければ戻さない"), FZankaLeanMath::BendLimit(20.f, 32.f, .3f), 0.f);
	TestEqual(TEXT("膝の手前でも戻さない（立ち姿・走りの前傾）"), FZankaLeanMath::BendLimit(24.f, 32.f, .3f), 0.f);
	TestEqual(TEXT("膝から十分深ければ超えた分の 70% を戻す"), FZankaLeanMath::BendLimit(64.f, 32.f, .3f), (64.f - 32.f) * .7f, .0001f);
	TestEqual(TEXT("圧縮 1 なら戻さない"), FZankaLeanMath::BendLimit(80.f, 32.f, 1.f), 0.f);
	TestEqual(TEXT("圧縮 0 なら膝まで戻す"), FZankaLeanMath::BendLimit(80.f, 32.f, 0.f), 48.f, .0001f);
	TestEqual(TEXT("膝が 0 なら無効"), FZankaLeanMath::BendLimit(80.f, 0.f, .3f), 0.f);
	TestEqual(TEXT("後ろへ反る向きは戻さない"), FZankaLeanMath::BendLimit(-30.f, 32.f, .3f), 0.f);
	TestEqual(TEXT("数でない値は 0"), FZankaLeanMath::BendLimit(std::numeric_limits<float>::quiet_NaN(), 32.f, .3f), 0.f);
	float Last = 0.f;
	float MaxStep = 0.f;
	bool bMonotonic = true;
	for (int32 I = 0; I <= 180; ++I)
	{
		const float Out = FZankaLeanMath::BendLimit(float(I), 32.f, .3f);
		bMonotonic = bMonotonic && Out >= Last - 1.0e-5f;
		MaxStep = FMath::Max(MaxStep, FMath::Abs(Out - Last));
		Last = Out;
	}
	TestTrue(TEXT("深くなるほど戻す量は増えるだけ"), bMonotonic);
	TestTrue(TEXT("1 度の変化で戻す量が飛ばない（傾きの上限 0.7 度以内）"), MaxStep <= .7f + 1.0e-4f);
	return true;
}

#endif
