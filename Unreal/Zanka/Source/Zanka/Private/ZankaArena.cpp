#include "ZankaArena.h"

#include "Zanka.h"
#include "ZankaCombatComponent.h"
#include "ZankaUi.h"
#include "Camera/CameraComponent.h"
#include "Components/CapsuleComponent.h"
#include "Components/SkeletalMeshComponent.h"
#include "Engine/GameInstance.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "GameFramework/PlayerController.h"
#include "GameFramework/PlayerStart.h"
#include "GameFramework/SpringArmComponent.h"
#include "Kismet/GameplayStatics.h"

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

AZankaArena::AZankaArena()
{
	PrimaryActorTick.bCanEverTick = true;
	PrimaryActorTick.TickGroup = TG_PrePhysics;
}

bool AZankaArena::IsArena(const UWorld* World)
{
	return World && World->GetMapName().EndsWith(TEXT("Combat_Arena"));
}

void AZankaArena::Travel(UWorld* World, bool bToArena)
{
	if (!World) return;
	UGameplayStatics::OpenLevel(World, bToArena ? TEXT("/Game/Zanka/Maps/Combat_Arena") : TEXT("/Game/Zanka/Maps/Kamakura_Escape"));
}

bool AZankaArena::FindStarts()
{
	TActorIterator<APlayerStart> Player(GetWorld());
	if (!Player) return false;
	Start = Player->GetActorTransform();
	// 配置順やエディタの表示名が変わっても、同じ組を同じ並びで出す。
	for (int32 I = 0; I < 3; ++I)
	{
		TArray<AActor*> Found;
		UGameplayStatics::GetAllActorsWithTag(GetWorld(), FName(*FString::Printf(TEXT("Zanka:Foe%d"), I)), Found);
		if (Found.Num() != 1) return false;
		Points.Add(Found[0]->GetActorTransform());
	}
	return true;
}

bool AZankaArena::SpawnGroup()
{
	const auto& S = UZankaCombatSettings::Get();
	Foes.Reset();
	Token = {};
	++Group;
	bUsedDash = false;
	for (int32 I = 0; I < Group; ++I)
	{
		const FTransform& Mark = Points[I];
		FActorSpawnParameters Params;
		Params.SpawnCollisionHandlingOverride = ESpawnActorCollisionHandlingMethod::AdjustIfPossibleButDontSpawnIfColliding;
		// 前の組を追った主人公が出現点に立っていることがある。
		AZankaFoe* Foe = nullptr;
		for (int32 Try = 0; Try < 4 && !Foe; ++Try)
		{
			const FVector Place = Mark.GetLocation() + FVector(130 * Try, 0, 0);
			if (FVector::Dist2D(Place, Hero->GetActorLocation()) < 100.) continue;
			Foe = GetWorld()->SpawnActor<AZankaFoe>(Place, Mark.Rotator(), Params);
		}
		if (!Foe || !Foe->Combat->Enabled()) return false;
		Foe->GetCharacterMovement()->AddTickPrerequisiteActor(this);
		Foe->Brain.Start(S.Seed + Group * 10 + I);
		Foes.Add(Foe);
	}
	UE_LOG(LogZanka, Display, TEXT("ZANKA_COMBAT_GROUP group=%d seed=%d"), Group, S.Seed);
	return true;
}

void AZankaArena::Respawn()
{
	AZankaCharacter* Player = Hero.Get();
	Player->StopInput(true);
	Player->SetActorTransform(Start, false, nullptr, ETeleportType::TeleportPhysics);
	Player->Combat->ResetFight();
	if (AController* PC = Player->GetController()) PC->SetControlRotation(Start.Rotator());
	// 残った敵だけ元の出現点へ戻す。倒した人数と残りの体力を持ち越す。
	Token = {};
	for (int32 I = 0; I < Foes.Num(); ++I)
	{
		AZankaFoe* Foe = Foes[I].Get();
		if (!Foe || Foe->Combat->Down()) continue;
		Foe->Combat->CancelInput();
		Foe->StopInput(true);
		Foe->SetActorTransform(Points[I], false, nullptr, ETeleportType::TeleportPhysics);
		Foe->Brain.Start(UZankaCombatSettings::Get().Seed + Group * 10 + I);
	}
	DownS = 0.f;
	UE_LOG(LogZanka, Display, TEXT("ZANKA_COMBAT_RESPAWN player_hp=%d"), Player->Combat->HP());
}

