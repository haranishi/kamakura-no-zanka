#include "ZankaSquad.h"

#include "Zanka.h"
#include "ZankaCombatComponent.h"
#include "ZankaSafeReturnComponent.h"
#include "ZankaSettings.h"
#include "ZankaUi.h"
#include "Camera/CameraComponent.h"
#include "CollisionQueryParams.h"
#include "CollisionShape.h"
#include "Components/CapsuleComponent.h"
#include "Components/SkeletalMeshComponent.h"
#include "Engine/HitResult.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "GameFramework/Controller.h"
#include "GameFramework/SpringArmComponent.h"

// 引数を省くと細かい面を調べるので、物の中では何にも当たらない。人物の移動と同じ、簡易の形で調べる。
static FCollisionQueryParams ZankaSimpleShapes()
{
	return FCollisionQueryParams(SCENE_QUERY_STAT(ZankaFoeFloor), false);
}

// 真下の歩ける足場。物の中からは探さない。
static bool FindZankaFloor(const AZankaCharacter& Hero, FVector Place, double Down, FVector& Floor)
{
	FHitResult Hit;
	if (!Hero.GetWorld()->LineTraceSingleByObjectType(Hit, Place + FVector(0, 0, 350), Place - FVector(0, 0, Down),
			FCollisionObjectQueryParams(ECC_WorldStatic), ZankaSimpleShapes())
		|| Hit.bStartPenetrating || Hit.ImpactNormal.Z < Hero.GetCharacterMovement()->GetWalkableFloorZ()) return false;
	Floor = Hit.ImpactPoint;
	return true;
}

// 主人公の周りで、間に壁の無い空いた足場を、Toward の側から順に探す。
static bool FindZankaFoeFloor(const AZankaCharacter& Hero, FVector Toward, FVector& Center)
{
	const UWorld* World = Hero.GetWorld();
	const FVector Here = Hero.GetActorLocation();
	const double Yaw = (Toward - Here).Rotation().Yaw;
	const float Half = UZankaSettings::Get()->CapsuleHalfHeightCm;
	const FCollisionShape Shape = FCollisionShape::MakeCapsule(Hero.GetCapsuleComponent()->GetScaledCapsuleRadius(), Half);
	for (const double Gap : { 800., 450. })
	{
		for (int32 I = 0; I < 8; ++I)
		{
			const double Turn = (I + 1) / 2 * (I % 2 ? 45. : -45.);
			if (!FindZankaFloor(Hero, Here + FRotator(0, Yaw + Turn, 0).Vector() * Gap, 350., Center)) continue;
			Center.Z += Half + 5.;
			if (!World->LineTraceTestByObjectType(Here, Center, FCollisionObjectQueryParams(ECC_WorldStatic), ZankaSimpleShapes())
				&& !World->OverlapBlockingTestByChannel(Center, FQuat::Identity, ECC_Pawn, Shape, ZankaSimpleShapes())) return true;
		}
	}
	return false;
}

AZankaFoe::AZankaFoe()
{
	AutoPossessAI = EAutoPossessAI::Disabled;
	GetCharacterMovement()->bRunPhysicsWithNoController = true;
	GetCapsuleComponent()->SetCollisionResponseToChannel(ECC_Pawn, ECR_Block);
	GetCapsuleComponent()->SetCollisionResponseToChannel(ECC_Camera, ECR_Ignore);
	GetMesh()->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	CameraBoom->bDoCollisionTest = false;
	FollowCamera->SetAutoActivate(false);
}

void AZankaFoe::Think(AZankaCharacter& Hero, ZankaCombat::FToken& Token, int32 Slot, float Dt)
{
	using namespace ZankaCombat;
	const auto& S = UZankaCombatSettings::Get();
	const FVector Delta = Hero.GetActorLocation() - GetActorLocation();
	const float Distance = Delta.Size2D();
	const FVector Forward = Delta.GetSafeNormal2D();
	const FVector Side(-Forward.Y * Brain.Side, Forward.X * Brain.Side, 0.);
	const EPlan Plan = Brain.Decide(Dt, Distance, Combat->Phase(), Token, Slot, S);
	if (Plan == EPlan::Wait || Combat->Down()) return;
	if (Plan == EPlan::Strike)
	{
		if (Combat->Phase() == EState::Windup)
		{
			if (!Combat->Attack(FBrain::ChooseMove(Distance, S), Forward))
				Combat->CancelInput();
		}
		return;
	}
	if (Plan == EPlan::Windup)
	{
		if (!Combat->Busy()) Combat->Windup(Forward);
		return;
	}

	FVector Direction = Forward;
	float Speed = S.FoeWalkCmS;
	switch (Plan)
	{
	case EPlan::Approach:
		if (Distance > Brain.Reach(S) + 180.f) Speed = S.FoeRunCmS;
		break;
	case EPlan::Ready:
		// 間合いに入った最後の一歩で足を止め、予備動作の間は追尾しない。
		if (Distance <= S.StandCm - GetCapsuleComponent()->GetScaledCapsuleRadius() || Distance >= S.ThrustFromCm)
		{
			StopInput(true);
			SetActorRotation(Forward.Rotation());
			return;
		}
		break;
	case EPlan::Retreat:
		Direction = -Forward;
		break;
	case EPlan::Circle:
	{
		const float Middle = (S.OrbitMinCm + S.OrbitMaxCm) * .5f;
		const float Width = FMath::Max(1.f, Middle - S.OrbitMinCm);
		Direction = (Side + Forward * FMath::Clamp((Distance - Middle) / Width, -4.f, 4.f)).GetSafeNormal2D();
		Speed = Distance > S.OrbitMaxCm + 140.f ? S.FoeRunCmS : S.OrbitCmS;
		break;
	}
	default: return;
	}
	// カプセルの押し合いに入る前に脇へ避ける。壁際でも札を持つ一人が正面へ出られるようにする。
	for (TActorIterator<AZankaFoe> It(GetWorld()); It; ++It)
	{
		if (*It == this || It->Combat->Down()) continue;
		const FVector Offset = GetActorLocation() - It->GetActorLocation();
		if (Offset.Size2D() < 115.)
			Direction += Offset.GetSafeNormal2D() + Side * .65;
	}
	auto* Move = GetCharacterMovement();
	Move->MaxWalkSpeed = Speed;
	Move->MaxAcceleration = 1200.f;
	Move->BrakingDecelerationWalking = 1600.f;
	const FVector Facing = Plan == EPlan::Circle ? Direction : Forward;
	SetActorRotation(FMath::RInterpConstantTo(GetActorRotation(), Facing.Rotation(), Dt, 480.f));
	AddMovementInput(Direction.GetSafeNormal2D(), 1.f, true);
}

