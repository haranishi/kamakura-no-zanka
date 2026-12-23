#include "ZankaMakeWay.h"

#include "Zanka.h"
#include "ZankaPeople.h"
#include "Components/InstancedStaticMeshComponent.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "GameFramework/Pawn.h"
#include "HAL/IConsoleManager.h"
#include "Kismet/GameplayStatics.h"

static TAutoConsoleVariable<int32> CVarPeopleWay(TEXT("zanka.people.way"), 1,
	TEXT("1: 町の人が主人公に道をあける。0: 置いた位置のまま（速さや見え方を比べるとき用）。"));

namespace
{
	FVector2D Direction(const FVector2D& V, const FVector2D& IfZero)
	{
		const double Size = V.Size();
		return Size > 1. ? V / Size : IfZero;
	}

	// 主人公が動いているとみなし始める速さと、立ち止まったとみなす速さ。同じ値にすると、歩く主人公が旅人を追い越すときの
	// 速さの差（秒速 60cm）がちょうど境目になり、1 コマごとに寄り直して震える。
	constexpr double MovingCmS = 60., StillCmS = 40.;
	// 何秒先に通る所まで見て、よけ始めるか。
	constexpr double LeadSeconds = .7;
	// 主人公の後ろのカメラが通り過ぎるまで、よけたままにする。
	constexpr double BehindCm = 600.;
	// 元の位置へ戻る速さ。通し版と同じ。
	constexpr double ReturnCmS = 120.;
	// 目の前で主人公が歩き出したり、こちらへ曲がって来たりしたときに、急いで寄る速さの上限と、そこまでの速め方（1 秒あたり）。
	constexpr double HurryCmS = 300., HurryCmS2 = 1500.;
	const TCHAR* const Tags[] = {TEXT("Zanka:life_people"), TEXT("Zanka:life_crowds")};
}

bool FZankaStepAside::Advance(const FVector2D& Home, const FVector2D& Hero, const FVector2D& Go, double Dt,
	TFunctionRef<bool(const FVector2D&)> CanStand)
{
	const FVector2D From = Home - Hero;
	const double Speed = Go.Size();
	FVector2D Goal = FVector2D::ZeroVector;
	bMoving = Speed >= (bMoving ? StillCmS : MovingCmS);
	if (!bMoving)
	{
		// 立ち止まった主人公が元の位置をふさいでいる間は、いま居る方角で、足りないぶんだけ離れて待つ。
		if (From.SizeSquared() < FMath::Square(Gap)) Goal = Direction(From + Shift, FVector2D(1., 0.)) * FMath::Max(Gap, (From + Shift).Size()) - From;
	}
	else
	{
		const FVector2D Ahead = Go / Speed, Right(-Ahead.Y, Ahead.X);
		const double Along = From | Ahead, Across = From | Right;
		const double Current = (From + Shift) | Right;
		const bool bNear = Along < FMath::Max(Lead, FMath::Clamp(Speed * LeadSeconds, 150., 400.)) && Along > -BehindCm;
		const bool bInWay = FMath::Abs(Across) < Gap, bPassed = Along <= -GapCm;
		if (!Side.IsZero())
		{
			// 主人公が少しずつ曲がる間は、寄った側を保つ。急に向きを変えたら、いま居る側に決め直す。
			const double Kept = Side | Right;
			Side = (FMath::Abs(Kept) > .7 ? Kept : Current) < 0. ? -Right : Right;
		}
		else if (bNear && bInWay && !bPassed)
		{
			// 近いほうの側へ寄る。そこに壁や段や人があるときだけ、反対側へ寄る。
			Side = Across < 0. ? -Right : Right;
			if (!CanStand(Side * (Gap - FMath::Abs(Across))) && CanStand(-Side * (Gap + FMath::Abs(Across)))) Side *= -1.;
		}
		if (bNear && !Side.IsZero())
		{
			if (bInWay && !bPassed) Goal = Slack > 0. && ((From + Shift) | Side) >= Gap - Slack ? Shift : Side * (Gap - (From | Side));
			// 過ぎたあとは、後ろのカメラが通り過ぎるまで、その場で待つ。後ろへ延ばした通り道から寄り直すと、主人公が曲がるたびに押し流される。
			// 元の位置が、通り道をはさんだ向こう側にある間も、主人公の前を横切って戻らずに待つ。
			else if (bInWay || Current * Across < 0.)
			{
				Goal = Shift;
				// 待つ間も道筋を歩く人は、主人公の前へ出て来る。礼で足を止めていなければ、足りないぶんだけ、寄った側へ離れ直す。
				const double Short = Gap - ((From + Shift) | Side);
				if (!bPassed && Slack <= 0. && Short > 0.) Goal += Side * Short;
			}
		}
	}
	bReturning = Goal.IsZero();
	double Pace = ReturnCmS;
	if (!bReturning && bMoving)
	{
		// 主人公と体が並ぶまでに、寄り終える速さ。
		const double Left = FMath::Max(Dt, ((From | Go) / Speed - BodyCm) / Speed);
		Haste = FMath::Min3(HurryCmS, Haste + HurryCmS2 * Dt, (Goal - Shift).Size() / Left);
		Pace = FMath::Max3(ReturnCmS, Speed * .7, Haste);
	}
	else Haste = 0.;
	Shift += (Goal - Shift).GetClampedToMaxSize(Pace * Dt);
	const FVector2D Away = From + Shift;
	Room = Away.Size();
	if (Room < BodyCm)
		Shift = Direction(Away, Side.IsZero() ? FVector2D(1., 0.) : Side) * BodyCm - From;
	if (!Shift.IsNearlyZero(.01)) return true;
	Shift = Side = FVector2D::ZeroVector;
	return false;
}

