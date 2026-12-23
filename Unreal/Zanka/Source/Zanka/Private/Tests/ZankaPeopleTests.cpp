#include "ZankaPeopleRules.h"

#include "ZankaPeopleData.h"
#include "HAL/FileManager.h"
#include "Misc/AutomationTest.h"
#include "Misc/Paths.h"

#if WITH_DEV_AUTOMATION_TESTS

namespace ZankaPeopleTest
{
using R = EZankaPersonRole;
using C = EZankaPersonClip;
constexpr double Dt = 1. / 30.;
static bool Flat(const FVector&) { return true; }

struct FSample
{
	double X, Y, Yaw, Head;
	C Clip;
};

struct FGoldenScene
{
	const TCHAR* Label;
	R Role;
	int32 Variant;
	double Phase;
	bool bHarbor;
	double Start, Side, Speed;
	FVector2D Hero, Go;
	double Stop;
	bool bDrawn;
	double Wall;
	TArray<FVector> Points;
	TArray<FSample> Samples;
};

static FZankaPersonRoute Straight()
{
	FZankaPersonRoute Route;
	Route.Build({FVector(-6000., 0., 0.), FVector(6000., 0., 0.)});
	return Route;
}

static FZankaPersonGait Start(const FZankaPerson& P, const FZankaPersonRoute& Route,
	double S, double Sign = 1., FZankaLane Lane = {})
{
	FZankaPersonGait G;
	G.Reset(P, &Route, Lane);
	G.State.Direction = Sign;
	G.State.Travel = S;
	G.State.Anchor = Route.At(S).Position;
	G.Rejoin(P, &Route, Lane);
	return G;
}

// 震えの目安の、一番大きかった値。
struct FSway
{
	FZankaShake Shake;
	double Most = 0.;
	void Add(const FVector2D& V)
	{
		Shake.Add(V);
		Most = FMath::Max(Most, Shake.Value);
	}
};

// 道を歩く人たち。だれもが、みんなの 1 コマ前の位置を見る。
struct FCrowd
{
	struct FOne
	{
		FZankaPerson P;
		const FZankaPersonRoute* Route = nullptr;
		int32 Guardian = INDEX_NONE;
		FZankaPersonGait G;
		FSway Sway;
		double Still = 0.;
		bool AtEnd() const
		{
			return Route && P.Role == R::Traveller && (G.State.Travel < 300. || G.State.Travel > Route->Length() - 300.);
		}
	};
	TArray<FOne> All;
	FZankaLane Lane;
	// ここより左（Y の負の側）は壁。
	double Wall = -1.e6;
	// 1 コマの秒数。
	double Step = Dt;
	FZankaPersonInput In;
	// 一番近づいた隔たり、足を止めたままだった一番長い秒数、待ちくたびれた回数、40cm より近い所に 0.5 秒いた組。
	double Min = 1.e6, Longest = 0.;
	int32 Blocked = 0;
	TMap<FIntPoint, double> Touching;
	TSet<FIntPoint> Overlaps;

	void Add(const FZankaPerson& P, const FZankaPersonRoute* Route, int32 Guardian = INDEX_NONE)
	{
		FOne& One = All.AddDefaulted_GetRef();
		One.P = P;
		One.Route = Route;
		One.Guardian = Guardian;
		One.G.Reset(P, Route, Lane);
	}

	void Add(const FZankaPersonRoute& Route, double S, double Sign, double Side, int32 Guardian = INDEX_NONE, R Role = R::Traveller)
	{
		FZankaPerson P;
		P.Role = Role;
		P.Speed = Role == R::Patrol ? 100. : 90.;
		P.Side = Side;
		Add(P, &Route, Guardian);
		All.Last().G = Start(P, Route, S, Sign, Lane);
	}

	EZankaTie Tie(int32 I, int32 J) const
	{
		if (All[J].Guardian == I) return EZankaTie::Child;
		if (All[I].Guardian == J) return EZankaTie::Guardian;
		return All[I].Route && All[I].Route == All[J].Route
			&& All[I].G.State.Direction == All[J].G.State.Direction ? EZankaTie::SameWay : EZankaTie::None;
	}

	void Meet(int32 I, int32 J, double Apart)
	{
		Min = FMath::Min(Min, Apart);
		double& Seconds = Touching.FindOrAdd(FIntPoint(I, J));
		Seconds = Apart < 40. && !All[I].AtEnd() && !All[J].AtEnd() ? Seconds + Step : 0.;
		if (Seconds >= .5) Overlaps.Add(FIntPoint(I, J));
	}

	void Run(double Seconds, TFunctionRef<void()> Each = [] {})
	{
		In.Dt = Step;
		TArray<FZankaPersonGait> Before;
		TArray<FZankaNeighbour> Others;
		for (const double End = In.Time + Seconds; In.Time < End; In.Time += Step)
		{
			Each();
			Before.Reset();
			for (const FOne& One : All) Before.Add(One.G);
			// 子は、同じコマの大人の遅れを使う。
			for (const bool Child : {false, true})
			for (int32 I = 0; I < All.Num(); ++I)
			{
				FOne& One = All[I];
				if ((One.Guardian != INDEX_NONE) != Child) continue;
				Others.Reset();
				for (int32 J = 0; J < All.Num(); ++J)
				{
					const FVector D = Before[J].Position - Before[I].Position;
					const double Apart = D.Size2D();
					if (I == J || Apart > 500. || FMath::Abs(D.Z) > 120.) continue;
					Others.Add_GetRef(Before[J].Seen(Tie(I, J), All[J].P.Role)).bFirst = J < I;
					if (I < J) Meet(I, J, Apart);
				}
				In.GuardianDelay = Child ? All[One.Guardian].G.State.Delay : -1.;
				One.G.Advance(One.P, One.Route, In, Lane, Others, [&](const FVector& Spot) { return Spot.Y >= Wall; });
				Blocked += One.G.bBlocked;
				One.Still = One.G.State.Clip == C::Walk && One.G.Clip == C::Look ? One.Still + Step : 0.;
				Longest = FMath::Max(Longest, One.Still);
				One.Sway.Add(One.G.Velocity);
			}
		}
	}