void FZankaSquadState::Begin(int32 Count)
{
	Token = {};
	Defeated.Init(false, Count);
	Kills = 0;
}

bool FZankaSquadState::MarkDown(int32 Slot)
{
	if (!Defeated.IsValidIndex(Slot) || Defeated[Slot]) return false;
	Defeated[Slot] = true;
	Token.Release(Slot);
	++Kills;
	return true;
}

bool FZankaSquad::Spawn(AActor& Host, AZankaCharacter& Hero, const TArray<FTransform>& Points, int32 Count, bool bOnRoad)
{
	if (Count <= 0 || Count > Points.Num()) return false;
	const auto& S = UZankaCombatSettings::Get();
	UWorld* World = Host.GetWorld();
	Foes.Reset();
	State.Begin(Count);
	bUsedDash = false;
	bRoad = bOnRoad;
	for (int32 I = 0; I < Count; ++I)
	{
		const FTransform& Mark = Points[I];
		FActorSpawnParameters Params;
		Params.SpawnCollisionHandlingOverride = ESpawnActorCollisionHandlingMethod::AdjustIfPossibleButDontSpawnIfColliding;
		// 主人公が出現点に立っている場合も、道では道に沿ってずらす。
		AZankaFoe* Foe = nullptr;
		for (int32 Try = 0; Try < 4 && !Foe; ++Try)
		{
			FVector Place = Mark.GetLocation() + (bOnRoad ? Mark.Rotator().Vector() : FVector::ForwardVector) * (130. * Try);
			if (FVector::Dist2D(Place, Hero.GetActorLocation()) < 100.) continue;
			if (bOnRoad)
			{
				if (!FindZankaFloor(Hero, Place, 1050., Place)) continue;
				Place.Z += UZankaSettings::Get()->CapsuleHalfHeightCm + 5.;
			}
			Foe = World->SpawnActor<AZankaFoe>(Place, Mark.Rotator(), Params);
		}
		// 出現点が木や人でふさがったままだと、戦いが始まらず道も開かない。
		if (FVector Center; !Foe && bOnRoad && FindZankaFoeFloor(Hero, Mark.GetLocation(), Center))
			Foe = World->SpawnActor<AZankaFoe>(Center,
				(Hero.GetActorLocation() - Center).GetSafeNormal2D().Rotation(), Params);
		if (!Foe || !Foe->Combat->Enabled())
		{
			if (Foe) Foe->Destroy();
			Destroy();
			return false;
		}
		Foe->GetCharacterMovement()->AddTickPrerequisiteActor(&Host);
		Foe->Brain.Start(S.Seed + Count * 10 + I);
		Foes.Add(Foe);
	}
	return true;
}

void FZankaSquad::ResetSurvivors(const TArray<FTransform>& Points, int32 Group)
{
	// 残った敵だけ元の出現点へ戻す。倒した人数と残りの体力を持ち越す。
	State.Token = {};
	for (int32 I = 0; I < Foes.Num(); ++I)
	{
		AZankaFoe* Foe = Foes[I].Get();
		if (!Foe || Foe->Combat->Down()) continue;
		Foe->Combat->CancelInput();
		Foe->StopInput(true);
		Foe->SetActorTransform(Points[I], false, nullptr, ETeleportType::TeleportPhysics);
		Foe->Brain.Start(UZankaCombatSettings::Get().Seed + Group * 10 + I);
	}
}