bool UZankaMakeWay::DoesSupportWorldType(const EWorldType::Type Type) const
{
	return Type == EWorldType::Game || Type == EWorldType::PIE;
}

TStatId UZankaMakeWay::GetStatId() const
{
	RETURN_QUICK_DECLARE_CYCLE_STAT(UZankaMakeWay, STATGROUP_Tickables);
}

void UZankaMakeWay::OnWorldBeginPlay(UWorld& World)
{
	Super::OnWorldBeginPlay(World);
	People.Reset();
	for (TActorIterator<AActor> It(&World); It; ++It)
	{
		if (!It->ActorHasTag(Tags[0]) && !It->ActorHasTag(Tags[1])) continue;
		TArray<UInstancedStaticMeshComponent*> Comps;
		It->GetComponents(Comps);
		for (UInstancedStaticMeshComponent* Comp : Comps)
		{
			for (int32 I = 0; I < Comp->GetInstanceCount(); ++I)
			{
				FPerson& Person = People.AddDefaulted_GetRef();
				Person.Placed = Comp;
				Person.Index = I;
				Comp->GetInstanceTransform(I, Person.Home, true);
			}
		}
	}
	UE_LOG(LogZanka, Display, TEXT("ZANKA_MAKE_WAY people=%d"), People.Num());
}

bool UZankaMakeWay::FindFloor(const FVector2D& Spot, double Z, double& Out) const
{
	FHitResult Hit;
	if (!GetWorld()->LineTraceSingleByObjectType(Hit, FVector(Spot, Z + 80.), FVector(Spot, Z - 80.),
		FCollisionObjectQueryParams(ECC_WorldStatic)) || Hit.bStartPenetrating) return false;
	Out = Hit.ImpactPoint.Z;
	return true;
}

