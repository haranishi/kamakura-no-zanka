#include "ZankaCombat.h"

#include "Zanka.h"
#include "Misc/ConfigCacheIni.h"

namespace ZankaCombat
{
bool FChain::Queue(const FMove& Move, float ClipTime)
{
	if (bQueued || Move.Next.IsNone() || ClipTime > Move.ChainToS) return false;
	bQueued = true;
	return true;
}

FName FChain::Follow(const FMove& Move, float Before, float Now, bool bEnded) const
{
	// 一コマで受付帯を通り過ぎても、その前に押した一回を落とさない。
	if (bQueued && Before <= Move.ChainToS && Now >= Move.ChainFromS) return Move.Next;
	return bEnded ? Move.Return : NAME_None;
}

FBlade FBlade::FromGrip(const FTransform& Grip)
{
	// 柄頭が原点。鍔から切先まで 70 cm、切先の反りは 6 cm。
	return {Grip.TransformPosition(FVector(0, -30, 0)), Grip.TransformPosition(FVector(0, -100, 6))};
}

FBlade FBlade::Interpolate(const FBlade& Other, double Alpha) const
{
	return {FMath::Lerp(Root, Other.Root, Alpha), FMath::Lerp(Tip, Other.Tip, Alpha)};
}

bool FSweep::Touches(const FVector& Center, double HalfHeight, double Radius) const
{
	// 切先だけでなく根元とその間も掃く。刃に沿った各点の軌跡とカプセルの軸の最短距離を比べる。
	const FVector Axis(0, 0, FMath::Max(0., HalfHeight - Radius));
	const double Length = FMath::Max((From.Tip - From.Root).Size(), (To.Tip - To.Root).Size());
	const int32 Parts = FMath::Max(1, FMath::CeilToInt(Length / 3.));
	for (int32 I = 0; I <= Parts; ++I)
	{
		const double T = double(I) / Parts;
		FVector A, B;
		FMath::SegmentDistToSegmentSafe(FMath::Lerp(From.Root, From.Tip, T), FMath::Lerp(To.Root, To.Tip, T),
			Center - Axis, Center + Axis, A, B);
		if ((A - B).SizeSquared() <= Radius * Radius) return true;
	}
	return false;
}

bool FSwing::Speed(double CmS, double On, double Off)
{
	if (CmS > On) bLive = true;
	else if (CmS < Off) bLive = false;
	return bLive;
}

bool FSwing::Mark(uint32 Id)
{
	if (Touched.Contains(Id)) return false;
	Touched.Add(Id);
	return true;
}

void FSwing::Sample(const FBlade& Blade, double Dt, double On, double Off, bool bArmed, TFunctionRef<void(const FSweep&)> Sweep)
{
	if (!bArmed)
	{
		bLive = false;
		Pending.Reset();
	}
	if (!bPrimed)
	{
		LastFrame = LastSample = Blade;
		bPrimed = true;
		return;
	}
	if (Dt <= 0.) return;
	// measure_clips と同じ時間幅で切先の弦を測る。60 Hz でも 30 Hz と同じ区間を掃く。
	constexpr double Step = 1. / 30.;
	FBlade Tail = LastFrame;
	double Until = Step - Remainder;
	for (; Until <= Dt + 1.e-8; Until += Step)
	{
		const FBlade Next = LastFrame.Interpolate(Blade, FMath::Clamp(Until / Dt, 0., 1.));
		if (bArmed && Speed((Next.Tip - LastSample.Tip).Size() / (Step - UnarmedS), On, Off))
		{
			// 速さを測る周期の途中にあるコマも、刀身の軌跡から省かない。
			for (const FSweep& Part : Pending) Sweep(Part);
			Sweep(FSweep{Tail, Next});
		}
		Pending.Reset();
		UnarmedS = 0.;
		Tail = LastSample = Next;
	}
	Remainder = FMath::Max(0., Dt + Step - Until);
	if (Remainder <= 1.e-8) Remainder = 0.;
	if (!bArmed)
	{
		// 計測の刻みは保ち、途中で抜刀した場合は抜刀前の移動と時間を両方除く。
		LastSample = Blade;
		UnarmedS = Remainder;
	}
	else if (Remainder > 0.) Pending.Add(FSweep{Tail, Blade});
	LastFrame = Blade;
}

bool InGuard(const FVector& Forward, const FVector& ToSource, float Arc)
{
	return FVector::DotProduct(Forward.GetSafeNormal2D(), ToSource.GetSafeNormal2D()) + 1.e-6
		>= FMath::Cos(FMath::DegreesToRadians(Arc * .5f));
}

bool Invulnerable(bool bRolling, float Seconds, float From, float To)
{
	return bRolling && Seconds >= From && Seconds < To;
}

int32 Hurt(int32 Health, int32 Damage, bool bBlocked)
{
	return FMath::Max(0, Health - (bBlocked ? 0 : FMath::Max(0, Damage)));
}

bool FToken::Take(int32 Id)
{
	if (Id == INDEX_NONE || (Holder != INDEX_NONE && Holder != Id)) return false;
	Holder = Id;
	return true;
}

void FBrain::Start(int32 Seed)
{
	Random.Initialize(Seed);
	Side = Random.RandRange(0, 1) ? 1.f : -1.f;
	Plan = EPlan::Wait;
	Remaining = Random.FRandRange(.25f, .55f);
	bDash = Random.RandRange(0, 1) != 0;
}

void FBrain::Rest()
{
	Plan = EPlan::Retreat;
	Remaining = Random.FRandRange(.5f, .85f);
	bDash = Random.RandRange(0, 2) == 0;
}

float FBrain::Reach(const UZankaCombatSettings& S) const
{
	return bDash ? S.DashStandCm : S.StandCm;
}

FName FBrain::ChooseMove(float Distance, const UZankaCombatSettings& S)
{
	return FName(Distance >= S.ThrustFromCm ? TEXT("Sword_Dash") : TEXT("Sword_Regular_A"));
}

EPlan FBrain::Decide(float Dt, float Distance, EState Body, FToken& Token, int32 Slot, const UZankaCombatSettings& S)
{
	if (Body == EState::Stagger || Body == EState::Down)
	{
		Token.Release(Slot);
		if (Plan != EPlan::Retreat) Rest();
		return EPlan::Wait;
	}
	if (Body == EState::Attack || Body == EState::Recovery) return EPlan::Strike;
	Remaining -= Dt;
	if (Plan == EPlan::Strike)
	{
		Token.Release(Slot);
		Rest();
	}
	if (Plan == EPlan::Wait && Remaining > 0.f) return Plan;
	if (Plan == EPlan::Retreat && Remaining > 0.f) return Plan;
	if (Plan == EPlan::Windup && Body == EState::Windup)
	{
		if (Remaining <= 0.f) Plan = EPlan::Strike;
		return Plan;
	}
	if (Plan == EPlan::Ready)
	{
		if (Remaining <= 0.f)
		{
			Plan = EPlan::Windup;
			Remaining = S.WindupS;
		}
		return Plan;
	}
	if (!Token.Take(Slot)) return Plan = EPlan::Circle;
	if (Distance > Reach(S)) return Plan = EPlan::Approach;
	Remaining = S.ReadyS;
	return Plan = EPlan::Ready;
}
}

