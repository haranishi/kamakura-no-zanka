#include "ZankaMakeWay.h"

#include "Misc/AutomationTest.h"

#if WITH_DEV_AUTOMATION_TESTS

namespace
{
	bool Anywhere(const FVector2D&) { return true; }

	/** 主人公が From から Go の速さで Seconds 秒だけまっすぐ進むあいだの、一番近い隔たり。 */
	double Pass(FZankaStepAside& Person, const FVector2D& Home, FVector2D Hero, const FVector2D& Go, double Seconds, double Fps = 30.)
	{
		double Closest = 1.e9;
		for (int32 I = 0; I < FMath::RoundToInt(Seconds * Fps); ++I)
		{
			Hero += Go / Fps;
			Person.Advance(Home, Hero, Go, 1. / Fps, Anywhere);
			Closest = FMath::Min(Closest, FVector2D::Distance(Home + Person.Shift, Hero));
		}
		return Closest;
	}
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaMakeWayPassTest, "Zanka.MakeWay.Pass",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaMakeWayPassTest::RunTest(const FString&)
{
	for (const double Speed : {150., 500.})
	{
		for (const double Across : {0., 5., -5., 40., -60., 84.})
		{
			for (const double Yaw : {0., 73., -140.})
			{
				const FVector2D Go = FVector2D(Speed, 0.).GetRotated(Yaw), Home = FVector2D(0., Across).GetRotated(Yaw);
				FZankaStepAside Person;
				const double Closest = Pass(Person, Home, -Go * 2., Go, 2.1);
				TestTrue(FString::Printf(TEXT("速さ %.0f・横 %.0f・向き %.0f で、隔たり %.1f が 80 以上"), Speed, Across, Yaw, Closest), Closest >= 80.);
				TestTrue(TEXT("カメラが過ぎるまで、よけたまま"), Person.Shift.Size() > 0.);
				if (FMath::Abs(Across) > 1.) TestTrue(TEXT("近いほうの側へ寄る"), (Person.Shift | Home) > 0.);
				Pass(Person, Home, Go * 8., Go, 2.);
				TestTrue(TEXT("過ぎたら元の位置へ戻る"), Person.Shift.IsZero() && Person.Side.IsZero());
			}
		}
	}
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaMakeWayHurryTest, "Zanka.MakeWay.Hurry",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaMakeWayHurryTest::RunTest(const FString&)
{
	constexpr double Dt = 1. / 60.;
	// 立ち止まっていた主人公が、前を通りかかった人へ向かって動き出す。
	int32 Late = 0, Cases = 0;
	for (const double Most : {150., 300., 500.})
	for (const double Side : {85., 100., 120.})
	for (double At = -160.; At <= 40.; At += 20.)
	for (const double Own : {0., 90., 135.})
	{
		FZankaStepAside Person;
		FVector2D Hero = FVector2D::ZeroVector, Home(At, Side);
		double Speed = 0., Room = 1.e9;
		for (int32 I = 0; I < 90; ++I)
		{
			Speed = FMath::Min(Most, Speed + 700. * Dt);
			const FVector2D Go(0., Speed), Walk(Own, 0.);
			Hero += Go * Dt;
			Home += Walk * Dt;
			Person.Advance(Home, Hero, Go - Walk, Dt, Anywhere);
			Room = FMath::Min(Room, Person.Room);
		}
		++Cases;
		Late += Room < FZankaStepAside::BodyCm;
	}
	TestTrue(FString::Printf(TEXT("動き出した主人公に、よけるのが間に合わない（%d 通りのうち %d）"), Cases, Late), Late <= 6);

	// 走りながら曲がる主人公の前を、寄った側で待つ人の道筋が横切る。
	struct FBend { double Walk, Side; };
	for (const double Sign : {1., -1.})
	for (const FBend& Bend : {FBend{30., -40.}, FBend{-30., 80.}, FBend{0., 40.}})
	{
		FZankaStepAside Person;
		const FVector2D Walk = FVector2D(120., 0.).GetRotated(Bend.Walk * Sign);
		FVector2D Hero(-450., 0.), Home(0., Bend.Side * Sign);
		double Yaw = 0., Room = 1.e9;
		for (int32 I = 0; I < 120; ++I)
		{
			if (I > 25) Yaw += 60. * Sign * Dt;
			const FVector2D Go = FVector2D(500., 0.).GetRotated(Yaw);
			Hero += Go * Dt;
			Home += Walk * Dt;
			Person.Advance(Home, Hero, Go - Walk, Dt, Anywhere);
			Room = FMath::Min(Room, Person.Room);
		}
		TestTrue(FString::Printf(TEXT("待つ間も、主人公の前へ出て来ない 向き %.0f 左右 %.0f 隔たり %.1f"), Bend.Walk * Sign, Bend.Side * Sign, Room), Room >= 70.);
	}
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaMakeWayRestTest, "Zanka.MakeWay.Rest",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaMakeWayRestTest::RunTest(const FString&)
{
	const FVector2D Still = FVector2D::ZeroVector;
	FZankaStepAside Beside;
	TestFalse(TEXT("85cm 離れていれば動かない"), Beside.Advance(FVector2D(0., 85.), Still, Still, .1, Anywhere));
	FZankaStepAside Off;
	TestFalse(TEXT("通り道の外の人は動かない"), Off.Advance(FVector2D(200., 90.), Still, FVector2D(500., 0.), .1, Anywhere));
	TestFalse(TEXT("通り過ぎた人は、あとから動き出さない"), Off.Advance(FVector2D(-100., 0.), Still, FVector2D(500., 0.), .1, Anywhere));
	TestFalse(TEXT("まだ遠い人は動かない"), Off.Advance(FVector2D(450., 0.), Still, FVector2D(500., 0.), .1, Anywhere));

	// 人の立ち位置の真上で止まっても、重ならず、止まっている間は揺れない。
	FZankaStepAside Under;
	for (int32 I = 0; I < 60; ++I) Under.Advance(Still, Still, Still, 1. / 30., Anywhere);
	const FVector2D Waiting = Under.Shift;
	TestTrue(TEXT("85cm 離れて待つ"), FMath::IsNearlyEqual(Waiting.Size(), 85., .1));
	Under.Advance(Still, Still, Still, 1. / 30., Anywhere);
	TestTrue(TEXT("揺れない"), Under.Shift.Equals(Waiting, .01));
	// 並んだ二人は、離れたり寄ったりするたびに、あける隔たりが変わる。もう離れていれば、近づき直さない。
	Under.Gap = FZankaStepAside::GapCm + 60.;
	for (int32 I = 0; I < 5; ++I) Under.Advance(Still, Still, Still, 1. / 30., Anywhere);
	const FVector2D Wider = Under.Shift;
	Under.Gap = FZankaStepAside::GapCm;
	Under.Advance(Still, Still, Still, 1. / 30., Anywhere);
	TestTrue(FString::Printf(TEXT("離れたままでいる %.0fcm"), Under.Shift.Size()), Wider.Size() > 100. && Under.Shift.Equals(Wider, .01));

	// 通り過ぎた主人公が、そのあとで横へ曲がっても、寄り直さずに待つ。
	for (const double Side : {40., -40.})
	{
		const FVector2D Home(0., Side), Go(500., 0.), Away(0., Side > 0. ? -500. : 500.);
		FZankaStepAside Passed;
		Pass(Passed, Home, -Go, Go, 1.);
		const FVector2D Before = Passed.Shift;
		Pass(Passed, Home, Away * .2, Away, .8);
		TestTrue(FString::Printf(TEXT("過ぎたあとで曲がって離れても、寄り直さない（%.0f の側・%.0fcm）"), Side, FVector2D::Distance(Passed.Shift, Before)),
			FVector2D::Distance(Passed.Shift, Before) < 1.);
	}

	// 目の前で急に向きを変えられても、体は重ならない。
	FZankaStepAside Sudden;
	FVector2D Hero(-40., -120.);
	for (int32 I = 0; I < 30; ++I)
	{
		Hero += FVector2D(I < 4 ? 500. : 0., I < 4 ? 0. : 500.) / 30.;
		Sudden.Advance(Still, Hero, FVector2D(I < 4 ? 500. : 0., I < 4 ? 0. : 500.), 1. / 30., Anywhere);
		TestTrue(TEXT("体は重ならない"), FVector2D::Distance(Sudden.Shift, Hero) >= FZankaStepAside::BodyCm - .01);
	}
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaMakeWayTurnTest, "Zanka.MakeWay.Turn",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaMakeWayTurnTest::RunTest(const FString&)
{
	// よけた人のまわりを、曲がる・急に向きを変える・止まる、をまぜて走り回る。
	constexpr double Dt = 1. / 30.;
	for (int32 Seed = 1; Seed <= 40; ++Seed)
	{
		FRandomStream Dice(Seed);
		FZankaStepAside Person;
		FVector2D Hero(-300., 0.);
		double Yaw = 0., Turn = 0., Speed = 500., Farthest = 0., Jump = 0.;
		for (int32 I = 0; I < 900; ++I)
		{
			if (I % 15 == 0)
			{
				Turn = Dice.FRandRange(-240., 240.);
				Speed = Dice.FRand() < .15 ? 0. : Dice.FRandRange(100., 500.);
				if (Dice.FRand() < .2) Yaw += Dice.FRandRange(-180., 180.);
				// 遠くへ離れたら、人のほうへ向き直る。
				if (Hero.Size() > 400.) Yaw = FMath::RadiansToDegrees(FMath::Atan2(-Hero.Y, -Hero.X));
			}
			Yaw += Turn * Dt;
			const FVector2D Go = FVector2D(Speed, 0.).GetRotated(Yaw), Before = Person.Shift;
			Hero += Go * Dt;
			Person.Advance(FVector2D::ZeroVector, Hero, Go, Dt, Anywhere);
			Farthest = FMath::Max(Farthest, Person.Shift.Size());
			Jump = FMath::Max(Jump, (Person.Shift - Before).Size());
			if (FVector2D::Distance(Person.Shift, Hero) < FZankaStepAside::BodyCm - .01) AddError(TEXT("体が重なった"));
		}
		TestTrue(FString::Printf(TEXT("組 %d: 元の位置から %.0f しか離れない"), Seed, Farthest), Farthest < 250.);
		TestTrue(FString::Printf(TEXT("組 %d: 1 コマに %.0f しか動かない"), Seed, Jump), Jump < 40.);
		for (int32 I = 0; I < 120; ++I) Person.Advance(FVector2D::ZeroVector, FVector2D(5000., 0.), FVector2D::ZeroVector, Dt, Anywhere);
		TestTrue(TEXT("主人公が去れば元へ戻る"), Person.Shift.IsZero());
	}
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaMakeWaySideTest, "Zanka.MakeWay.Side",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaMakeWaySideTest::RunTest(const FString&)
{
	const FVector2D Hero(-340., 0.), Go(500., 0.), Home(0., 10.);
	const auto Left = [](const FVector2D& Shift) { return Shift.Y < 0.; };
	FZankaStepAside Person;
	Person.Advance(Home, Hero, Go, 1. / 30., Left);
	TestTrue(TEXT("近いほうが壁なら、反対側へ寄る"), Person.Side.Y < 0. && Person.Shift.Y < 0.);
	const FVector2D Side = Person.Side;
	TestTrue(TEXT("反対側へ寄っても、隔たりは保つ"), Pass(Person, Home, Hero, Go, 1.) >= 80.);
	TestTrue(TEXT("途中で寄る側を変えない"), Person.Side.Equals(Side));
	FZankaStepAside Shut;
	Shut.Advance(Home, Hero, Go, 1. / 30., [](const FVector2D&) { return false; });
	TestTrue(TEXT("どちらもふさがっていれば、近いほうへ寄る"), Shut.Side.Y > 0.);
	return true;
}

#endif