bool UZankaMakeWay::CanStand(const FPerson& Person, const FVector2D& Shift) const
{
	const FVector Home = Person.Home.GetLocation(), Chest = Home + FVector(0., 0., 100.);
	const FVector2D Spot = FVector2D(Home) + Shift;
	double Floor = 0.;
	if (!Person.Floor || !FindFloor(Spot, *Person.Floor, Floor) || FMath::Abs(Floor - *Person.Floor) > 40.) return false;
	FHitResult Hit;
	if (GetWorld()->LineTraceSingleByObjectType(Hit, Chest, Chest + FVector(Shift, 0.), FCollisionObjectQueryParams(ECC_WorldStatic)))
		return false;
	return !People.ContainsByPredicate([&](const FPerson& Other)
	{
		return &Other != &Person && FVector2D::DistSquared(FVector2D(Other.Home.GetLocation()) + Other.Step.Shift, Spot)
			< FMath::Square(FZankaStepAside::BodyCm);
	});
}

void UZankaMakeWay::Restore()
{
	for (FPerson& Person : People)
	{
		if (Person.Step.Shift.IsZero()) continue;
		if (auto* Mesh = Person.Placed.Get()) Mesh->UpdateInstanceTransform(Person.Index, Person.Home, true, false, true);
		Person.Step = FZankaStepAside{};
	}
}

void UZankaMakeWay::Tick(float Dt)
{
	Super::Tick(Dt);
	if (const auto* Live = GetWorld()->GetSubsystem<UZankaPeople>(); Live && Live->IsWalking()) return;
	const APawn* Hero = UGameplayStatics::GetPlayerPawn(GetWorld(), 0);
	if (!Hero) return;
	const FVector Feet = Hero->GetActorLocation() - FVector(0., 0., Hero->GetSimpleCollisionHalfHeight());
	const FVector2D Here(Feet), Go(Hero->GetVelocity());
	const bool bOn = CVarPeopleWay.GetValueOnGameThread() != 0;
	for (FPerson& Person : People)
	{
		const FVector Home = Person.Home.GetLocation();
		const bool bMoved = !Person.Step.Shift.IsZero();
		// 見る範囲（先 4m・後ろ 6m）の外では、戻る途中の人だけ進める。橋の上と下のように高さの違う所も外とみなす。坂の先の人は外さない。
		const double Flat = FVector2D::Distance(FVector2D(Home), Here);
		const bool bNear = bOn && Flat < 700. && FMath::Abs(Home.Z - Feet.Z) < 120. + .7 * Flat;
		if (!bNear && !bMoved) continue;
		double Floor = 0.;
		if (!Person.Floor && FindFloor(FVector2D(Home), Home.Z, Floor)) Person.Floor = Floor;
		const FVector2D Before = Person.Step.Shift;
		const bool bAside = Person.Step.Advance(FVector2D(Home), bNear ? Here : FVector2D(Home) + FVector2D(1.e5), bNear ? Go : FVector2D::ZeroVector,
			Dt, [&](const FVector2D& Shift) { return CanStand(Person, Shift); });
		if (bNear) Closest = Closest < 0. ? Person.Step.Room : FMath::Min(Closest, Person.Step.Room);
		if (Before.Equals(Person.Step.Shift, .01)) continue;
		UInstancedStaticMeshComponent* Placed = Person.Placed.Get();
		if (!Placed) continue;
		FTransform To = Person.Home;
		if (bAside)
		{
			const FVector2D Spot = FVector2D(Home) + Person.Step.Shift;
			const bool bFloor = Person.Floor && FindFloor(Spot, *Person.Floor, Floor);
			To.SetLocation(FVector(Spot, Home.Z + (bFloor ? FMath::Clamp(Floor - *Person.Floor, -40., 40.) : 0.)));
		}
		// 描き直しの印を毎コマ付けると、束ごと影を作り直して GPU が 2.4ms 重くなる（2026-12-23・帰りの鎌倉の大通り）。付けなくても位置は画面へ伝わる。
		Placed->UpdateInstanceTransform(Person.Index, To, true, false, true);
	}
}