const UZankaCombatSettings& UZankaCombatSettings::Get()
{
	auto* Settings = GetMutableDefault<UZankaCombatSettings>();
	if (!Settings->bLoaded) Settings->Read();
	return *Settings;
}

void UZankaCombatSettings::Read()
{
	const TCHAR* Base = TEXT("Zanka.Combat");
	auto Number = [](const TCHAR* Section, const TCHAR* Key, float& Value)
	{
		FString Text;
		if (!GConfig->GetString(Section, Key, Text, GGameIni)) return;
		float Parsed = 0.f;
		if (LexTryParseString(Parsed, *Text) && FMath::IsFinite(Parsed) && Parsed >= 0.f) Value = Parsed;
		else UE_LOG(LogZanka, Error, TEXT("[%s] %s が不正なため、%g のままにします"), Section, Key, Value);
	};
	GConfig->GetInt(Base, TEXT("PlayerHP"), PlayerHP, GGameIni);
	GConfig->GetInt(Base, TEXT("FoeHP"), FoeHP, GGameIni);
	GConfig->GetInt(Base, TEXT("Seed"), Seed, GGameIni);
	PlayerHP = FMath::Max(PlayerHP, 1);
	FoeHP = FMath::Max(FoeHP, 1);
	Number(Base, TEXT("BladeOn"), BladeOn);
	Number(Base, TEXT("BladeOff"), BladeOff);
	if (BladeOff > BladeOn)
	{
		UE_LOG(LogZanka, Error, TEXT("BladeOff (%g) が BladeOn (%g) を超えたため、BladeOn に合わせます"), BladeOff, BladeOn);
		BladeOff = BladeOn;
	}
	Number(Base, TEXT("BladeRadiusCm"), BladeRadiusCm);
	Number(Base, TEXT("BlockArcDeg"), BlockArcDeg);
	Number(Base, TEXT("BlockPushCm"), BlockPushCm);
	Number(Base, TEXT("BlockPoseS"), BlockPoseS);
	Number(Base, TEXT("RollSafeFromS"), RollSafeFromS);
	Number(Base, TEXT("RollSafeToS"), RollSafeToS);
	Number(Base, TEXT("HitStopS"), HitStopS);
	Number(Base, TEXT("FlashS"), FlashS);
	Number(Base, TEXT("RespawnS"), RespawnS);
	Number(Base, TEXT("DisappearS"), DisappearS);
	Number(Base, TEXT("LockRangeCm"), LockRangeCm);
	Number(Base, TEXT("StandCm"), StandCm);
	Number(Base, TEXT("DashStandCm"), DashStandCm);
	Number(Base, TEXT("ThrustFromCm"), ThrustFromCm);
	Number(Base, TEXT("ReadyS"), ReadyS);
	Number(Base, TEXT("FoeWalkCmS"), FoeWalkCmS);
	Number(Base, TEXT("FoeRunCmS"), FoeRunCmS);
	Number(Base, TEXT("OrbitCmS"), OrbitCmS);
	Number(Base, TEXT("OrbitMinCm"), OrbitMinCm);
	Number(Base, TEXT("OrbitMaxCm"), OrbitMaxCm);
	Number(Base, TEXT("WindupS"), WindupS);

	FString List;
	GConfig->GetString(Base, TEXT("Moves"), List, GGameIni);
	TArray<FString> Names;
	List.ParseIntoArray(Names, TEXT(","), true);
	TSet<FName> Reactions{TEXT("Death01"), TEXT("Sword_Block")};
	for (FString& Name : Names)
	{
		Name.TrimStartAndEndInline();
		const FString Section = TEXT("Zanka.Combat.Move.") + Name;
		auto ReadName = [&Section](const TCHAR* Key)
		{
			FString Value;
			GConfig->GetString(*Section, Key, Value, GGameIni);
			return FName(*Value);
		};
		ZankaCombat::FMove Move;
		Move.Name = FName(*Name);
		Move.Next = ReadName(TEXT("Next"));
		Move.Return = ReadName(TEXT("Return"));
		Move.Hit = ReadName(TEXT("Hit"));
		Number(*Section, TEXT("Rate"), Move.Rate);
		Number(*Section, TEXT("ChainFromS"), Move.ChainFromS);
		Number(*Section, TEXT("ChainToS"), Move.ChainToS);
		Number(*Section, TEXT("HitFromS"), Move.HitFromS);
		GConfig->GetInt(*Section, TEXT("Damage"), Move.Damage, GGameIni);
		FString Path;
		if (!GConfig->GetString(*Section, TEXT("Clip"), Path, GGameIni) || Move.Rate <= 0.f ||
			Move.Damage <= 0 || Move.Hit.IsNone() || Move.ChainToS < Move.ChainFromS)
		{
			UE_LOG(LogZanka, Error, TEXT("技の設定が不正です %s"), *Name);
			continue;
		}
		Moves.Add(Move.Name, Move);
		Clips.Add(Move.Name, Path);
		Reactions.Add(Move.Hit);
		if (!Move.Return.IsNone()) Reactions.Add(Move.Return);
	}
	if (Moves.IsEmpty()) UE_LOG(LogZanka, Error, TEXT("Zanka.Combat から技を一つも読み込めません"));
	for (FName Name : Reactions)
	{
		FString Path;
		GConfig->GetString(Base, *Name.ToString(), Path, GGameIni);
		Clips.Add(Name, Path);
	}
	bLoaded = true;
}