	double Travel(int32 I) const { return All[I].G.State.Travel; }
	double Shake() const
	{
		double Most = 0.;
		for (const FOne& One : All) Most = FMath::Max(Most, One.Sway.Most);
		return Most;
	}
};
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaPeopleGoldenTest, "Zanka.People.Golden",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaPeopleGoldenTest::RunTest(const FString&)
{
	using namespace ZankaPeopleTest;
	const FGoldenScene Scenes[] = {
#include "ZankaPeopleGolden.inl"
	};
	for (const FGoldenScene& Scene : Scenes)
	{
		FZankaPerson P;
		P.Role = Scene.Role;
		P.Phase = Scene.Phase;
		P.bHarbor = Scene.bHarbor;
		P.Variant = Scene.Variant;
		P.Speed = Scene.Speed;
		P.Side = Scene.Side;
		P.Start = Scene.Start;
		FZankaPersonRoute Route;
		const auto* Path = Route.Build(Scene.Points) ? &Route : nullptr;
		if (P.Role == R::Walker) P.Position = Route.At(Route.Length() * .5).Position;
		FZankaPersonState State;
		State.Reset(P, Path);
		FZankaPersonInput In;
		In.bDrawn = Scene.bDrawn;
		In.Dt = Dt;
		for (int32 I = 1; I <= 15 * Scene.Samples.Num(); ++I)
		{
			In.Time = I / 30.;
			In.Hero = Scene.Hero + Scene.Go * FMath::Min(In.Time, Scene.Stop);
			State.Step(P, Path, In, [&](const FVector& V) { return V.X <= Scene.Wall; });
			if (I % 15) continue;
			const FSample& S = Scene.Samples[I / 15 - 1];
			const double Distance = FVector::Dist2D(State.Position(), FVector(S.X, S.Y, 0.));
			const double Angle = FMath::Abs(FMath::UnwindDegrees(State.Yaw - S.Yaw));
			if (Distance <= .5 && Angle <= .5 && FMath::Abs(State.Head - S.Head) <= .5 && State.Clip == S.Clip) continue;
			AddError(FString::Printf(TEXT("%s %.1f秒 位置差 %.2f 向き差 %.2f 顔 %.2f/%.2f 動き %d/%d"),
				Scene.Label, In.Time, Distance, Angle, State.Head, S.Head, int32(State.Clip), int32(S.Clip)));
			break;
		}
	}
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaPeopleLaneTest, "Zanka.People.Lane",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaPeopleLaneTest::RunTest(const FString&)
{
	using namespace ZankaPeopleTest;
	const auto Route = Straight();
	const auto Gap = FZankaLane::Measure([](double Side, double& Z)
	{
		Z = Side > 80. ? 26. : 0.;
		return Side >= 20.;
	});
	TestTrue(TEXT("中央が塞がっていれば横の空きを使い、26cmの段差で止める"), Gap.Left == 20. && Gap.Right == 80.);
	TestFalse(TEXT("次の空きと交わらない"), Gap.Common({-70., 0.}).Open());
	auto Closed = Start(FZankaPerson{}, Route, 6000.);
	FZankaPersonInput Tick;
	Tick.Dt = Dt;
	Closed.Advance(FZankaPerson{}, &Route, Tick, Gap.Common({-70., 0.}), {}, Flat);
	TestTrue(TEXT("空きがないときは引き返す"), Closed.State.bTurned && Closed.State.Travel == 6000.);
	for (const double Width : {160., 40., 20.})
	for (const bool Trip : {false, true})
	{
		FZankaPerson A, B;
		if (Trip) { A.Role = R::Traveller; A.Speed = 90.; A.Side = 70.; }
		const FZankaLane Lane{-Width, Width};
		auto First = Start(A, Route, 5700., 1., Lane);
		auto Second = Start(B, Route, 6300., -1., Lane);
		FZankaPersonInput In;
		In.Dt = Dt;
		double Min = 1.e6;
		bool Turned = false, Passed = false;
		for (int32 I = 1; I <= 900; ++I)
		{
			In.Time = Dt * I;
			const FZankaNeighbour One[] = {First.Seen()}, Two[] = {Second.Seen()};
			First.Advance(A, &Route, In, Lane, Two, Flat);
			Second.Advance(B, &Route, In, Lane, One, Flat);
			Min = FMath::Min(Min, FVector::Dist2D(First.Position, Second.Position));
			Turned |= First.bBlocked || Second.bBlocked;
			Passed |= First.Position.X > Second.Position.X + 100.;
		}
		TestTrue(FString::Printf(TEXT("幅 ±%.0f 旅人 %d 最小 %.1fcm"), Width, int32(Trip), Min), Min >= (Trip ? 50. : 60.));
		TestTrue(TEXT("すれ違うか、狭い道では引き返して進む"), Passed || (Width <= 40. && Turned && Second.Position.X > 300.));
	}
	// 親子は、広い道では並び、狭い道では子が後ろに付く。親は子を待たない。
	for (const double Width : {160., 30.})
	{
		FZankaPerson A;
		A.Role = R::Traveller;
		A.Speed = 90.;
		const FZankaLane Lane{-Width, Width};
		auto Adult = Start(A, Route, 1000., 1., Lane), Kid = Start(A, Route, 1000., 1., Lane);
		FZankaPersonInput In;
		In.Dt = Dt;
		for (int32 I = 1; I <= 600; ++I)
		{
			const FZankaNeighbour One[] = {Adult.Seen(EZankaTie::Guardian)};
			const FZankaNeighbour Two[] = {Kid.Seen(EZankaTie::Child)};
			In.GuardianDelay = -1.;
			Adult.Advance(A, &Route, In, Lane, Two, Flat);
			In.GuardianDelay = Adult.State.Delay;
			Kid.Advance(A, &Route, In, Lane, One, Flat);
		}
		const FVector2D Apart(Adult.Position - Kid.Position);
		TestTrue(TEXT("親は子を待たずに歩く"), FMath::Abs(Adult.State.Travel - 2800.) < .1);
		TestTrue(FString::Printf(TEXT("子は離れずに付いて来る。幅 ±%.0f 前後 %.0f 左右 %.0f"), Width, Apart.X, Apart.Y),
			Width > 100. ? FMath::Abs(Apart.X) < 1. && FMath::Abs(Apart.Y) >= 60. : Apart.X >= 65. && Apart.X < 80.);
	}
	// 道の左がせばまり、右には向かって来る人がいる。主人公が間を走り抜けて、左右が入れ替わることもある。どの場合も体を重ねない。
	// 2〜4 は主人公が正面から、5〜7 は後ろから来る。8 と 9 は、親の側と子の側に立つ兵がいる。10 は、兵の横が並んで歩けない幅しかない。
	for (int32 Case = 0; Case < 11; ++Case)
	{
		FZankaPerson A, B, C;
		A.Role = B.Role = C.Role = R::Traveller;
		A.Speed = B.Speed = C.Speed = 90.;
		A.Side = 39.;
		B.Side = -26.;
		auto Adult = Start(A, Route, 3000., 1.), Kid = Start(B, Route, 3015., 1.), Other = Start(C, Route, Case == 1 ? 3900. : 9000., -1.);
		FZankaPersonInput In;
		In.Dt = Dt;
		double Min = 1.e6, Kin = 1.e6;
		FSway Sway[2];
		const FZankaNeighbour Guard{FVector(-2600., Case == 8 || Case == 10 ? 55. : Case == 9 ? -45. : 9000., 0.), FVector2D::ZeroVector};
		for (int32 I = 1; I <= 450; ++I)
		{
			const FZankaLane Lane{Case == 0 && I > 60 ? -20. : Case == 10 ? -70. : -160., Case == 10 ? 70. : 160.};
			In.Time = Dt * I;
			if (Case >= 2 && Case <= 7)
			{
				const double Way = Case < 5 ? -1. : 1.;
				In.Go = FVector2D(500. * Way, 0.);
				In.Hero = FVector2D(-3000. + Way * (500. * In.Time - 1500.), 35. * ((Case - 2) % 3) - 30.);
			}
			const FZankaNeighbour One[] = {Kid.Seen(EZankaTie::Child), Other.Seen(), Guard};
			const FZankaNeighbour Two[] = {Adult.Seen(EZankaTie::Guardian), Other.Seen(), Guard};
			const FZankaNeighbour Three[] = {Adult.Seen(), Kid.Seen()};
			In.GuardianDelay = -1.;
			Adult.Advance(A, &Route, In, Lane, One, Flat);
			Other.Advance(C, &Route, In, Lane, Three, Flat);
			In.GuardianDelay = Adult.State.Delay;
			Kid.Advance(B, &Route, In, Lane, Two, Flat);
			for (const FVector& There : {Other.Position, Guard.Position})
				Min = FMath::Min3(Min, FVector::Dist2D(Adult.Position, There), FVector::Dist2D(Kid.Position, There));
			Kin = FMath::Min(Kin, FVector::Dist2D(Adult.Position, Kid.Position));
			Sway[0].Add(Adult.Velocity);
			Sway[1].Add(Kid.Velocity);
		}
		// 横に並ぶ親子が前後に並び直す間だけは、少し近づく。
		TestTrue(FString::Printf(TEXT("親子の体が重ならない 場合 %d 最小 %.1fcm 二人の間 %.1fcm"), Case, Min, Kin), Min >= 50. && Kin >= (Case == 10 ? 40. : 50.));
		TestTrue(TEXT("子が離れない"), FVector::Dist2D(Adult.Position, Kid.Position) < 110.);
		TestTrue(FString::Printf(TEXT("震えない 場合 %d 親 %.1f 子 %.1f"), Case, Sway[0].Most, Sway[1].Most),
			Sway[0].Most < 4. && Sway[1].Most < 4. && FMath::Abs(Adult.Velocity.Y) < 5. && FMath::Abs(Kid.Velocity.Y) < 5.);
	}
	// 向かって来る二人に両側から挟まれても、震えずに間を抜ける。
	FCrowd Squeeze;
	Squeeze.Add(Route, 6000., 1., 59.);
	Squeeze.Add(Route, 6500., -1., -26.);
	Squeeze.Add(Route, 6635., -1., 75.);
	Squeeze.Run(20.);
	TestTrue(FString::Printf(TEXT("挟まれても震えない 最小 %.1fcm 震え %.1f"), Squeeze.Min, Squeeze.Shake()),
		Squeeze.Min >= 50. && Squeeze.Shake() < 4. && Squeeze.Travel(0) > 7500.);
	// 曲がり道で二組の家族が向かい合っても、立ち往生せずにすれ違う。
	TArray<FVector> Path;
	for (int32 N = 0; N <= 60; ++N)
	{
		const double Turn = FMath::Clamp((N - 20) / 20., 0., 1.) * HALF_PI;
		Path.Add(N == 0 ? FVector::ZeroVector : Path.Last() + FVector(FMath::Cos(Turn), FMath::Sin(Turn), 0.) * 60.);
	}
	FZankaPersonRoute Curve;
	Curve.Build(Path);
	for (const double From : {300., 700., 1100.})
	{
		FCrowd Families;
		Families.Add(Curve, From, 1., 21.);
		Families.Add(Curve, From + 160., 1., 53., 0);
		Families.Add(Curve, From + 1400., -1., 69.);
		Families.Add(Curve, From + 1385., -1., 9., 2);
		Families.Run(14.);
		const double Passed = Families.Travel(0) - Families.Travel(2);
		TestTrue(FString::Printf(TEXT("曲がり道の家族 %.0f 最小 %.1fcm 震え %.1f 進み %.0f"), From, Families.Min, Families.Shake(), Passed),
			Families.Min >= 45. && Families.Shake() < 4. && Passed > 300.);
	}
	// 道の真ん中に立つ人の横が体ぎりぎりの幅でも、旅人は待ったあとで通り、町の人は引き返す。
	for (const R Role : {R::Traveller, R::Walker})
	{
		FCrowd Tight;
		Tight.Lane = {-54., 54.};
		Tight.Add(Route, 5600., 1., 10., INDEX_NONE, Role);
		FZankaPerson Stands;
		Stands.Role = R::Idle;
		Tight.Add(Stands, nullptr);
		Tight.Run(20.);
		TestTrue(FString::Printf(TEXT("細い道に立つ人 旅人 %d 最小 %.1fcm 着いた所 %.0f 待った %.1f秒"), int32(Role == R::Traveller), Tight.Min, Tight.Travel(0), Tight.Longest),
			Tight.Min >= 50. && Tight.Longest < 5. && (Role == R::Traveller ? Tight.Travel(0) > 6500. : Tight.Travel(0) < 5600.));
	}
	// 道の外にも人が立っている。その人との間を隙間と数えて、道から外れない。
	for (const double Width : {20., 54., 100.})
	{
		FCrowd Outside;
		Outside.Lane = {-Width, Width};
		Outside.Add(Route, 5600., 1., 0.);
		for (const double Side : {0., Width + 200., -Width - 200.})
		{
			FZankaPerson Stands;
			Stands.Role = R::Idle;
			Stands.Position.Y = Side;
			Outside.Add(Stands, nullptr);
		}
		double Out = 0.;
		Outside.Run(12., [&] { Out = FMath::Max(Out, FMath::Abs(Outside.All[0].G.Position.Y)); });
		TestTrue(FString::Printf(TEXT("道から外れない 幅 ±%.0f 左右 %.1fcm 着いた所 %.0f"), Width, Out, Outside.Travel(0)), Out <= Width + .1 && Outside.Travel(0) > 6000.);
	}
	// 二人がまったく同じ所に重なっても、片方が先に行って離れる。
	for (const double Width : {160., 0.})
	{
		FCrowd Same;
		Same.Lane = {-Width, Width};
		for (int32 N = 0; N < 2; ++N) Same.Add(Route, 5600., 1., 0.);
		Same.Run(8.);
		TestTrue(FString::Printf(TEXT("重なった二人が離れる 幅 ±%.0f 着いた所 %.0f %.0f"), Width, Same.Travel(0), Same.Travel(1)),
			FMath::Abs(Same.Travel(0) - Same.Travel(1)) > 60. && FMath::Min(Same.Travel(0), Same.Travel(1)) > 6000.);
	}
	// 走る子どうしが正面から来る。コマが長くなっても、互いに気づく前にすれ違わない。
	for (const double Step : {1. / 60., Dt, FZankaPersonGait::MostSeconds})
	for (double Apart = 400.; Apart < 480.; Apart += 8.)
	{
		FCrowd Kids;
		Kids.Step = Step;
		Kids.Add(Route, 6000. - Apart, 1., 0., INDEX_NONE, R::Child);
		Kids.Add(Route, 6000. + Apart, -1., 0., INDEX_NONE, R::Child);
		Kids.Run(8.);
		TestTrue(FString::Printf(TEXT("走る子どうし コマ %.3f秒 間 %.0f 最小 %.1fcm 着いた所 %.0f %.0f"), Step, Apart, Kids.Min, Kids.Travel(0), Kids.Travel(1)),
			Kids.Min >= 50. && Kids.Travel(0) > 6400. && Kids.Travel(1) < 5600.);
	}
	// 立ち番のすぐ横を、巡回の兵が行き来している。旅人は、立ち番の体を通り抜けない。
	FZankaPersonRoute Beat;
	Beat.Build({FVector(-350., -125., 0.), FVector(350., -125., 0.)});
	for (const double Late : {0., 150., 300., 450., 600.})
	{
		FCrowd Watch;
		FZankaPerson Post;
		Post.Role = R::Post;
		Post.Position = FVector(0., -70., 0.);
		Watch.Add(Post, nullptr);
		Watch.Add(Beat, 350., 1., 0., INDEX_NONE, R::Patrol);
		Watch.Add(Route, 5500. - Late, 1., -80.);
		Watch.Run(30.);
		TestTrue(FString::Printf(TEXT("立ち番と巡回 %.0f 最小 %.1fcm 着いた所 %.0f"), Late, Watch.Min, Watch.Travel(2)),
			Watch.Min >= 45. && Watch.Travel(2) > 6600.);
	}
	// 立っている人のわきを通る途中で、その先に立つ人が見えて来る。向こう側のほうが広くても、わきの人の体を横切らない。
	for (const R Role : {R::Traveller, R::Walker})
	for (const double Near : {-20., 0., 20.})
	for (const double Next : {160., 180., 200.})
	for (const double Far : {-120., -100., 100., 120.})
	{
		FCrowd Two;
		Two.Add(Route, 5400., 1., 0., INDEX_NONE, Role);
		for (const FVector& Spot : {FVector(0., Near, 0.), FVector(Next, Far, 0.)})
		{
			FZankaPerson Stands;
			Stands.Role = R::Idle;
			Stands.Position = Spot;
			Two.Add(Stands, nullptr);
		}
		Two.Run(15.);
		TestTrue(FString::Printf(TEXT("立っている二人のわきを通る 旅人 %d 左右 %.0f 次 %.0f %.0f 最小 %.1fcm 着いた所 %.0f"), int32(Role == R::Traveller), Near, Next, Far, Two.Min, Two.Travel(0)),
			Two.Min >= 50. && Two.Travel(0) > 6500.);
	}
	// 横に離れて並んで歩く二人は、ぶつからないので、前後に並び直さない。
	{
		FCrowd Abreast;
		Abreast.Add(Route, 6000., 1., -60.);
		Abreast.Add(Route, 6030., 1., 60.);
		Abreast.Run(10.);
		const double Lead = Abreast.Travel(1) - Abreast.Travel(0);
		TestTrue(FString::Printf(TEXT("並んだまま歩く 前後 %.1fcm"), Lead), FMath::Abs(Lead - 30.) < 1.);
	}
	const FZankaPerson Walker;
	// 主人公とすれ違う間に、同じ側へよけて立っている人へ追いついても、体を重ねず、過ぎたら追い越す。
	for (const double Late : {0., 60., 120., 180., 240.})
	{
		auto Walks = Start(Walker, Route, 6000.);
		const FZankaNeighbour Stands[] = {{FVector(200., -85., 0.), FVector2D::ZeroVector}};
		FZankaPersonInput In;
		In.Dt = Dt;
		In.Go = FVector2D(-500., 0.);
		In.Hero = FVector2D(700. + Late, 0.);
		double Min = 1.e6;
		for (int32 I = 0; I < 450; ++I)
		{
			In.Time += Dt;
			In.Hero += In.Go * Dt;
			Walks.Advance(Walker, &Route, In, {}, Stands, Flat);
			Min = FMath::Min(Min, FVector::Dist2D(Walks.Position, Stands[0].Position));
		}
		TestTrue(FString::Printf(TEXT("よけた先の人に重ならずに追い越す %.0f 最小 %.1fcm 着いた所 %.0f"), Late, Min, Walks.Position.X),
			Min >= 50. && Walks.Position.X > 400.);
	}
	auto Queue = Start(Walker, Route, 6000.);
	const FZankaNeighbour Stopped[] = {{FVector(200., -70., 0.), FVector2D::ZeroVector, FVector2D::ZeroVector, EZankaTie::SameWay}};
	for (int32 I = 0; I < 300; ++I) Queue.Advance(Walker, &Route, Tick, {}, Stopped, Flat);
	TestTrue(TEXT("同じ道の人が止まっていれば、追い越さずに後ろで待つ。足踏みはしない"),
		FMath::Abs(Queue.Position.X - 125.) < 2. && !Queue.bBlocked && Queue.Clip == C::Look);
	auto Tail = Start(Walker, Route, 6000.);
	for (int32 I = 0; I < 120; ++I)
	{
		const FZankaNeighbour Ahead[] = {{FVector(150. + I * 60. * Dt, -70., 0.), FVector2D(60., 0.), FVector2D(1., 0.)}};
		Tail.Advance(Walker, &Route, Tick, {}, Ahead, Flat);
	}
	TestTrue(TEXT("75cm手前で前の人の速さに合わせる"), FMath::Abs(390. - Tail.Position.X - 75.) < 1.
		&& FMath::Abs(Tail.Velocity.X - 60.) < 1.);
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaPeopleReachTest, "Zanka.People.Reach",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaPeopleReachTest::RunTest(const FString&)
{
	// Y へ寄る。Height は床の高さ、Wall から 20cm の間は体が壁に触れる。
	const auto Go = [](double From, double To, TFunctionRef<double(double)> Height, double Wall = 1.e6)
	{
		// 道筋の高さは、地面より 30cm 高い。
		return FZankaLane::Reaches(FVector(0., From, 30.), FVector(0., To, 30.), [&](const FVector& V, double& Z)
		{
			const double Now = Height(V.Y);
			if (Now < -500.) return false;
			Z = Now;
			return FMath::Abs(V.Y - Wall) >= 20.;
		});
	};
	const auto Level = [](double) { return 0.; };
	TestTrue(TEXT("道筋の高さが地面とずれていても、平らな所へは寄れる"), Go(0., 85., Level) && Go(0., -4., Level));
	TestTrue(TEXT("なだらかな坂の先へは寄れる"), Go(0., 150., [](double Y) { return -.3 * Y; }));
	TestFalse(TEXT("段の先へは寄れない"), Go(0., 85., [](double Y) { return Y > 50. ? -40. : 0.; }));
	TestFalse(TEXT("床の無い所へは寄れない"), Go(0., 85., [](double Y) { return Y > 50. ? -1000. : 0.; }));
	TestFalse(TEXT("床の無い所からは寄れない"), Go(0., 85., [](double Y) { return Y < 10. ? -1000. : 0.; }));
	TestFalse(TEXT("間に垣根があれば、向こう側が空いていても寄れない"), Go(0., 85., Level, 45.));
	TestFalse(TEXT("壁に触れる所へは寄れない"), Go(0., 85., Level, 90.));
	TestTrue(TEXT("壁に触れて立つ人は、離れる向きへ、1 コマの一歩でも寄れる"), Go(0., 85., Level, -5.) && Go(0., 2., Level, -5.));
	TestFalse(TEXT("壁に触れて立つ人は、壁の向きへは寄れない"), Go(0., -2., Level, -5.) || Go(0., -30., Level, -5.));
	TestFalse(TEXT("壁に触れて立つ人は、段の先へは寄れない"), Go(0., 2., [](double Y) { return Y > 15. ? -40. : 0.; }, -5.));
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaPeopleCrossTest, "Zanka.People.Cross",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaPeopleCrossTest::RunTest(const FString&)
{
	using namespace ZankaPeopleTest;
	const auto Route = Straight();
	const auto Cross = [&](double Angle)
	{
		const FVector Way(FVector2D(6000., 0.).GetRotated(Angle), 0.);
		FZankaPersonRoute Other;
		Other.Build({-Way, Way});
		return Other;
	};
	// 道が交わる所へ、少しずつ時刻をずらして二人が着く。どの角度でも、片方だけが待って通る。
	for (double Angle = 20.; Angle < 180.; Angle += 10.)
	{
		const auto Other = Cross(Angle);
		double Min = 1.e6, Longest = 0.;
		int32 Blocked = 0;
		bool Passed = true;
		for (double Late = -240.; Late <= 240.; Late += 15.)
		{
			FCrowd Two;
			Two.Add(Route, 5400., 1., -70.);
			Two.Add(Other, 5400. + Late, 1., -70.);
			Two.Run(16.);
			Min = FMath::Min(Min, Two.Min);
			Longest = FMath::Max(Longest, Two.Longest);
			Blocked += Two.Blocked;
			Passed &= Two.Travel(0) > 6300. && Two.Travel(1) > 6300. + Late;
		}
		TestTrue(FString::Printf(TEXT("交わる道 %.0f度 最小 %.1fcm 立ち止まり %.1f秒 待ちくたびれ %d 通った %d"), Angle, Min, Longest, Blocked, int32(Passed)),
			Min >= 50. && Longest < 2.5 && Blocked == 0 && Passed);
	}
	// 三人が三方から来ても、互いを待ち続けない。
	const auto Left = Cross(55.), Right = Cross(-55.);
	for (double Late = -120.; Late <= 120.; Late += 40.)
	{
		FCrowd Three;
		Three.Add(Route, 5400., 1., 0.);
		Three.Add(Left, 5400. + Late, 1., 0.);
		Three.Add(Right, 5400. - Late, 1., 0.);
		Three.Run(24.);
		TestTrue(FString::Printf(TEXT("三方から %.0f 最小 %.1fcm 立ち止まり %.1f秒"), Late, Three.Min, Three.Longest),
			Three.Min >= 45. && Three.Longest < 6. && Three.Travel(0) > 6300. && Three.Travel(1) > 6300. && Three.Travel(2) > 6300.);
	}
	return true;
}

// 9 枚の地図の人の並びを、主人公なしで歩かせる。データは私有の地図から作るので、無ければ飛ばす。
IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaPeopleTownTest, "Zanka.People.Town",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaPeopleTownTest::RunTest(const FString&)
{
	using namespace ZankaPeopleTest;
	TArray<FString> Files;
	IFileManager::Get().FindFiles(Files, *(FPaths::ProjectContentDir() / TEXT("Zanka/Data/people_*.json")), true, false);
	if (Files.IsEmpty()) AddInfo(TEXT("人のデータが無いので飛ばす"));
	for (const FString& File : Files)
	{
		FZankaPeopleData Data;
		bool bMissing = false;
		if (!TestTrue(File, FZankaPeopleData::Load(FPaths::GetBaseFilename(File).RightChop(7), Data, bMissing))) continue;
		FCrowd Town;
		for (const auto& P : Data.People) Town.Add(P, Data.Path(P), P.Guardian);
		Town.Run(120.);
		for (const FIntPoint& Pair : Town.Overlaps)
			AddError(FString::Printf(TEXT("%s 重なり %s %s"), *File, *Data.People[Pair.X].Id, *Data.People[Pair.Y].Id));
		TestTrue(FString::Printf(TEXT("%s 立ち止まり %.1f秒 震え %.1f"), *File, Town.Longest, Town.Shake()),
			Town.Longest < 10. && Town.Shake() < FZankaShake::Limit);
	}
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaPeopleBendTest, "Zanka.People.Bend",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaPeopleBendTest::RunTest(const FString&)
{
	using namespace ZankaPeopleTest;
	for (double Turn : {90., 15., -90., -15.})
	{
		TArray<FVector> Path{FVector::ZeroVector, FVector(300., 0., 0.)};
		for (int32 N = 1; N <= 6; ++N)
		{
			const double Angle = FMath::Abs(Turn) == 90. ? Turn : Turn * N;
			Path.Add(Path.Last() + FVector(FVector2D(100., 0.).GetRotated(Angle), 0.));
		}
		FZankaPersonRoute Route;
		Route.Build(Path);
		const FZankaPerson P;
		auto G = Start(P, Route, 0.);
		FZankaPersonInput In;
		In.Dt = Dt;
		double Step = 0., Rotation = 0.;
		for (int32 I = 0; I < 450 && G.State.Direction > 0.; ++I)
		{
			const FVector Old = G.Position;
			const double Yaw = G.Yaw;
			G.Advance(P, &Route, In, {}, {}, Flat);
			Step = FMath::Max(Step, FVector::Dist2D(G.Position, Old));
			Rotation = FMath::Max(Rotation, FMath::Abs(FMath::UnwindDegrees(G.Yaw - Yaw)));
		}
		TestTrue(TEXT("左に寄って端に着く"), G.Offset == -70. && G.State.Direction < 0.);
		TestTrue(TEXT("角でも歩幅を保つ"), Step <= 1.6 * P.WalkSpeed() * Dt + .001);
		TestTrue(TEXT("回る速さは毎秒240度まで"), Rotation <= 240. * Dt + .001);
	}
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaPeopleBowTest, "Zanka.People.Bow",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaPeopleBowTest::RunTest(const FString&)
{
	using namespace ZankaPeopleTest;
	const auto Route = Straight();
	// 頭を下げている間の主人公との隔たりと、礼を始めたときに主人公がまだどれだけ手前にいたか。
	struct FMeeting
	{
		// Shortest は、頭を下げていた秒数の、いちばん短かったとき。
		double Least = 1.e6, Began = 1.e6, Shortest = 1.e6, Swung = 0.;
		// 礼を始めた回数と、頭を下げた回数と、頭を下げるところまで見えた会釈の回数。
		int32 Bows = 0, Dips = 0, Shown = 0;
		// 続けて流した礼の、いちばん長い秒数。お参りの人が、自分の番の何秒目から頭を下げ始めたか。
		double Longest = 0., Late = 0.;

		void Add(const FMeeting& One)
		{
			Least = FMath::Min(Least, One.Least);
			Began = FMath::Min(Began, One.Began);
			Shortest = FMath::Min(Shortest, One.Shortest);
			Swung = FMath::Max(Swung, One.Swung);
			Bows += One.Bows;
			Dips += One.Dips;
			Shown += One.Shown;
			Longest = FMath::Max(Longest, One.Longest);
			Late = FMath::Max(Late, One.Late);
		}
	};
	auto Meet = [&](const FZankaPerson& P, FZankaPersonInput In, double Seconds, TFunctionRef<void(const FZankaPersonGait&, FZankaPersonInput&)> Steer)
	{
		FMeeting Out;
		const FZankaPersonRoute* Way = P.Role == R::Walker ? &Route : nullptr;
		FZankaPersonGait G;
		if (Way) G = Start(P, Route, 6000.);
		else G.Reset(P, nullptr);
		In.Dt = 1. / 60.;
		double First = 0., Down = 0.;
		bool bGreeting = false;
		for (const double End = In.Time + Seconds; In.Time < End; In.Time += In.Dt)
		{
			Steer(G, In);
			In.Hero += In.Go * In.Dt;
			G.Advance(P, Way, In, {}, {}, Flat);
			if (G.State.bGreeted)
			{
				++Out.Bows;
				Out.Began = FMath::Min(Out.Began, (FVector2D(G.Position) - In.Hero) | In.Go.GetSafeNormal());
				bGreeting = true;
			}
			bGreeting &= G.State.Reacting > 0.;
			Out.Longest = FMath::Max(Out.Longest, G.Bowed);
			if (P.Role == R::Worshipper && G.State.Reacting <= 0. && G.Clip == C::Bow && G.Bowed <= In.Dt)
				Out.Late = FMath::Max(Out.Late, FMath::Fmod(In.Time + P.Phase, 18.));
			if (G.Nod <= 5.)
			{
				if (Down > 0.) Out.Shortest = FMath::Min(Out.Shortest, Down);
				Down = 0.;
				continue;
			}
			if (Down == 0.)
			{
				First = G.Yaw;
				++Out.Dips;
				Out.Shown += bGreeting;
				bGreeting = false;
			}
			Down += In.Dt;
			Out.Least = FMath::Min(Out.Least, G.NodRoom(In.Hero));
			Out.Swung = FMath::Max(Out.Swung, FMath::Abs(FMath::UnwindDegrees(G.Yaw - First)));
		}
		return Out;
	};
	// 道の前から来る主人公には、すれ違う前に礼をし終える。頭を下げたまま、横を通る主人公のほうへ振り向かない。
	// 礼の途中で主人公の道が少し曲がっても、よけ直さずに礼を終える。
	for (const R Role : {R::Walker, R::Chat, R::Idle, R::Shore})
	for (const double Speed : {150., 500.})
	for (const double Bend : {-3., 0., 3.})
	{
		FMeeting All;
		for (double Miss = -140.; Miss <= 140.; Miss += 10.)
		{
			FZankaPerson P;
			P.Role = Role;
			FZankaPersonInput In;
			In.Go = FVector2D(-Speed, 0.);
			In.Hero = FVector2D(900., Miss);
			All.Add(Meet(P, In, 12., [&, Bent = false](const FZankaPersonGait& G, FZankaPersonInput& Now) mutable
			{
				if (Bent || G.Bowed < .5) return;
				Bent = true;
				Now.Go = Now.Go.GetRotated(Bend);
			}));
		}
		TestTrue(FString::Printf(TEXT("すれ違う前に礼をする 役 %d 速さ %.0f 曲がり %.0f 礼 %d 頭を下げた回数 %d 手前 %.0fcm 頭と %.1fcm 下げた秒 %.2f 振り向き %.1f度"),
			int32(Role), Speed, Bend, All.Bows, All.Dips, All.Began, All.Least, All.Shortest, All.Swung),
			All.Bows == 29 && All.Dips == 29 && All.Began > 180. && All.Least >= (Bend == 0. ? 45. : 40.) && All.Shortest > 1. && All.Swung < 1.);
	}
	// いろいろな向きから、いろいろな速さで通る。途中で曲がったり、寄って来たりしても、下げた頭が主人公に触れない。
	// まっすぐ通る主人公には、始めた礼を途中でやめない。よけ直したあとに、もう一度頭を下げることもない。お参りの人は、自分の番でも頭を下げる。
	for (const R Role : {R::Walker, R::Chat, R::Idle, R::Shore, R::Worshipper})
	for (const bool Bends : {false, true})
	{
		FMeeting All;
		for (int32 Seed = 1; Seed <= 400; ++Seed)
		{
			FRandomStream Dice(Seed);
			FZankaPerson P;
			P.Role = Role;
			P.Yaw = Dice.FRandRange(-180., 180.);
			P.Phase = Dice.FRandRange(0., 18.);
			P.Scale = Dice.FRandRange(.8, 1.08);
			FZankaPersonInput In;
			In.bGreet = Role != R::Worshipper || Seed % 2;
			const double Yaw = Dice.FRandRange(-180., 180.), Speed = Dice.FRand() < .5 ? 150. : 500.;
			const FVector2D Way = FVector2D(1., 0.).GetRotated(Yaw);
			In.Go = Way * Speed;
			In.Hero = Way * Dice.FRandRange(-900., -300.) + Way.GetRotated(90.) * Dice.FRandRange(-160., 160.);
			double Turn = 0., Next = 0.;
			All.Add(Meet(P, In, 12., [&](const FZankaPersonGait& G, FZankaPersonInput& Now)
			{
				if (!Bends) return;
				if (Now.Time >= Next)
				{
					Next = Now.Time + Dice.FRandRange(.2, 1.);
					const FVector2D To = FVector2D(G.Position) - Now.Hero;
					// 半分は、人のほうへ向き直る。
					Turn = Dice.FRand() < .5 ? FMath::RadiansToDegrees(FMath::Atan2(Now.Go ^ To, Now.Go | To)) : Dice.FRandRange(-120., 120.);
				}
				// 主人公が曲がれる速さの上限。
				const double Most = (Speed < 300. ? 540. : 240.) * Now.Dt, Part = FMath::Clamp(Turn, -Most, Most);
				Now.Go = Now.Go.GetRotated(Part);
				Turn -= Part;
			}));
		}
		TestTrue(FString::Printf(TEXT("下げた頭が主人公に触れない 役 %d 曲がる %d 礼 %d 見えた会釈 %d 頭を下げた回数 %d 頭と %.1fcm 下げた秒 %.2f"),
			int32(Role), int32(Bends), All.Bows, All.Shown, All.Dips, All.Least, All.Shortest),
			All.Bows > 100 && All.Least >= (Bends ? 30. : 40.) && (Bends || All.Shown >= .99 * All.Bows)
				&& (Role == R::Worshipper ? All.Dips > All.Bows : All.Dips <= All.Bows && (Bends || All.Shortest > 1.)));
		TestTrue(FString::Printf(TEXT("礼は始めからひと回りだけ見せる 役 %d 曲がる %d 流した秒 %.2f お参りの番の %.2f 秒目から"), int32(Role), int32(Bends), All.Longest, All.Late),
			All.Longest < FZankaBow::Cycle + .05 && All.Late < .05);
	}
	// お参りの人のそばを、主人公が当たらない所で通る。会釈とお参りが重なっても、頭を下げかけてやめない。
	FMeeting Prays;
	for (int32 Seed = 1; Seed <= 400; ++Seed)
	{
		FRandomStream Dice(Seed);
		FZankaPerson P;
		P.Role = R::Worshipper;
		P.Phase = Dice.FRandRange(0., 18.);
		FZankaPersonInput In;
		In.Go = FVector2D(-150., 0.);
		In.Hero = FVector2D(Dice.FRandRange(300., 900.), Dice.FRandRange(160., 400.));
		Prays.Add(Meet(P, In, 30., [](const FZankaPersonGait&, FZankaPersonInput&) {}));
	}
	TestTrue(FString::Printf(TEXT("お参りの礼を途中で切らない 礼 %d 頭を下げた回数 %d 下げた秒 %.2f 振り向き %.1f度"), Prays.Bows, Prays.Dips, Prays.Shortest, Prays.Swung),
		Prays.Bows > 300 && Prays.Dips > Prays.Bows && Prays.Shortest > 1. && Prays.Swung < 10.);
	// すぐ前に立ち止まった主人公には礼をしない。離れて行くときに礼をする。
	for (double Away = 70.; Away <= 100.; Away += 10.)
	{
		FZankaPerson P;
		P.Role = R::Chat;
		FZankaPersonInput In;
		In.Hero = FVector2D(Away, 0.);
		const FMeeting Stays = Meet(P, In, 3., [](const FZankaPersonGait&, FZankaPersonInput&) {});
		const FMeeting Leaves = Meet(P, In, 8., [](const FZankaPersonGait&, FZankaPersonInput& Now) { if (Now.Time >= 3.) Now.Go = FVector2D(150., 0.); });
		TestTrue(FString::Printf(TEXT("すぐ前に立つ主人公 %.0fcm 礼 %d 離れるときに頭を下げた回数 %d 頭と %.1fcm"), Away, Stays.Bows, Leaves.Dips, Leaves.Least),
			Stays.Bows == 0 && Leaves.Dips == 1 && Leaves.Least >= 45. && Leaves.Shortest > 1.);
	}
	// 礼を始めたところへ、主人公が半歩寄って止まる。頭を下げる前にやめ、離れるときに改めて礼をする。
	FZankaPerson Waits;
	Waits.Role = R::Idle;
	FZankaPersonInput Steps;
	Steps.Hero = FVector2D(110., 0.);
	const FMeeting Again = Meet(Waits, Steps, 8., [](const FZankaPersonGait&, FZankaPersonInput& Now)
	{
		Now.Go = FVector2D(Now.Time < .2 ? 0. : Now.Time < .5 ? -60. : Now.Time < 3. ? 0. : 150., 0.);
	});
	TestTrue(FString::Printf(TEXT("やめた礼をやり直す 礼 %d 頭を下げた回数 %d 頭と %.1fcm"), Again.Bows, Again.Dips, Again.Least),
		Again.Bows == 2 && Again.Dips == 1 && Again.Least >= 45. && Again.Shortest > 1.);
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaPeopleHeroTest, "Zanka.People.Hero",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaPeopleHeroTest::RunTest(const FString&)
{
	using namespace ZankaPeopleTest;
	const auto Route = Straight();
	const FZankaPerson P;
	for (const double Speed : {150., 500.})
	for (const double Yaw : {0., 90., 180.})
	for (const bool Wide : {true, false})
	{
		auto G = Start(P, Route, 6000.);
		FZankaPersonInput In;
		In.Dt = Dt;
		In.bGreet = false;
		In.Go = FVector2D(Speed, 0.).GetRotated(Yaw);
		// 横からのときは、歩く人の2秒先で交わる。
		In.Hero = FVector2D(G.Position) - In.Go * 2.;
		if (Yaw == 90.) In.Hero.X += 2. * P.WalkSpeed();
		double Min = 1.e6;
		bool Passed = false;
		for (int32 I = 1; I <= 450; ++I)
		{
			In.Time = Dt * I;
			In.Hero += In.Go * Dt;
			G.Advance(P, &Route, In, {}, {}, [&](const FVector& Spot) { return Wide || FMath::Abs(Spot.Y + 70.) < 20.; });
			Min = FMath::Min(Min, FVector2D::Distance(FVector2D(G.Position), In.Hero));
			if (((In.Hero - FVector2D(G.Position)) | In.Go) > Speed * 180.) { Passed = true; break; }
		}
		TestTrue(TEXT("主人公が通り過ぎた"), Passed);
		TestTrue(FString::Printf(TEXT("速さ %.0f 向き %.0f 広場 %d 最小 %.1fcm"), Speed, Yaw, int32(Wide), Min),
			Min >= (Wide ? 80. : 55. - .001));
	}
	auto G = Start(P, Route, 6000.);
	FZankaPersonInput In;
	In.Dt = Dt;
	In.Hero = FVector2D(240., -70.);
	In.Go = FVector2D(-500., 0.);
	G.Advance(P, &Route, In, {}, {}, Flat);
	TestTrue(TEXT("進路上では礼を始めずに歩いてよける"), !G.State.bGreeted && !G.Aside.Shift.IsZero() && G.Clip == C::Walk);
	In.Go = FVector2D::ZeroVector;
	G.Advance(P, &Route, In, {}, {}, Flat);
	TestFalse(TEXT("よけている間も礼を始めない"), G.State.bGreeted);
	In.Hero = FVector2D(240., 100.);
	for (int32 I = 0; I < 30; ++I) G.Advance(P, &Route, In, {}, {}, Flat);
	TestTrue(TEXT("戻ってから礼をする。礼による横移動はない"), G.Clip == C::Bow && G.State.Retreat.IsZero());
	// 主人公が前から来る。道をあけ終えたらその場で礼をし、礼が済むまで元の所へ戻らない。
	// 済んだら、横すべりせずに、歩きながら元の側へ戻る。
	for (const double Speed : {150., 500.})
	{
		G = Start(P, Route, 6000.);
		In.Go = FVector2D(-Speed, 0.);
		In.Hero = FVector2D(700., -70.);
		In.Time += 60.;
		double Bowed = 0., Drift = 0., Slide = 0.;
		FVector2D Stood = FVector2D::ZeroVector;
		for (int32 I = 0; I < 600; ++I)
		{
			In.Time += Dt;
			In.Hero += In.Go * Dt;
			G.Advance(P, &Route, In, {}, {}, Flat);
			if (In.Hero.X < G.Position.X - 700.) Slide = FMath::Max(Slide, FMath::Abs(G.Velocity.Y));
			if (G.Clip != C::Bow) continue;
			if (Bowed == 0.) Stood = FVector2D(G.Position);
			Bowed += Dt;
			Drift = FMath::Max(Drift, FVector2D::Distance(Stood, FVector2D(G.Position)));
		}
		TestTrue(FString::Printf(TEXT("よけた所で礼をし終える 速さ %.0f %.1f秒 ずれ %.0fcm 戻る速さ %.0f"), Speed, Bowed, Drift, Slide),
			Bowed > 2.4 && Drift < 5. && Slide > 10. && Slide <= 60.1 && FMath::Abs(G.Position.Y + 70.) < 1.);
	}
	// 道を歩かない人も、礼が済むまでは、よけた所から動かない。済んだら元の所へ戻る。
	for (const double Speed : {150., 500.})
	{
		FZankaPerson Talks;
		Talks.Role = R::Chat;
		G.Reset(Talks, nullptr);
		In.Go = FVector2D(-Speed, 0.);
		In.Hero = FVector2D(700., 20.);
		In.Time += 60.;
		double Bowed = 0., Drift = 0.;
		FVector2D Stood = FVector2D::ZeroVector;
		for (int32 I = 0; I < 600; ++I)
		{
			In.Time += Dt;
			In.Hero += In.Go * Dt;
			G.Advance(Talks, nullptr, In, {}, {}, Flat);
			if (G.Clip != C::Bow) continue;
			if (Bowed == 0.) Stood = FVector2D(G.Position);
			Bowed += Dt;
			Drift = FMath::Max(Drift, FVector2D::Distance(Stood, FVector2D(G.Position)));
		}
		TestTrue(FString::Printf(TEXT("立ち話の人が、よけた所で礼をし終える 速さ %.0f %.1f秒 ずれ %.0fcm 戻った所 %.0fcm"), Speed, Bowed, Drift, G.Position.Size2D()),
			Bowed > 2.4 && Drift < 5. && Stood.Size() > 50. && G.Position.Size2D() < 1.);
	}
	// よけた所で礼をしている人の背中のすぐ後ろを、主人公が通る。礼の途中でも、体に触れるなら動く。
	{
		FZankaPerson Talks;
		Talks.Role = R::Chat;
		FZankaPersonGait Bows;
		Bows.Reset(Talks, nullptr);
		Bows.Aside.Shift = FVector2D(0., 95.);
		Bows.Position = FVector(0., 95., 0.);
		Bows.BowYaw = -90.;
		Bows.State.Reacting = 2.;
		In.Time += 60.;
		Bows.State.LastBow = In.Time;
		In.Go = FVector2D(150., 0.);
		double Room = 1.e6, Down = 0.;
		for (In.Hero = FVector2D(-100., 145.); In.Hero.X < 100.; In.Hero += In.Go * Dt)
		{
			In.Time += Dt;
			Bows.Advance(Talks, nullptr, In, {}, {}, Flat);
			const double D = FVector2D::Distance(FVector2D(Bows.Position), In.Hero);
			Room = FMath::Min(Room, D);
			if (D < 60. && Bows.Clip == C::Bow) Down += Dt;
		}
		TestTrue(FString::Printf(TEXT("礼の途中でも、触れるなら動く %.1fcm そばで礼をしていた %.2f秒"), Room, Down), Room >= 55. - .001 && Down > 0.);
	}
	// 主人公が、曲がる・急に向きを変える・止まる、をまぜて人のまわりを走り回る。コマの長さが変わっても、体は重ならない。
	for (const R Role : {R::Walker, R::Traveller, R::Patrol, R::Chat})
	{
		double Closest = 1.e6;
		for (int32 Seed = 1; Seed <= 60; ++Seed)
		{
			FRandomStream Dice(Seed);
			FZankaPersonRoute Beat;
			Beat.Build({FVector(-300., 0., 0.), FVector(300., 0., 0.)});
			FZankaPerson One;
			One.Role = Role;
			One.Speed = Role == R::Patrol ? 100. : 90.;
			const FZankaPersonRoute* Way = Role == R::Chat ? nullptr : &Beat;
			FZankaPersonGait Walks;
			Walks.Reset(One, Way);
			FZankaPersonInput Runs;
			Runs.Hero = FVector2D(-300., 200.);
			double Yaw = 0., Turn = 0., Speed = 500.;
			for (int32 I = 0; I < 600; ++I)
			{
				Runs.Dt = Dice.FRand() < .1 ? .4 : Dice.FRandRange(1. / 60., 1. / 20.);
				Runs.Time += Runs.Dt;
				const FVector2D To = FVector2D(Walks.Position) - Runs.Hero;
				if (I % 10 == 0)
				{
					Turn = Dice.FRandRange(-240., 240.);
					Speed = Dice.FRand() < .25 ? 0. : Dice.FRandRange(100., 500.);
					if (To.Size() > 300.) Yaw = FMath::RadiansToDegrees(FMath::Atan2(To.Y, To.X));
				}
				Yaw += Turn * Runs.Dt;
				Runs.Go = FVector2D(Speed, 0.).GetRotated(Yaw);
				Runs.Hero += Runs.Go * Runs.Dt;
				Walks.Advance(One, Way, Runs, {}, {}, Flat);
				Closest = FMath::Min(Closest, FVector2D::Distance(FVector2D(Walks.Position), Runs.Hero));
			}
		}
		TestTrue(FString::Printf(TEXT("主人公が走り回っても重ならない 役 %d 最小 %.1fcm"), int32(Role), Closest), Closest >= 55. - .001);
	}
	// 立ち話の人たちや立ち番の間を、主人公が走り回る。押された人どうしが重なり続けたり震えたりするのは、まれにする。
	const FVector2D Spots[] = {FVector2D(0., 0.), FVector2D(0., 1.), FVector2D(.8, .5)};
	for (const bool Guarded : {false, true})
	{
		double Closest = 1.e6;
		int32 Overlaps = 0, Shakes = 0;
		for (int32 Seed = 1; Seed <= 100; ++Seed)
		{
			FRandomStream Dice(Seed);
			FCrowd Group;
			Group.Step = 1. / 60.;
			const double Between = Dice.FRandRange(60., 120.);
			for (int32 I = 0; I < (Guarded ? 2 : 3); ++I)
			{
				FZankaPerson One;
				One.Role = Guarded && I == 1 ? R::Post : R::Chat;
				One.Position = FVector(Spots[I] * Between, 0.);
				Group.Add(One, nullptr);
			}
			Group.In.Hero = FVector2D(-300., 200.);
			double Yaw = 0., Turn = 0., Speed = 500.;
			int32 Frame = 0;
			Group.Run(25., [&]
			{
				// 立ち番は動かない。当たりが主人公を止めるので、ここでは測らない。
				for (const auto& One : Group.All)
					if (One.P.Role == R::Chat && Frame > 5) Closest = FMath::Min(Closest, FVector2D::Distance(FVector2D(One.G.Position), Group.In.Hero));
				if (Frame++ % 20 == 0)
				{
					Turn = Dice.FRandRange(-240., 240.);
					Speed = Dice.FRand() < .35 ? 0. : Dice.FRandRange(100., 500.);
					if (Group.In.Hero.Size() > 250.) Yaw = FMath::RadiansToDegrees(FMath::Atan2(-Group.In.Hero.Y, -Group.In.Hero.X));
				}
				Yaw += Turn * Group.Step;
				Group.In.Go = FVector2D(Speed, 0.).GetRotated(Yaw);
				Group.In.Hero += Group.In.Go * Group.Step;
			});
			Overlaps += !Group.Overlaps.IsEmpty();
			Shakes += Group.Shake() > FZankaShake::Limit;
		}
		TestTrue(FString::Printf(TEXT("人の間を走り回る 立ち番 %d 主人公と %.1fcm 100 回のうち 重なり %d 震え %d"), int32(Guarded), Closest, Overlaps, Shakes),
			Closest >= 55. - .001 && Overlaps <= 4 && Shakes <= 3);
	}
	// 立ち話の二人が、主人公の通り道に並んでいる。同じ側へよけても重ならない。
	for (const double Wall : {-1.e6, -20.})
	for (const double Speed : {300., 500.})
	for (const double First : {5., 10.})
	for (const double Between : {60., 90., 100.})
	{
		FCrowd Pair;
		Pair.Wall = Wall;
		for (const double Side : {First, First + Between})
		{
			FZankaPerson Talks;
			Talks.Role = R::Chat;
			Talks.Position = FVector(0., Side, 0.);
			Pair.Add(Talks, nullptr);
		}
		Pair.In.Go = FVector2D(Speed, 0.);
		Pair.In.Hero = FVector2D(-900., 0.);
		double Hero = 1.e6;
		Pair.Run(8., [&]
		{
			Pair.In.Hero += Pair.In.Go * Dt;
			for (const auto& One : Pair.All) Hero = FMath::Min(Hero, FVector2D::Distance(FVector2D(One.G.Position), Pair.In.Hero));
		});
		TestTrue(FString::Printf(TEXT("並んだ二人が同じ側へよける 壁 %d 速さ %.0f 一人目 %.0f 間 %.0f 二人の間 %.1fcm 主人公と %.1fcm"), int32(Wall > -100.), Speed, First, Between, Pair.Min, Hero),
			Pair.Min >= 50. && Hero >= 80.);
	}
	// 主人公が過ぎて、よけた人が元の所へ戻る。そこを歩く人が通るなら、手前で待つ。体を通り抜けず、震えない。
	for (const double Speed : {150., 300., 500.})
	for (const double Sign : {-1., 1.})
	{
		double Two = 1.e6, Hero = 1.e6, Shake = 0.;
		for (double Late = 100.; Late <= 1000.; Late += 50.)
		{
			FCrowd Back;
			FZankaPerson Idle;
			Idle.Role = R::Idle;
			Back.Add(Idle, nullptr);
			Back.Add(Route, 6000. - Sign * Late, Sign, 70.);
			Back.In.Go = FVector2D(Speed, 0.);
			Back.In.Hero = FVector2D(-600., -10.);
			// 歩く人の出だしが、主人公のすぐそばになる並びは除く。
			if (FVector2D::Distance(FVector2D(Back.All[1].G.Position), Back.In.Hero) < 150.) continue;
			Back.Run(16., [&]
			{
				Back.In.Hero += Back.In.Go * Dt;
				for (const auto& One : Back.All) Hero = FMath::Min(Hero, FVector2D::Distance(FVector2D(One.G.Position), Back.In.Hero));
			});
			Two = FMath::Min(Two, Back.Min);
			Shake = FMath::Max(Shake, Back.Shake());
		}
		TestTrue(FString::Printf(TEXT("戻る所を歩く人が通る 速さ %.0f 向き %.0f 二人の間 %.1fcm 主人公と %.1fcm 震え %.1f"), Speed, Sign, Two, Hero, Shake),
			Two >= 50. && Hero >= 80. && Shake < 4.);
	}
	// 近いほうの側に立ち番がいる。立ち番はよけないので、反対側へよける。
	for (const double Side : {70., 85., 100., 115., 130.})
	{
		FCrowd Pair;
		for (const R Role : {R::Chat, R::Post})
		{
			FZankaPerson One;
			One.Role = Role;
			One.Position = FVector(0., Role == R::Post ? Side : 10., 0.);
			Pair.Add(One, nullptr);
		}
		Pair.In.Go = FVector2D(300., 0.);
		Pair.In.Hero = FVector2D(-900., 0.);
		double Hero = 1.e6;
		Pair.Run(8., [&]
		{
			Pair.In.Hero += Pair.In.Go * Dt;
			Hero = FMath::Min(Hero, FVector2D::Distance(FVector2D(Pair.All[0].G.Position), Pair.In.Hero));
		});
		TestTrue(FString::Printf(TEXT("立ち番のいる側へはよけない %.0f 二人の間 %.1fcm 主人公と %.1fcm"), Side, Pair.Min, Hero), Pair.Min >= 55. && Hero >= 80.);
	}
	// 立ち番どうしの間に座る人。よける先が、どちらの側も立ち番でふさがっている。立ち番の体を通り抜けない。
	{
		FCrowd Row;
		for (const double Side : {5., 180., 80.})
		{
			FZankaPerson One;
			One.Role = Side == 80. ? R::Sitter : R::Post;
			One.Position = FVector(0., Side, 0.);
			Row.Add(One, nullptr);
		}
		Row.In.Go = FVector2D(150., 0.);
		Row.In.Hero = FVector2D(-600., 0.);
		Row.Run(8., [&]
		{
			if (Row.In.Hero.X >= -60.) Row.In.Go = FVector2D::ZeroVector;
			Row.In.Hero += Row.In.Go * Dt;
		});
		TestTrue(FString::Printf(TEXT("立ち番の体を通り抜けない %.1fcm"), Row.Min), Row.Min >= 55.);
	}
	// 主人公が、立ち話の二人のそばで立ち止まる。二人が同じ所へ寄って重ならない。
	// 遠くから来るなら、内側の人が下がるぶんだけ外側の人も先に下がり、二人の間は 60cm より詰まらない。
	for (const double Wall : {-1.e6, -20.})
	for (const double Far : {450., 900.})
	for (const double Between : {60., 70., 90., 110., 130.})
	for (double Side = FMath::Max(Wall + 20., -Between); Side <= 20.; Side += 10.)
	{
		FCrowd Pair;
		Pair.Wall = Wall;
		for (const double At : {Side, Side + Between})
		{
			FZankaPerson Talks;
			Talks.Role = R::Chat;
			Talks.Position = FVector(0., At, 0.);
			Pair.Add(Talks, nullptr);
		}
		Pair.In.Go = FVector2D(150., 0.);
		Pair.In.Hero = FVector2D(-Far, 0.);
		double Hero = 1.e6;
		Pair.Run(Far / 150. + 5., [&]
		{
			for (const auto& One : Pair.All) Hero = FMath::Min(Hero, FVector2D::Distance(FVector2D(One.G.Position), Pair.In.Hero));
			if (Pair.In.Hero.X >= 0.) Pair.In.Go = FVector2D::ZeroVector;
			Pair.In.Hero += Pair.In.Go * Dt;
		});
		TestTrue(FString::Printf(TEXT("二人のそばで立ち止まる 壁 %d 出だし %.0f 間 %.0f 左右 %.0f 二人の間 %.1fcm 主人公と %.1fcm 震え %.1f"), int32(Wall > -100.), Far, Between, Side, Pair.Min, Hero, Pair.Shake()),
			Pair.Min >= (Far > 500. ? 59. : 50.) && Hero >= 55. - .001 && Pair.Shake() < 4.);
	}
	// 前の人のすぐ後ろを歩く人のそばで、主人公が横へ曲がる。追い越してからでも、真横から来ても、震えず、前の人に重ならない。
	for (const double Speed : {150., 500.})
	for (const double Turn : {90., -90.})
	for (const bool Overtakes : {true, false})
	{
		double Two = 1.e6, Hero = 1.e6, Pushed = 0., Shake = 0.;
		for (const double Apart : {70., 85., 120.})
		for (double At = -80.; At <= 80.; At += 10.)
		{
			FCrowd Line;
			Line.Add(Route, 6000., 1., 40.);
			Line.Add(Route, 6000. + Apart, 1., -18.);
			const FVector2D Along(Speed, 0.), Across = Along.GetRotated(Turn);
			Line.In.Go = Overtakes ? Along : Across;
			Line.In.Hero = Overtakes ? FVector2D(-2.5 * (Speed - 90.), 40.) : FVector2D(180. + At, 40.) - Across * 2.;
			Line.Run(8., [&]
			{
				const FVector Walker = Line.All[0].G.Position;
				Hero = FMath::Min(Hero, FVector2D::Distance(FVector2D(Walker), Line.In.Hero));
				if (Line.In.Hero.X > Walker.X + At) Line.In.Go = Across;
				Line.In.Hero += Line.In.Go * Dt;
				if (Line.In.Hero.Y * Across.Y > 150. * Speed) Pushed = FMath::Max(Pushed, Line.All[0].G.Velocity.Size());
			});
			Shake = FMath::Max(Shake, Line.Shake());
			Two = FMath::Min(Two, Line.Min);
		}
		TestTrue(FString::Printf(TEXT("列のそばで曲がる 速さ %.0f 向き %.0f 追い越し %d 震え %.1f 前の人と %.1fcm 主人公と %.1fcm 去ったあとの速さ %.0f"),
			Speed, Turn, int32(Overtakes), Shake, Two, Hero, Pushed), Shake < 4. && Two >= 45. && Hero >= 55. - .001 && Pushed > 0. && Pushed < 250.);
	}
	// 歩く主人公が、旅人を後ろから追い越す。速さの差は、動いているとみなす境目と同じなので、主人公の速さがわずかに揺れるだけでも、答えが入れ替わりやすい。
	for (double Side = -80.; Side <= 80.; Side += 40.)
	{
		FCrowd One;
		One.Add(Route, 6000., 1., 0.);
		One.In.Hero = FVector2D(-300., Side);
		double Swing = .5, Hero = 1.e6;
		One.Run(12., [&]
		{
			Swing = -Swing;
			One.In.Go = FVector2D(150. + Swing, 0.);
			One.In.Hero += One.In.Go * Dt;
			Hero = FMath::Min(Hero, FVector2D::Distance(FVector2D(One.All[0].G.Position), One.In.Hero));
		});
		TestTrue(FString::Printf(TEXT("歩く主人公に追い越される 左右 %.0f 震え %.1f 主人公と %.1fcm"), Side, One.Shake(), Hero), One.Shake() < 4. && Hero >= 80.);
	}
	// 逃げ場の狭い所で、目の前まで走って来られる。行ける所まで寄る途中でも、主人公の体に触れる所は選ばない。
	{
		FZankaPerson Idle;
		Idle.Role = R::Idle;
		Idle.Position = FVector(40., 38., 0.);
		FZankaPersonGait Cornered;
		Cornered.Reset(Idle, nullptr);
		FZankaPersonInput Rush;
		Rush.Dt = .1;
		Rush.Hero = FVector2D::ZeroVector;
		Rush.Go = FVector2D(500., 0.);
		Cornered.Advance(Idle, nullptr, Rush, {}, {}, [](const FVector& V) { return V.X <= 48. && V.Y <= 38.5; });
		const double Room = Cornered.Position.Size2D();
		TestTrue(FString::Printf(TEXT("寄る途中で主人公の体に触れない %.1fcm"), Room), Room >= FZankaStepAside::BodyCm - .01);
	}
	// 主人公が、立ち番の体に沿って回り込む。間に居合わせた見張りは、寄り切った所で震えない。
	// 主人公は立ち番から 94cm、見張りは主人公から 55cm なので、押し込まれても 39cm ほどで済む。
	for (const double Speed : {150., 240., 400.})
	for (double Side = 110.; Side <= 160.; Side += 10.)
	{
		double Shake = 0., Least = 1.e6;
		int32 Runs = 0, Overlaps = 0;
		for (double Ahead = -30.; Ahead <= 60.; Ahead += 15.)
		for (double From = -170.; From <= -110.; From += 10.)
		{
			FCrowd Pair;
			Pair.Add(Route, 6000., 1., 0., INDEX_NONE, R::Patrol);
			FZankaPerson Stands;
			Stands.Role = R::Post;
			Stands.Position = Pair.All[0].G.Position + FVector(Ahead, Side, 0.);
			Pair.Add(Stands, nullptr);
			Pair.Step = 1. / 60.;
			const FVector2D Post(Stands.Position), Arm(94., 0.);
			double Angle = From;
			Pair.In.Hero = Post + Arm.GetRotated(Angle);
			if (FVector2D::Distance(Pair.In.Hero, FVector2D(Pair.All[0].G.Position)) < FZankaStepAside::GapCm) continue;
			Pair.Run(4., [&]
			{
				const FVector2D Old = Pair.In.Hero;
				Angle += FMath::RadiansToDegrees(Speed * Pair.Step / Arm.X);
				if (Angle < 20.) Pair.In.Hero = Post + Arm.GetRotated(Angle);
				else Pair.In.Hero += Pair.In.Go * Pair.Step;
				Pair.In.Go = (Pair.In.Hero - Old) / Pair.Step;
			});
			Shake = FMath::Max(Shake, Pair.Shake());
			Least = FMath::Min(Least, Pair.Min);
			Overlaps += Pair.Overlaps.Num();
			++Runs;
		}
		TestTrue(FString::Printf(TEXT("立ち番に沿って回り込まれる 速さ %.0f 立ち番 %.0f %d 通り 震え %.1f 重なり %d 立ち番と %.1fcm"), Speed, Side, Runs, Shake, Overlaps, Least),
			Runs > 0 && Shake < FZankaShake::Limit && Overlaps == 0 && Least >= 30.);
	}
	// 主人公が道の途中に立ち止まっている。向かって来る人は、手前から空いている側を選んで通り過ぎる。
	for (const R Role : {R::Traveller, R::Walker})
	for (double Side = -120.; Side <= 120.; Side += 20.)
	{
		FCrowd One;
		One.In.bGreet = false;
		One.In.Hero = FVector2D(0., Side);
		One.Add(Route, 5300., 1., 10., INDEX_NONE, Role);
		double Hero = 1.e6;
		One.Run(15., [&] { Hero = FMath::Min(Hero, FVector2D::Distance(FVector2D(One.All[0].G.Position), One.In.Hero)); });
		TestTrue(FString::Printf(TEXT("立ち止まった主人公のわきを通る 旅人 %d 左右 %.0f 最小 %.1fcm 震え %.1f 着いた所 %.0f 立ち止まり %.1f秒"),
			int32(Role == R::Traveller), Side, Hero, One.Shake(), One.Travel(0), One.Longest),
			Hero >= 80. && One.Shake() < 4. && One.Travel(0) > 6400. && One.Longest < 2.);
	}
	// 立ち止まった主人公のすぐ横に、兵が立っている。間が狭ければ無理に通らず、反対側へ回る。
	for (double Room = 115.; Room <= 175.; Room += 10.)
	for (const double Side : {-1., 1.})
	{
		FCrowd One;
		One.In.bGreet = false;
		One.In.Hero = FVector2D::ZeroVector;
		FZankaPerson Guard;
		Guard.Role = R::Post;
		Guard.Position = FVector(0., Side * Room, 0.);
		One.Add(Guard, nullptr);
		One.Add(Route, 5300., 1., Side * 60.);
		double Hero = 1.e6;
		One.Run(15., [&] { Hero = FMath::Min(Hero, FVector2D::Distance(FVector2D(One.All[1].G.Position), One.In.Hero)); });
		TestTrue(FString::Printf(TEXT("主人公と兵の間 %.0f 側 %.0f 兵と %.1fcm 主人公と %.1fcm 震え %.1f 着いた所 %.0f"), Room, Side, One.Min, Hero, One.Shake(), One.Travel(1)),
			One.Min >= 84. && Hero >= 80. && One.Shake() < 4. && One.Travel(1) > 6400.);
	}
	// 道の片側に兵が並び、真ん中に主人公が立ちふさがる。親子も続く人も、空いている側を通る（府中で、子が兵の体を通り抜けた）。
	for (double Late = 0.; Late <= 200.; Late += 40.)
	{
		FCrowd Post;
		Post.In.Hero = FVector2D::ZeroVector;
		for (const FVector& Spot : {FVector(38., 38., 0.), FVector(31., 120., 0.), FVector(-43., 155., 0.)})
		{
			FZankaPerson Guard;
			Guard.Role = R::Post;
			Guard.Position = Spot;
			Post.Add(Guard, nullptr);
		}
		Post.Add(Route, 5400. - Late, 1., -50.);
		Post.Add(Route, 5415. - Late, 1., 10., 3);
		Post.Add(Route, 5243. - Late, 1., -61.);
		double Hero = 1.e6;
		Post.Min = 1.e6;
		Post.Run(20., [&] { for (int32 I = 3; I < 6; ++I) Hero = FMath::Min(Hero, FVector2D::Distance(FVector2D(Post.All[I].G.Position), Post.In.Hero)); });
		TestTrue(FString::Printf(TEXT("兵と主人公が道をふさぐ %.0f 主人公と %.1fcm 重なり %d 立ち止まり %.1f秒 着いた所 %.0f %.0f %.0f"), Late, Hero, Post.Overlaps.Num(),
			Post.Longest, Post.Travel(3), Post.Travel(4), Post.Travel(5)),
			Hero >= 55. - .001 && Post.Overlaps.IsEmpty() && Post.Longest < 4. && Post.Travel(3) > 6400. && Post.Travel(4) > 6400. && Post.Travel(5) > 6300.);
	}
	FZankaPerson Seat;
	Seat.Role = R::Sitter;
	G.Reset(Seat, nullptr);
	In.Hero = FVector2D(150., -200.);
	for (int32 I = 0; I < 8; ++I) G.Advance(Seat, nullptr, In, {}, {}, Flat);
	TestTrue(TEXT("視線が落ち着くのを待つ"), G.Clip == C::Sit);
	G.Advance(Seat, nullptr, In, {}, {}, Flat);
	TestTrue(TEXT("0.3秒で左へ向く"), G.Clip == C::SitL2);
	In.bDrawn = true;
	G.Advance(Seat, nullptr, In, {}, {}, Flat);
	TestTrue(TEXT("後ずさりは逆再生。倍率を含める"), G.State.Rate(120., 80., .75, C::Walk) == -2.);
	TestTrue(TEXT("礼は3倍、手振りは1.5倍"), G.State.Rate(0., 0., 1., C::Bow) == 3. && G.State.Rate(0., 0., 1., C::Wave) == 1.5);
	In.bDrawn = false;
	In.Go = FVector2D(150., 0.);
	for (const R Role : {R::Idle, R::Post})
	{
		FZankaPerson Standing;
		Standing.Role = Role;
		G.Reset(Standing, nullptr);
		double Min = 1.e6, Moved = 0.;
		for (In.Hero = FVector2D(-400., 10.); In.Hero.X < 400.; In.Hero += In.Go * Dt)
		{
			G.Advance(Standing, nullptr, In, {}, {}, Flat);
			Min = FMath::Min(Min, FVector2D::Distance(FVector2D(G.Position), In.Hero));
			Moved = FMath::Max(Moved, G.Position.Size2D());
		}
		// 立ち番は置き物の当たりが残っている。姿だけが動くと、何も無い所にぶつかる。
		TestTrue(TEXT("馬を引く人はよけ、立ち番は動かない"), Role == R::Idle ? Min >= 80. : Moved == 0.);
	}
	// 両側が崖の細い道。主人公が 60cm 横を通るなら、体は当たらないので、崖へは出ない。
	FZankaPerson Ledge;
	Ledge.Role = R::Idle;
	G.Reset(Ledge, nullptr);
	double Out = 0.;
	for (In.Hero = FVector2D(-400., 60.); In.Hero.X < 400.; In.Hero += In.Go * Dt)
	{
		G.Advance(Ledge, nullptr, In, {}, {}, [](const FVector& Spot) { return FMath::Abs(Spot.Y) < 10.; });
		Out = FMath::Max(Out, FMath::Abs(G.Position.Y));
	}
	TestTrue(FString::Printf(TEXT("崖へ出ない %.1fcm"), Out), Out < 10.);
	// 看板や壁に触れて立つ人も、主人公が過ぎたら元の所へ戻る。
	FZankaPerson Leans;
	Leans.Role = R::Idle;
	G.Reset(Leans, nullptr);
	double Aside = 0.;
	for (In.Hero = FVector2D(-400., 10.); In.Hero.X < 1000.; In.Hero += In.Go * Dt)
	{
		G.Advance(Leans, nullptr, In, {}, {}, [](const FVector& Spot) { return Spot.Size2D() > 10.; });
		Aside = FMath::Max(Aside, G.Position.Size2D());
	}
	TestTrue(FString::Printf(TEXT("壁に触れて立つ人が戻る よけた %.0fcm 戻った所 %.1fcm"), Aside, G.Position.Size2D()), Aside > 60. && G.Position.Size2D() < 1.);
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaPeopleHushTest, "Zanka.People.Hush",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaPeopleHushTest::RunTest(const FString&)
{
	using namespace ZankaPeopleTest;
	const auto Route = Straight();
	const FZankaPerson P;
	auto Outside = Start(P, Route, 4800.), Inside = Start(P, Route, 6500.), Toward = Start(P, Route, 5500.);
	FZankaPersonInput In;
	In.Dt = Dt;
	In.bHush = true;
	In.Hero = FVector2D::ZeroVector;
	double Min = 1.e6;
	for (int32 I = 0; I < 300; ++I)
	{
		Outside.Advance(P, &Route, In, {}, {}, Flat);
		Inside.Advance(P, &Route, In, {}, {}, Flat);
		Toward.Advance(P, &Route, In, {}, {}, Flat);
		Min = FMath::Min(Min, FVector2D(Outside.Position).Size());
	}
	TestTrue(TEXT("輪の手前で待つ"), Min >= 700. && Min < 720. && Outside.Clip == C::Look);
	TestTrue(TEXT("中から出られる"), Inside.Position.X > 750.);
	TestTrue(TEXT("中にいて近づいて来る人は、その場で待つ"), Toward.Position.X < -440. && Toward.Clip == C::Look);
	In.bHush = false;
	for (int32 I = 0; I < 45; ++I) Outside.Advance(P, &Route, In, {}, {}, Flat);
	TestTrue(TEXT("会話が終わって歩き出す"), Outside.Position.X > -600.);
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaPeopleEndsTest, "Zanka.People.Ends",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaPeopleEndsTest::RunTest(const FString&)
{
	using namespace ZankaPeopleTest;
	const auto Route = Straight();
	FZankaPerson P;
	P.Role = R::Traveller;
	P.Speed = 90.;
	FZankaPersonInput In;
	In.Dt = Dt;
	for (const bool Hidden : {false, true})
	for (const double Sign : {1., -1.})
	{
		In.bEndsHidden = Hidden;
		auto G = Start(P, Route, Sign > 0. ? Route.Length() - 1. : 1., Sign);
		G.Advance(P, &Route, In, {}, {}, Flat);
		TestTrue(TEXT("見られている端では引き返す"), G.State.bTurned != Hidden && G.State.bWrapped == Hidden);
		TestTrue(TEXT("反対の端への移動は見られていない間だけ"), (Sign * G.Position.X < -5900.) == Hidden);
		const double S = G.State.Travel;
		for (int32 I = 0; I < 60; ++I) G.Advance(P, &Route, In, {}, {}, Flat);
		TestTrue(TEXT("端から離れる"), FMath::Abs(G.State.Travel - S) > 50.);
	}
	FZankaPersonState Adult, Child;
	Adult.Reset(P, &Route);
	Child.Reset(P, &Route);
	for (int32 I = 0; I < 300; ++I)
	{
		In.Pace = I < 30 ? 0. : 1.;
		In.GuardianDelay = -1.;
		Adult.Step(P, &Route, In, Flat);
		In.GuardianDelay = Adult.Delay;
		Child.Step(P, &Route, In, Flat);
		if (I == 59) TestTrue(TEXT("遅れを15%ずつ取り戻す"), FMath::Abs(Adult.Travel - 103.5) < .01);
		if (FMath::Abs(Child.Travel - Adult.Travel) > .01) AddError(TEXT("連れと離れた"));
	}
	TestTrue(TEXT("追いついたら通常の速さ"), FMath::Abs(Adult.Travel - 900.) < .01);
	P.Role = R::Post;
	In.Hero = FVector2D(250., 0.);
	In.Time = 11.;
	Adult.Reset(P, nullptr);
	Adult.Step(P, nullptr, In, Flat);
	TestTrue(TEXT("立ち番は礼をせず見回す"), Adult.Clip == C::Look && !Adult.bGreeted);
	In.Time = 11.2;
	In.bDrawn = true;
	Adult.Step(P, nullptr, In, Flat);
	TestTrue(TEXT("抜刀しても立ち番は後ずさりしない"), Adult.Clip == C::Stand && !Adult.bScared);
	P.Role = R::Patrol;
	P.Phase = 3.25;
	Adult.Reset(P, &Route);
	Adult.Travel = Route.Length() - 1.;
	Adult.Step(P, &Route, In, Flat);
	TestTrue(TEXT("巡回の端は4秒と位相の余りだけ待つ"), Adult.bTurned && Adult.Wait == 5.25);
	Adult.Step(P, &Route, In, Flat);
	TestTrue(TEXT("巡回中は待って見回す"), Adult.Clip == C::Look);
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaPeopleDataTest, "Zanka.People.Data",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaPeopleDataTest::RunTest(const FString&)
{
	const FString Valid = TEXT(R"({"schema":"zanka-people-ue/1","map":"test","bodies":{"adult":{"mesh":"/Game/M",
		"clips":{"Walk":{"anim":"/Game/A","speed":65.1}}}},"routes":[[[0,0,0],[300,400,25]]],
		"people":[{"id":"a","body":"adult","role":"walker","x":0,"y":0,"z":0,"yaw":0,
		"scale":1,"variant":1,"phase":9.3,"dye":[0.4],"route":0}]})");
	FZankaPeopleData Data;
	if (!TestTrue(TEXT("正しい例"), FZankaPeopleData::Decode(Valid, Data))) return false;
	TestTrue(TEXT("道のりは水平で、高さは補間する"), Data.Routes[0].Length() == 500. && Data.Routes[0].At(250.).Position.Z == 12.5);
	for (const FString& Broken : {Valid.Replace(TEXT("ue/1"), TEXT("ue/2")), Valid.Replace(TEXT(":0}]"), TEXT(":1}]")),
		Valid.Replace(TEXT(":\"adult\""), TEXT(":\"child\"")), Valid.Replace(TEXT("9.3"), TEXT("NaN")),
		Valid.Replace(TEXT("9.3"), TEXT("1e999")), Valid.Replace(TEXT("9.3"), TEXT("\"9.3\"")),
		Valid.Replace(TEXT("[0.4]"), TEXT("[false]")), Valid.Replace(TEXT("65.1"), TEXT("null"))})
	{
		TestFalse(TEXT("不正な例は全体を断る"), FZankaPeopleData::Decode(Broken, Data));
		TestTrue(TEXT("前のデータを壊さない"), Data.People.Num() == 1 && Data.People[0].Id == TEXT("a"));
	}
	return true;
}

#endif
