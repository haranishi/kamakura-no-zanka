#include "ZankaFootIk.h"

#if WITH_DEV_AUTOMATION_TESTS
#include "Misc/AutomationTest.h"
#include <limits>

namespace ZankaIkTest
{
static ZankaFootIk::FLocalPose Standing()
{
	ZankaFootIk::FLocalPose Pose;
	Pose.Hips.SetTranslation(FVector(0, 0, 80));
	for (int32 I = 0; I < 2; ++I)
	{
		Pose.Legs[I].Upper.SetTranslation(FVector(0, I ? 10 : -10, 0));
		Pose.Legs[I].Lower.SetTranslation(FVector(15, 0, -32));
		Pose.Legs[I].Foot.SetTranslation(FVector(-15, 0, -32));
	}
	return Pose;
}

static FTransform WorldFoot(const ZankaFootIk::FLocalPose& Pose, int32 Side, const FTransform& Mesh)
{
	const auto& Leg = Pose.Legs[Side];
	return Leg.Foot * Leg.Lower * Leg.Upper * Pose.Hips * Mesh;
}

static ZankaFootIk::FInput OnFloor()
{
	ZankaFootIk::FInput Input;
	Input.Alpha = 1.;
	Input.DeltaSeconds = 1. / 60.;
	Input.Ground[0].bHit = Input.Ground[1].bHit = true;
	return Input;
}
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaIkReachableTest, "Zanka.Ik.Reachable",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaIkReachableTest::RunTest(const FString&)
{
	const FVector Hip(10, 20, 80), Knee(10, 20, 50), Ankle(10, 20, 10), Target(25, 20, 25);
	ZankaFootIk::FSolution Out;
	TestTrue(TEXT("脚の届く目標"), ZankaFootIk::SolveTwoBone(Hip, Knee, Ankle, Target, FVector::ForwardVector, Out));
	TestTrue(TEXT("足首が目標に一致する"), Out.Ankle.Equals(Target, .0001));
	TestTrue(TEXT("太ももの長さを保つ"), FMath::IsNearlyEqual(FVector::Distance(Hip, Out.Knee), 30., .0001));
	TestTrue(TEXT("すねの長さを保つ"), FMath::IsNearlyEqual(FVector::Distance(Out.Knee, Out.Ankle), 40., .0001));
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaIkReachLimitsTest, "Zanka.Ik.ReachLimits",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaIkReachLimitsTest::RunTest(const FString&)
{
	const FVector Hip(0, 0, 70), Knee(0, 0, 30), Ankle(0, 0, 0);
	ZankaFootIk::FSolution Out;
	TestTrue(TEXT("一直線で極も平行"), ZankaFootIk::SolveTwoBone(Hip, Knee, Ankle, FVector(0, 0, -100), Hip, Out));
	TestTrue(TEXT("骨を伸ばさず届く限界で止まる"), Out.Ankle.Equals(Ankle) && Out.Knee.Equals(Knee));
	TestFalse(TEXT("非数が残らない"), Out.Knee.ContainsNaN() || Out.Ankle.ContainsNaN());
	TestTrue(TEXT("股と目標が一致する"), ZankaFootIk::SolveTwoBone(Hip, Knee, Ankle, Hip, FVector::ZeroVector, Out));
	TestTrue(TEXT("折り畳んだ脚でも骨の長さの差を保つ"), Out.Ankle.Equals(FVector(0, 0, 60)));
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaIkPoleTest, "Zanka.Ik.Pole",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaIkPoleTest::RunTest(const FString&)
{
	const FVector Hip(0, 0, 70), Knee(0, 0, 35), Ankle(0, 0, 0), Target(0, 0, 15);
	ZankaFootIk::FSolution Front, Back;
	TestTrue(TEXT("極が前"), ZankaFootIk::SolveTwoBone(Hip, Knee, Ankle, Target, FVector::ForwardVector, Front));
	TestTrue(TEXT("極が後ろ"), ZankaFootIk::SolveTwoBone(Hip, Knee, Ankle, Target, -FVector::ForwardVector, Back));
	TestTrue(TEXT("膝の曲がる向きだけが反転する"), Front.Knee.X > 0. && Back.Knee.X < 0. && Front.Ankle.Equals(Back.Ankle));
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaIkPlantTest, "Zanka.Ik.Plant",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaIkPlantTest::RunTest(const FString&)
{
	ZankaFootIk::FPlant Foot;
	const FVector Here(1, 2, 16), Ahead(9, 2, 18);
	Foot.Step(25., 0., 25., .05, Here, true);
	TestFalse(TEXT("速さが境界ちょうどなら固定しない"), Foot.bLocked);
	Foot.Step(10., 3.01, 25., .05, Here, true);
	TestFalse(TEXT("低くなるまで待つ"), Foot.bLocked);
	Foot.Step(24., 3., 25., .05, Here, true);
	TestTrue(TEXT("低速かつ低いと接地"), Foot.bLocked);
	Foot.Step(60., 6., 25., .05, Ahead, true);
	TestTrue(TEXT("開始条件を外れても離地までは動かない"), Foot.bLocked && Foot.Target(Ahead).Equals(Here));
	Foot.Step(60.1, 0., 25., .05, Ahead, true);
	TestFalse(TEXT("速くなると解除する"), Foot.bLocked);
	TestTrue(TEXT("解除の中間で半分だけ戻す"), Foot.Target(Ahead).Equals((Here + Ahead) * .5));
	const FVector Stride(5, 0, 0);
	TestTrue(TEXT("解除後に振り出した分はそのまま進む"), Foot.Target(Ahead + Stride).Equals((Here + Ahead) * .5 + Stride));
	Foot.Step(30., 0., 25., .05, Ahead, true);
	TestTrue(TEXT("0.1秒で動作に戻る"), Foot.Target(Ahead).Equals(Ahead));
	Foot.Step(0., 0., 25., .05, Ahead, true);
	TestTrue(TEXT("次の着地点に固定する"), Foot.bLocked && Foot.Anchor.Equals(Ahead));
	Foot.Step(0., 6.01, 25., .05, Here, true);
	TestFalse(TEXT("遅くても足が上がれば解除する"), Foot.bLocked);
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaIkPelvisTest, "Zanka.Ik.Pelvis",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaIkPelvisTest::RunTest(const FString&)
{
	TestEqual(TEXT("低い側を選ぶ"), ZankaFootIk::PelvisDrop(3., -14., 35.), 14.);
	TestEqual(TEXT("下げすぎない"), ZankaFootIk::PelvisDrop(-48., -1., 35.), 35.);
	TestEqual(TEXT("上げない"), ZankaFootIk::PelvisDrop(5., 12., 35.), 0.);
	auto Input = ZankaIkTest::OnFloor();
	Input.Ground[0].Point.Z = -20.;
	auto Pose = ZankaIkTest::Standing();
	ZankaFootIk::FState State;
	TestTrue(TEXT("左右の段差"), ZankaFootIk::Apply(Input, State, Pose));
	TestTrue(TEXT("下げ幅を一度に適用しない"), State.DropCm > 0. && State.DropCm < 20.);
	const FVector Left = ZankaIkTest::WorldFoot(Pose, 0, Input.ComponentToWorld).GetLocation();
	TestTrue(TEXT("腰の補間中も低い方の足が届く"), Left.Equals(FVector(0, -10, -4), .001));
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaIkTiltTest, "Zanka.Ik.Tilt",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaIkTiltTest::RunTest(const FString&)
{
	const FVector Normal = FVector(1, 0, 1).GetSafeNormal();
	const FQuat Tilt = ZankaFootIk::GroundTilt(Normal, 35.);
	const double Angle = FMath::RadiansToDegrees(Tilt.AngularDistance(FQuat::Identity));
	TestTrue(TEXT("45度の斜面でも35度で止まる"), FMath::IsNearlyEqual(Angle, 35., .0001));
	TestTrue(TEXT("上限以内なら法線に従う"),
		ZankaFootIk::GroundTilt(Normal, 50.).RotateVector(FVector::UpVector).Equals(Normal, .0001));
	TestTrue(TEXT("壁では回さない"), ZankaFootIk::GroundTilt(FVector::ForwardVector, 35.).Equals(FQuat::Identity));
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaIkSlopeTest, "Zanka.Ik.Slope",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaIkSlopeTest::RunTest(const FString&)
{
	auto Input = ZankaIkTest::OnFloor();
	Input.DeltaSeconds = .1;
	const FVector Base(130, -340, 200), Normal(-.6, 0., .8);
	Input.ComponentToWorld = FTransform(FRotator(0, 90, 0).Quaternion(), Base);
	Input.Ground[0] = Input.Ground[1] = {Base, Normal, true};
	ZankaFootIk::FState State;
	auto Pose = ZankaIkTest::Standing();
	Pose.Legs[1].Upper.SetTranslation(FVector(0, 10, 3));
	TestTrue(TEXT("向きを変えた人物を坂に合わせる"), ZankaFootIk::Apply(Input, State, Pose));
	for (int32 I = 0; I < 2; ++I)
	{
		const FTransform Foot = ZankaIkTest::WorldFoot(Pose, I, Input.ComponentToWorld);
		const double Height = FVector::DotProduct(Foot.GetLocation() - Base, Normal);
		TestTrue(TEXT("足ごとの元の高さを面の法線方向に保つ"), FMath::IsNearlyEqual(Height, I ? 19. : 16., .001));
	}
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaIkWorldLockTest, "Zanka.Ik.WorldLock",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaIkWorldLockTest::RunTest(const FString&)
{
	auto Input = ZankaIkTest::OnFloor();
	ZankaFootIk::FState State;
	for (int32 I = 0; I < 32; ++I)
	{
		auto Pose = ZankaIkTest::Standing();
		Input.ComponentToWorld.SetTranslation(FVector(.25 * I, 0, 0));
		TestTrue(TEXT("移動中の両脚を解く"), ZankaFootIk::Apply(Input, State, Pose));
		if (!I) TestFalse(TEXT("速度不明の最初のコマでは固定しない"), State.Feet[0].Plant.bLocked);
		else
		{
			const FVector Left = ZankaIkTest::WorldFoot(Pose, 0, Input.ComponentToWorld).GetLocation();
			TestTrue(TEXT("動作の足が流れても着地点は動かない"), Left.Equals(FVector(.25, -10, 16), .001));
		}
	}
	auto Unlocked = Input;
	Unlocked.bLock = false;
	Unlocked.DeltaSeconds = .1;
	Unlocked.ComponentToWorld.SetTranslation(FVector(8, 0, 0));
	Unlocked.Ground[0].Point.Z = 2.;
	auto FreeState = State;
	auto FreePose = ZankaIkTest::Standing();
	TestTrue(TEXT("固定だけを切る"), ZankaFootIk::Apply(Unlocked, FreeState, FreePose));
	const FVector FreeFoot = ZankaIkTest::WorldFoot(FreePose, 0, Unlocked.ComponentToWorld).GetLocation();
	TestTrue(TEXT("水平移動を許しても床には合わせる"), !FreeState.Feet[0].Plant.bLocked && FreeFoot.Equals(FVector(8, -10, 18), .001));

	Input.DeltaSeconds = .05;
	Input.Ground[0].bHit = false;
	auto Pose = ZankaIkTest::Standing();
	TestTrue(TEXT("片足だけ床を見失う"), ZankaFootIk::Apply(Input, State, Pose));
	TestEqual(TEXT("床を見失った側だけ弱める"), State.Feet[0].Strength, .5);
	TestTrue(TEXT("もう片方は固定を保つ"), State.Feet[1].Plant.bLocked && State.Feet[1].Strength == 1.);
	Pose = ZankaIkTest::Standing();
	Input.MaxPelvisDropCm = 0.;
	Input.ComponentToWorld.SetTranslation(FVector(8, 0, 10));
	TestTrue(TEXT("腰を下げられない段差"), ZankaFootIk::Apply(Input, State, Pose));
	TestFalse(TEXT("届かなくなった足を放す"), State.Feet[1].Plant.bLocked);
	TestEqual(TEXT("床がないままなら補正を終える"), State.Feet[0].Strength, 0.);
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaIkInvalidTest, "Zanka.Ik.Invalid",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaIkInvalidTest::RunTest(const FString&)
{
	const double Nan = std::numeric_limits<double>::quiet_NaN();
	const FVector Hip(0, 0, 70), Knee(0, 0, 35), Ankle(0, 0, 0);
	FVector Bad = Ankle;
	Bad.Z = Nan;
	ZankaFootIk::FSolution Out{Knee, Ankle};
	TestFalse(TEXT("非数の目標"), ZankaFootIk::SolveTwoBone(Hip, Knee, Ankle, Bad, Knee, Out));
	TestTrue(TEXT("解を上書きしない"), Out.Knee.Equals(Knee) && Out.Ankle.Equals(Ankle));
	TestFalse(TEXT("長さゼロの骨"), ZankaFootIk::SolveTwoBone(Hip, Hip, Ankle, Ankle, Knee, Out));
	ZankaFootIk::FPlant Foot;
	Foot.Step(0., 0., 25., .01, Ankle, true);
	Foot.Step(90., 0., 25., -.1, Hip, false);
	Foot.Step(Nan, 0., 25., .1, Hip, false);
	TestTrue(TEXT("負の時間と非数で固定が壊れない"), Foot.bLocked && Foot.Anchor.Equals(Ankle));

	auto Input = ZankaIkTest::OnFloor();
	Input.Ground[0].Point.Z = -8.;
	auto Pose = ZankaIkTest::Standing();
	ZankaFootIk::FState State;
	Input.Alpha = 0.;
	TestFalse(TEXT("無効時は補正しない"), ZankaFootIk::Apply(Input, State, Pose));
	Input.Alpha = 1.;
	Input.DeltaSeconds = -.1;
	TestFalse(TEXT("負の時間は評価しない"), ZankaFootIk::Apply(Input, State, Pose));
	Input.DeltaSeconds = .1;
	Input.Ground[1].Point.Z = std::numeric_limits<double>::infinity();
	TestFalse(TEXT("片脚でも無限大なら補正しない"), ZankaFootIk::Apply(Input, State, Pose));
	TestTrue(TEXT("他方と骨盤にも変更を残さない"), !State.Feet[0].bSampled
		&& Pose.Hips.GetTranslation().Equals(FVector(0, 0, 80)) && Pose.Legs[0].Upper.GetRotation().Equals(FQuat::Identity));
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaIkStraightLegTest, "Zanka.Ik.StraightLegForward",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaIkStraightLegTest::RunTest(const FString&)
{
	// 一直線の脚（極も元の曲がりも無い）は、与えた前方へ膝を曲げる。前方が -X でも後ろへ折れない。
	const FVector Hip(0, 0, 70), Knee(0, 0, 35), Ankle(0, 0, 0), Target(0, 0, 20);
	ZankaFootIk::FSolution East, West, Parallel;
	TestTrue(TEXT("前方が +X"), ZankaFootIk::SolveTwoBone(Hip, Knee, Ankle, Target, FVector::ZeroVector, East, FVector::ForwardVector));
	TestTrue(TEXT("前方が -X"), ZankaFootIk::SolveTwoBone(Hip, Knee, Ankle, Target, FVector::ZeroVector, West, -FVector::ForwardVector));
	TestTrue(TEXT("前方の向きへ膝が出る"), East.Knee.X > 1. && West.Knee.X < -1. && East.Ankle.Equals(West.Ankle));
	TestTrue(TEXT("前方が脚と平行でも解ける"), ZankaFootIk::SolveTwoBone(Hip, Knee, Ankle, Target, FVector::ZeroVector, Parallel, FVector::UpVector)
		&& !Parallel.Knee.ContainsNaN() && FMath::IsNearlyEqual(FVector::Distance(Hip, Parallel.Knee), 35., .0001));
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaIkJumpTest, "Zanka.Ik.JumpResetsPelvis",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaIkJumpTest::RunTest(const FString&)
{
	// 坂で骨盤を 30 cm 下げたまま平地へ瞬間移動しても、下げ量を引きずらない。
	auto Input = ZankaIkTest::OnFloor();
	auto Pose = ZankaIkTest::Standing();
	ZankaFootIk::FState State;
	State.DropCm = 30.;
	for (auto& Foot : State.Feet)
	{
		Foot.bSampled = true;
		Foot.PreviousRawWorld = FVector(5000, 0, 0);
	}
	TestTrue(TEXT("瞬間移動のコマも解ける"), ZankaFootIk::Apply(Input, State, Pose));
	TestTrue(TEXT("下げ量が平地の値へ戻る"), FMath::IsNearlyEqual(State.DropCm, 0., .0001));
	TestTrue(TEXT("骨盤を下げない"), Pose.Hips.GetTranslation().Equals(FVector(0, 0, 80), .0001));

	// 連続した動きでは、これまでどおりなだらかに戻る。
	State = ZankaFootIk::FState{};
	State.DropCm = 30.;
	Pose = ZankaIkTest::Standing();
	TestTrue(TEXT("連続した動き"), ZankaFootIk::Apply(Input, State, Pose));
	TestTrue(TEXT("すぐには戻らない"), State.DropCm > 10.);
	return true;
}
#endif