int32 FZankaSquad::CountDown(TArray<TWeakObjectPtr<AZankaFoe>>* Fallen)
{
	int32 NewKills = 0;
	for (int32 I = 0; I < Foes.Num(); ++I)
	{
		AZankaFoe* Foe = Foes[I].Get();
		if (!Foe || !Foe->Combat->Down() || !State.MarkDown(I)) continue;
		++NewKills;
		if (Fallen)
		{
			Foe->SetLifeSpan(0.f);
			Fallen->Add(Foe);
		}
	}
	return NewKills;
}

bool FZankaSquad::Think(AZankaCharacter& Hero, float Dt)
{
	bool bAlive = false;
	for (int32 I = 0; I < Foes.Num(); ++I)
	{
		AZankaFoe* Foe = Foes[I].Get();
		if (!Foe || Foe->Combat->Down()) continue;
		bAlive = true;
		if (bRoad) Unstick(*Foe, I, Hero, Dt);
		Foe->Think(Hero, State.Token, I, Dt);
	}
	return bAlive;
}

void FZankaSquad::Unstick(AZankaFoe& Foe, int32 Slot, AZankaCharacter& Hero, float Dt)
{
	// 敵は経路を探さない。家や崖の向こうで止まったまま残ると、倒せずに道が開かない。
	const FVector Here = Foe.GetActorLocation();
	const FVector Delta = Hero.GetActorLocation() - Here;
	if ((Delta.Size2D() < StuckDistanceCm && FMath::Abs(Delta.Z) < 300.) || FVector::Dist2D(Here, Foe.Rest) > 150.)
	{
		Foe.Rest = Here;
		Foe.RestS = 0.f;
		return;
	}
	FVector Center;
	if ((Foe.RestS += Dt) < StuckSeconds || !FindZankaFoeFloor(Hero, Here, Center)) return;
	State.Token.Release(Slot);
	Foe.Combat->CancelInput();
	Foe.StopInput(true);
	Foe.SetActorLocationAndRotation(Center, (Hero.GetActorLocation() - Center).GetSafeNormal2D().Rotation(),
		false, nullptr, ETeleportType::TeleportPhysics);
	Foe.SafeReturn->Restart();
	Foe.Rest = Center;
	Foe.RestS = 0.f;
	UE_LOG(LogZanka, Display, TEXT("ZANKA_FOE_RETURN slot=%d dist=%.0f"), Slot, Delta.Size());
}

void FZankaSquad::Destroy()
{
	for (const auto& Weak : Foes)
		if (AZankaFoe* Foe = Weak.Get()) Foe->Destroy();
	Foes.Reset();
	State.Begin(0);
}

void FZankaSquad::UpdateHud(UZankaUi& Ui, const AZankaCharacter& Hero)
{
	const auto* C = Hero.Combat.Get();
	const auto* Enemy = C->Target();
	Ui.SetHealth(C->Enabled() ? C->HP() : -1, C->MaxHP(),
		Enemy ? Enemy->Combat->HP() : -1, Enemy ? Enemy->Combat->MaxHP() : 0);
}

void FZankaSquad::Drive(AZankaCharacter& Player, float Dt)
{
	using ZankaCombat::EState;
	auto* C = Player.Combat.Get();
	if (C->Down() || C->Phase() == EState::Stagger || Player.IsRolling()) return;
	AZankaFoe* Enemy = nullptr;
	double Nearest = TNumericLimits<double>::Max();
	bool bDefend = false;
	for (const auto& Weak : Foes)
	{
		AZankaFoe* Foe = Weak.Get();
		if (!Foe || Foe->Combat->Down()) continue;
		const auto* Threat = Foe->Combat.Get();
		if (Threat->Phase() == EState::Windup || (Threat->Attacking() &&
			Threat->ClipTime() < (Threat->ActionName() == TEXT("Sword_Dash") ? .55f : .39f)))
		{
			Enemy = Foe;
			bDefend = true;
			break;
		}
		const double Range = FVector::Dist2D(Foe->GetActorLocation(), Player.GetActorLocation());
		if (Range < Nearest)
		{
			Nearest = Range;
			Enemy = Foe;
		}
	}
	if (!Enemy) return;
	const FVector Delta = Enemy->GetActorLocation() - Player.GetActorLocation();
	const FVector Direction = Delta.GetSafeNormal2D();
	if (auto* PC = Player.GetController())
		PC->SetControlRotation(FMath::RInterpTo(PC->GetControlRotation(), FRotator(-14, Direction.Rotation().Yaw, 0), Dt, 5.f));

	// 人と同じ攻撃・予約・受け・歩行の入口を使う。体力と判定は変えない。
	C->Guard(bDefend, Direction);
	if (C->Attacking())
	{
		Player.PrepareSwordInput(Direction, C->ClipTime() >= .12f, false, Dt);
		return;
	}
	if (C->Busy() || bDefend) return;
	if (!bUsedDash && Nearest >= 295. && Nearest <= 410.)
	{
		bUsedDash = C->Attack(TEXT("Sword_Dash"), Direction);
		return;
	}
	if (Nearest <= 160.)
		Player.PrepareSwordInput(Direction, true, false, Dt);
	else
		Player.MoveInDirection(Direction, 1.f, Nearest > 300., false, Dt);
}
