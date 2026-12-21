#include "ZankaArena.h"

#include "Zanka.h"
#include "ZankaCombatComponent.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "GameFramework/Controller.h"
#include "HAL/IConsoleManager.h"

void AZankaArena::SetBot(bool bOn)
{
	bBot = bOn;
	if (AZankaCharacter* Player = Hero.Get())
	{
		Player->Combat->SetDriven(bOn);
		if (!bOn)
		{
			Player->Combat->Guard(false, FVector::ZeroVector);
			Player->StopInput(true);
		}
	}
	UE_LOG(LogZanka, Display, TEXT("ZANKA_COMBAT_BOT active=%d"), int32(bOn));
}

void AZankaArena::Drive(float Dt)
{
	using ZankaCombat::EState;
	AZankaCharacter* Player = Hero.Get();
	auto* C = Player->Combat.Get();
	if (C->Down() || C->Phase() == EState::Stagger || Player->IsRolling()) return;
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
		const double Range = FVector::Dist2D(Foe->GetActorLocation(), Player->GetActorLocation());
		if (Range < Nearest)
		{
			Nearest = Range;
			Enemy = Foe;
		}
	}
	if (!Enemy) return;
	const FVector Delta = Enemy->GetActorLocation() - Player->GetActorLocation();
	const FVector Direction = Delta.GetSafeNormal2D();
	if (auto* PC = Player->GetController())
		PC->SetControlRotation(FMath::RInterpTo(PC->GetControlRotation(), FRotator(-14, Direction.Rotation().Yaw, 0), Dt, 5.f));

	// 人と同じ攻撃・予約・受け・歩行の入口を使う。体力と判定は変えない。
	C->Guard(bDefend, Direction);
	if (C->Attacking())
	{
		Player->PrepareSwordInput(Direction, C->ClipTime() >= .12f, false, Dt);
		return;
	}
	if (C->Busy() || bDefend) return;
	if (!bUsedDash && Nearest >= 295. && Nearest <= 410.)
	{
		bUsedDash = C->Attack(TEXT("Sword_Dash"), Direction);
		return;
	}
	if (Nearest <= 160.)
		Player->PrepareSwordInput(Direction, true, false, Dt);
	else
		Player->MoveInDirection(Direction, 1.f, Nearest > 300., false, Dt);
}

void AZankaArena::Pose(FName Name, float Seconds)
{
	if (!Hero.IsValid() || bDone || Hero->Combat->Down() || Hero->IsRolling()) return;
	if (Name == TEXT("off"))
	{
		if (bPose) Travel(GetWorld(), true);
		return;
	}
	if (!UZankaCombatSettings::Get().Clips.Contains(Name)) return;
	SetBot(false);
	bool bPlaced = false;
	for (const auto& Weak : Foes)
	{
		AZankaFoe* Foe = Weak.Get();
		if (!Foe || Foe->Combat->Down()) continue;
		Foe->Combat->Pose(TEXT("Sword_Block"), UZankaCombatSettings::Get().BlockPoseS);
		if (bPlaced) continue;
		Hero->SetActorTransform(Start, false, nullptr, ETeleportType::TeleportPhysics);
		Foe->SetActorLocationAndRotation(Start.GetLocation() + Hero->GetActorForwardVector() * 200.,
			FRotator(0, Start.Rotator().Yaw + 180., 0), false, nullptr, ETeleportType::TeleportPhysics);
		bPlaced = true;
	}
	bPose = bPlaced && Hero->Combat->Pose(Name, Seconds);
	if (bPose)
		UE_LOG(LogZanka, Display, TEXT("ZANKA_COMBAT_POSE move=%s clip_s=%.3f"), *Name.ToString(), Seconds);
}

#if !UE_BUILD_SHIPPING
static FAutoConsoleCommandWithWorldAndArgs ZankaCombatBot(TEXT("zanka.combat.bot"), TEXT("<1|0> 稽古場の自動操作"),
	FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World)
	{
		if (!World || !World->IsGameWorld() || Args.Num() != 1) return;
		for (TActorIterator<AZankaArena> It(World); It; ++It) It->SetBot(Args[0] == TEXT("1"));
	}));

static FAutoConsoleCommandWithWorldAndArgs ZankaCombatPose(TEXT("zanka.combat.pose"),
	TEXT("<Sword_Regular_A 0.23|off> 稽古場で姿勢を止める。off で稽古場を開き直す"),
	FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World)
	{
		if (!World || !World->IsGameWorld() || Args.IsEmpty()) return;
		if (Args[0] != TEXT("off") && (Args.Num() != 2 || !Args[1].IsNumeric())) return;
		for (TActorIterator<AZankaArena> It(World); It; ++It)
			It->Pose(FName(*Args[0]), Args.Num() > 1 ? FCString::Atof(*Args[1]) : 0.f);
	}));
#endif