void AZankaArena::Complete()
{
	bDone = true;
	SetBot(false);
	UE_LOG(LogZanka, Display, TEXT("ZANKA_COMBAT_COMPLETED kills=%d player_hp=%d"), Kills, Hero->Combat->HP());
	if (auto* Ui = GetGameInstance()->GetSubsystem<UZankaUi>())
	{
		const TWeakObjectPtr<UWorld> World(GetWorld());
		TArray<FZankaUiButton> Choices;
		Choices.Add(FZankaUiButton{FText::FromString(TEXT("もう一度")), [World] { AZankaArena::Travel(World.Get(), true); }});
		Choices.Add(FZankaUiButton{FText::FromString(TEXT("序幕へ戻る")), [World] { AZankaArena::Travel(World.Get(), false); }});
		if (Ui->ShowBanner(FText::FromString(TEXT("稽古 おわり")), FText::GetEmpty(), Choices))
		{
			Hero->bInputLocked = true;
			Hero->StopInput(true);
		}
	}
}

void AZankaArena::UpdateHud()
{
	if (auto* Ui = GetGameInstance()->GetSubsystem<UZankaUi>())
	{
		const auto* C = Hero->Combat.Get();
		const auto* Enemy = C->Target();
		Ui->SetHealth(C->Enabled() ? C->HP() : -1, C->MaxHP(),
			Enemy ? Enemy->Combat->HP() : -1, Enemy ? Enemy->Combat->MaxHP() : 0);
	}
}

void AZankaArena::Tick(float Dt)
{
	Super::Tick(Dt);
	if (bDone) return;
	if (!Hero.IsValid())
	{
		Hero = Cast<AZankaCharacter>(UGameplayStatics::GetPlayerPawn(GetWorld(), 0));
		if (!Hero.IsValid()) return;
		if (!FindStarts())
		{
			UE_LOG(LogZanka, Error, TEXT("稽古場の開始位置か敵の出現点がありません"));
			bDone = true;
			return;
		}
		if (auto* PC = Hero->GetController()) AddTickPrerequisiteActor(PC);
		Hero->Combat->SetDriven(bBot);
		Hero->GetCharacterMovement()->AddTickPrerequisiteActor(this);
	}
	UpdateHud();
	if (!Hero->Combat->Enabled())
	{
		// 確認用の体の切り替えでも、旧体に新しい敵を残さない。
		if (Group)
		{
			SetBot(false);
			for (TActorIterator<AZankaFoe> It(GetWorld()); It; ++It) It->Destroy();
			Foes.Reset();
			Group = Kills = 0;
			bPose = false;
			DownS = 0.f;
		}
		return;
	}
	if (bPose || Hero->IsInputLocked()) return;
	// 相打ちでも、主人公の復帰を待つ間に敵が消える前に数える。
	for (int32 I = 0; I < Foes.Num(); ++I)
	{
		AZankaFoe* Foe = Foes[I].Get();
		if (!Foe || !Foe->Combat->Down()) continue;
		Token.Release(I);
		Foes[I].Reset();
		++Kills;
	}
	if (Hero->Combat->Down())
	{
		DownS += Dt;
		if (DownS >= UZankaCombatSettings::Get().RespawnS) Respawn();
		return;
	}
	bool bAlive = false;
	for (int32 I = 0; I < Foes.Num(); ++I)
	{
		AZankaFoe* Foe = Foes[I].Get();
		if (!Foe) continue;
		bAlive = true;
		Foe->Think(*Hero.Get(), Token, I, Dt);
	}
	if (!bAlive)
	{
		if (Group == 3 && Kills == 6) Complete();
		else if (Group >= 3 || !SpawnGroup())
		{
			UE_LOG(LogZanka, Error, TEXT("稽古場の敵を揃えられません group=%d kills=%d"), Group, Kills);
			bDone = true;
		}
	}
	if (bBot && !bDone) Drive(Dt);
}
