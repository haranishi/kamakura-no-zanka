#include "ZankaCombat.h"

#if WITH_DEV_AUTOMATION_TESTS
#include "ZankaSettings.h"
#include "ZankaSquad.h"
#include "Animation/AnimSequence.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/SkeletalMesh.h"
#include "Engine/StaticMesh.h"
#include "Engine/StaticMeshActor.h"
#include "Misc/AutomationTest.h"
#include "Tests/AutomationCommon.h"
#include "UObject/UObjectGlobals.h"

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaCombatChainTest, "Zanka.Combat.Chain",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaCombatChainTest::RunTest(const FString&)
{
	using namespace ZankaCombat;
	const auto& S = UZankaCombatSettings::Get();
	const FMove* A = S.Moves.Find(TEXT("Sword_Regular_A"));
	const FMove* B = S.Moves.Find(TEXT("Sword_Regular_B"));
	const FMove* C = S.Moves.Find(TEXT("Sword_Regular_C"));
	if (!TestTrue(TEXT("斬り三段"), A && B && C)) return false;
	FChain Chain;
	TestTrue(TEXT("早押し一回を予約"), Chain.Queue(*A, .08f));
	TestFalse(TEXT("二回目は積まない"), Chain.Queue(*A, .15f));
	TestTrue(TEXT("一段目の山を越えるまで待つ"), Chain.Follow(*A, .20f, .23f, false).IsNone());
	TestTrue(TEXT("受付帯をまたいでも二段目"), Chain.Follow(*A, .26f, .45f, true) == B->Name);
	Chain.Clear();
	TestTrue(TEXT("二段目から予約"), Chain.Queue(*B, .12f));
	TestTrue(TEXT("二段目の山で切らない"), Chain.Follow(*B, .23f, .27f, false).IsNone());
	TestTrue(TEXT("三段目へ"), Chain.Follow(*B, .34f, .38f, false) == C->Name);
	Chain.Clear();
	TestFalse(TEXT("四段目なし"), Chain.Queue(*C, .1f));
	TestTrue(TEXT("一段で止める"), Chain.Follow(*A, .40f, .44f, true) == TEXT("Sword_Regular_A_Rec"));
	TestTrue(TEXT("二段で止める"), Chain.Follow(*B, .51f, .54f, true) == TEXT("Sword_Regular_B_Rec"));
	TestFalse(TEXT("受付後は予約しない"), Chain.Queue(*A, A->ChainToS + .001f));
	TestTrue(TEXT("受付中も一回だけ"), Chain.Queue(*A, A->ChainFromS));
	Chain.Clear();
	TestTrue(TEXT("中断で予約が消える"), Chain.Follow(*A, .3f, .4f, false).IsNone());
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaCombatClipsTest, "Zanka.Combat.Clips",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaCombatClipsTest::RunTest(const FString&)
{
	UZankaSettings* Settings = NewObject<UZankaSettings>(GetTransientPackage());
	if (!TestTrue(TEXT("標準の体を選ぶ"), Settings->SelectBody(TEXT("manny")))) return false;
	USkeletalMesh* Manny = Settings->DefaultBodyMesh.LoadSynchronous();
	if (!TestTrue(TEXT("標準の体の骨格がある"), Manny && Manny->GetSkeleton())) return false;
	const auto& S = UZankaCombatSettings::Get();
	for (const TCHAR* Name : {TEXT("Sword_Dash"), TEXT("Sword_Attack"), TEXT("Sword_Regular_C")})
	{
		const auto* Move = S.Moves.Find(Name);
		TestTrue(Name, Move && Move->Hit == TEXT("Hit_Knockback") && Move->Damage > 0 && Move->Rate > 0.f);
	}
	for (const auto& Entry : S.Clips)
	{
		const UAnimSequence* Clip = LoadObject<UAnimSequence>(nullptr, *Entry.Value);
		TestTrue(*Entry.Key.ToString(), Clip && Clip->GetPlayLength() > 0.f);
		if (!Clip) continue;
		TestTrue(*FString::Printf(TEXT("%s が標準の体と同じ骨格"), *Entry.Key.ToString()),
			Clip->GetSkeleton() == Manny->GetSkeleton());
		if (const auto* Move = S.Moves.Find(Entry.Key))
		{
			TestTrue(TEXT("のけぞりがある"), S.Clips.Contains(Move->Hit));
			TestTrue(TEXT("つなぎの時刻と次の動き"), Move->Next.IsNone() ||
				(S.Moves.Contains(Move->Next) && S.Clips.Contains(Move->Return) &&
				Move->ChainFromS < Move->ChainToS && Move->ChainToS <= Clip->GetPlayLength()));
			TestTrue(TEXT("当たりの開始が動きの中にある"), Move->HitFromS > 0.f && Move->HitFromS < Clip->GetPlayLength());
		}
	}
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaCombatBladeTest, "Zanka.Combat.Blade",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaCombatBladeTest::RunTest(const FString&)
{
	using namespace ZankaCombat;
	FSwing Blade;
	TestFalse(TEXT("開始値ちょうどではまだ振らない"), Blade.Speed(1500, 1500, 900));
	TestTrue(TEXT("開始値を超える"), Blade.Speed(1501, 1500, 900));
	TestTrue(TEXT("弱くなっても終了値までは有効"), Blade.Speed(900, 1500, 900));
	TestFalse(TEXT("終了値を下回る"), Blade.Speed(899, 1500, 900));
	TestFalse(TEXT("中間の速さからは再開しない"), Blade.Speed(1200, 1500, 900));

	// 両端の軌跡が当たらず、刀身の中央だけが標的を通過する振り。折り返しでも傷は一度。
	for (int32 Hz : {30, 60})
	{
		FSwing Swing;
		int32 Hits = 0;
		double LiveCm = 0.;
		const double Xs[] = {-110., -100., 0., 40., 50., -50., -60.};
		for (int32 I = 0; I <= 6 * Hz / 30; ++I)
		{
			const double T = I * 30. / Hz;
			const int32 Index = FMath::Min(5, int32(T));
			const double X = FMath::Lerp(Xs[Index], Xs[Index + 1], T - Index);
			const FBlade Now{FVector(X, -35, 0), FVector(X, 35, 0)};
			Swing.Sample(Now, 1. / Hz, 1500., 900., true, [&](const FSweep& Sweep)
			{
				LiveCm += (Sweep.To.Tip - Sweep.From.Tip).Size();
				TestFalse(TEXT("高すぎる相手は外れる"), Sweep.Touches(FVector(0, 0, 120), 86, 12));
				if (Sweep.Touches(FVector::ZeroVector, 86, 12) && Swing.Mark(1)) ++Hits;
			});
		}
		TestEqual(TEXT("30 / 60 コマとも有効な軌跡は同じ"), LiveCm, 240., .001);
		TestEqual(TEXT("同じ相手に一度"), Hits, 1);
		TestTrue(TEXT("別の相手には当たる"), Swing.Mark(2));
		TestFalse(TEXT("振り終わり"), Swing.bLive);
		Swing = {};
		TestTrue(TEXT("次の振りでは再び当たる"), Swing.Mark(1));
	}
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaCombatArmedTest, "Zanka.Combat.Armed",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaCombatArmedTest::RunTest(const FString&)
{
	using namespace ZankaCombat;
	const auto At = [](double X) { return FBlade{FVector(X, -35, 0), FVector(X, 35, 0)}; };
	for (int32 Hz : {30, 60})
	{
		FSwing Swing;
		double FirstS = -1.;
		const double Dt = 1. / Hz;
		// まとめて掃いた場合も始点の時刻を読めるよう、速さの判定に使わない根元の Z に秒を入れる。
		double X = 0.;
		for (int32 I = 0; I <= 4 * Hz / 30; ++I)
		{
			const double T = I * 30. / Hz;
			if (I) X += (T > 2. && T <= 3. ? 1200. : 2400.) * Dt;
			FBlade Now = At(X);
			Now.Root.Z = I * Dt;
			Swing.Sample(Now, Dt, 1500., 900., T > 2., [&](const FSweep& Sweep)
			{
				if (FirstS < 0.) FirstS = Sweep.From.Root.Z;
			});
			if (T <= 2.) TestTrue(TEXT("抜刀前は高速でも掃かない"), !Swing.bLive && FirstS < 0.);
			else if (T <= 3.) TestTrue(TEXT("中間の速さでは再開しない"), !Swing.bLive && FirstS < 0.);
		}
		TestEqual(TEXT("30 / 60 コマとも再び開始値を超えた区間から掃く"), FirstS, .1, .00001);
	}

	FSwing Partial;
	int32 Sweeps = 0;
	auto Count = [&](const FSweep&) { ++Sweeps; };
	Partial.Sample(At(0.), 0., 1500., 900., false, Count);
	Partial.Sample(At(80.), 1. / 60., 1500., 900., false, Count);
	Partial.Sample(At(100.), 1. / 60., 1500., 900., true, Count);
	TestTrue(TEXT("計測区間の途中でも抜刀前の速さを持ち越さない"), !Partial.bLive && Sweeps == 0);
	Partial.Sample(At(180.), 1. / 60., 1500., 900., false, Count);
	Partial.Sample(At(210.), 1. / 60., 1500., 900., true, Count);
	TestTrue(TEXT("抜刀後だけで開始値を超えたらその区間だけ掃く"), Partial.bLive && Sweeps == 1);
	Partial.Sample(At(240.), 1. / 60., 1500., 900., false, Count);
	TestFalse(TEXT("計測の途中でも無効になればすぐに止める"), Partial.bLive);
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaCombatDamageTest, "Zanka.Combat.GuardRollDamage",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaCombatDamageTest::RunTest(const FString&)
{
	using namespace ZankaCombat;
	const auto& S = UZankaCombatSettings::Get();
	const FVector Front = FVector::ForwardVector;
	const auto Blocks = [&](double Yaw) { return InGuard(Front, FRotator(0, Yaw, 0).Vector(), S.BlockArcDeg); };
	TestTrue(TEXT("扇の両端を含む"), Blocks(-60.) && Blocks(60.));
	TestFalse(TEXT("扇の外は防げない"), Blocks(61.));
	TestFalse(TEXT("背中は防げない"), Blocks(180.));
	TestFalse(TEXT("転がり中だけ"), Invulnerable(false, .3f, S.RollSafeFromS, S.RollSafeToS));
	TestFalse(TEXT("出始めは当たる"), Invulnerable(true, 0, S.RollSafeFromS, S.RollSafeToS));
	TestTrue(TEXT("無敵の始まり"), Invulnerable(true, S.RollSafeFromS, S.RollSafeFromS, S.RollSafeToS));
	TestFalse(TEXT("無敵の終わり"), Invulnerable(true, S.RollSafeToS, S.RollSafeFromS, S.RollSafeToS));
	int32 HP = Hurt(30, 50, Blocks(0.));
	TestEqual(TEXT("受けた傷はゼロ"), HP, 30);
	HP = Hurt(HP, 20, Blocks(180.));
	TestEqual(TEXT("背中の傷"), HP, 10);
	TestEqual(TEXT("残りを超える一撃で倒れる"), Hurt(HP, 20, false), 0);
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaSquadTest, "Zanka.Combat.Squad",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaSquadTest::RunTest(const FString&)
{
	using namespace ZankaCombat;
	const auto& S = UZankaCombatSettings::Get();
	FZankaSquadState State;
	State.Begin(2);
	FBrain One, Two;
	One.Start(S.Seed + 20);
	Two.Start(S.Seed + 21);
	TestTrue(TEXT("一人だけが攻める"),
		One.Decide(1.f, 100.f, EState::Idle, State.Token, 0, S) == EPlan::Ready
		&& Two.Decide(1.f, 100.f, EState::Idle, State.Token, 1, S) == EPlan::Circle);
	TestTrue(TEXT("一人倒しても戦いは続く"), State.MarkDown(0) && !State.Cleared());
	TestFalse(TEXT("同じ人は二度数えない"), State.MarkDown(0));
	TestTrue(TEXT("倒れた人の札が次の一人に渡る"),
		Two.Decide(.1f, 100.f, EState::Idle, State.Token, 1, S) == EPlan::Ready);
	TestTrue(TEXT("全員倒れて初めて済み"), !State.Cleared() && State.MarkDown(1) && State.Cleared());
	State.Begin(2);
	TestTrue(TEXT("やり直しは二人に戻る"), State.MarkDown(1) && !State.Cleared() && State.MarkDown(0) && State.Cleared());
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaSquadUnstickTest, "Zanka.Combat.Unstick",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaSquadUnstickTest::RunTest(const FString&)
{
	FTestWorldWrapper Scratch;
	if (!TestTrue(TEXT("試しの世界"), Scratch.CreateTestWorld(EWorldType::Game))) return false;
	UWorld* World = Scratch.GetTestWorld();
	UStaticMesh* Cube = LoadObject<UStaticMesh>(nullptr, TEXT("/Engine/BasicShapes/Cube.Cube"));
	auto Block = [World, Cube](FVector Center, FVector Size)
	{
		auto* Box = World->SpawnActor<AStaticMeshActor>(Center, FRotator::ZeroRotator);
		auto* Mesh = Box->GetStaticMeshComponent();
		Mesh->SetMobility(EComponentMobility::Movable);
		Mesh->SetStaticMesh(Cube);
		Mesh->SetCollisionObjectType(ECC_WorldStatic);
		Box->SetActorScale3D(Size / 100.);
	};
	Block(FVector(0, 0, -50), FVector(9000, 9000, 100));
	Block(FVector(1500, 0, 1000), FVector(100, 6000, 2000));
	Block(FVector(-2000, 0, 1000), FVector(1000, 1000, 2000));
	Scratch.BeginPlayInTestWorld();
	auto* Hero = World->SpawnActor<AZankaCharacter>(FVector(0, 0, 95), FRotator::ZeroRotator);
	if (!TestNotNull(TEXT("主人公"), Hero)) return false;
	auto Gap = [Hero](const AZankaFoe& Foe) { return FVector::Dist2D(Foe.GetActorLocation(), Hero->GetActorLocation()); };

	FZankaSquad Squad;
	const FRotator East(0, 90, 0);
	if (!TestTrue(TEXT("ふさがった出現点でも出る"), Squad.Spawn(*Hero, *Hero, { FTransform(East, FVector(-2000, 0, 0)) }, 1, true))) return false;
	TestTrue(TEXT("主人公の近くの空いた足場に出る"), Gap(*Squad.Members()[0]) < 850.);
	Squad.Destroy();

	// 壁の向こうの敵は、止まってから戻る。手前の敵は、歩いて寄るだけで飛ばない。
	auto Chase = [&](FVector From, double& Leap)
	{
		Leap = 0.;
		if (!Squad.Spawn(*Hero, *Hero, { FTransform(East, From) }, 1, true)) return -1.f;
		AZankaFoe* Foe = Squad.Members()[0].Get();
		float Clock = 0.f;
		while (Clock < 20.f && Gap(*Foe) > 860.)
		{
			const FVector Before = Foe->GetActorLocation();
			Squad.Think(*Hero, .05f);
			Leap = FMath::Max(Leap, FVector::Dist2D(Before, Foe->GetActorLocation()));
			Scratch.TickTestWorld(.05f);
			Clock += .05f;
		}
		Squad.Destroy();
		return Clock;
	};
	double Leap = 0.;
	const float Near = Chase(FVector(0, 1300, 0), Leap);
	TestTrue(TEXT("歩いて寄る"), Near > 0.f && Near < 20.f && Leap < 1.);
	const float Behind = Chase(FVector(2400, 0, 0), Leap);
	TestTrue(TEXT("壁の向こうから戻る"), Behind >= FZankaSquad::StuckSeconds && Behind < 20.f && Leap > 500.);
	return !HasAnyErrors();
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaCombatFoesTest, "Zanka.Combat.Foes",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaCombatFoesTest::RunTest(const FString&)
{
	using namespace ZankaCombat;
	const auto& S = UZankaCombatSettings::Get();
	TestTrue(TEXT("近い相手に斬り"), FBrain::ChooseMove(S.StandCm, S) == TEXT("Sword_Regular_A"));
	TestTrue(TEXT("遠い相手に突き"), FBrain::ChooseMove(S.DashStandCm, S) == TEXT("Sword_Dash"));
	FToken Token;
	FBrain One, Two;
	One.Start(123);
	Two.Start(456);
	TestTrue(TEXT("一人目が間合いへ向かう"), One.Decide(1.f, 600.f, EState::Idle, Token, 0, S) == EPlan::Approach);
	TestTrue(TEXT("二人目は回り込む"), Two.Decide(1.f, 380.f, EState::Idle, Token, 1, S) == EPlan::Circle);
	TestTrue(TEXT("間合いに入る"), One.Decide(.1f, S.StandCm, EState::Idle, Token, 0, S) == EPlan::Ready);
	TestTrue(TEXT("構えてから予備動作"), One.Decide(S.ReadyS + .01f, 200.f, EState::Idle, Token, 0, S) == EPlan::Windup);
	TestTrue(TEXT("予備動作を省かない"), One.Decide(S.WindupS - .01f, 200.f, EState::Windup, Token, 0, S) == EPlan::Windup);
	TestTrue(TEXT("斬りに移る"), One.Decide(.02f, 200.f, EState::Windup, Token, 0, S) == EPlan::Strike);
	One.Decide(1.f, 200.f, EState::Recovery, Token, 0, S);
	TestFalse(TEXT("戻り中は札を取れない"), Token.Take(1));
	TestTrue(TEXT("終わると下がる"), One.Decide(.1f, 200.f, EState::Idle, Token, 0, S) == EPlan::Retreat);
	TestTrue(TEXT("次の一人に渡る"), Token.Take(1));
	Two.Decide(.1f, 200.f, EState::Stagger, Token, 1, S);
	TestTrue(TEXT("のけぞりで返す"), Token.Take(0));
	One.Decide(.1f, 200.f, EState::Down, Token, 0, S);
	TestTrue(TEXT("倒れでも返す"), Token.Take(1));
	One.Start(S.Seed);
	Two.Start(S.Seed);
	for (int32 I = 0; I < 16; ++I)
	{
		TestTrue(TEXT("同じ種なら間合いと待ち時間が同じ"),
			One.Reach(S) == Two.Reach(S) && One.Remaining == Two.Remaining && One.Side == Two.Side);
		One.Rest();
		Two.Rest();
	}
	return true;
}
#endif
