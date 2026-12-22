#include "ZankaArena.h"

#include "Zanka.h"
#include "ZankaCombatComponent.h"
#include "ZankaUi.h"
#include "ZankaWorlds.h"
#include "Engine/GameInstance.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "GameFramework/PlayerController.h"
#include "GameFramework/PlayerStart.h"
#include "Kismet/GameplayStatics.h"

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
	if (bToArena) UGameplayStatics::OpenLevel(World, TEXT("/Game/Zanka/Maps/Combat_Arena"));
	else ZankaWorlds::Travel(World, ZankaWorlds::Last());
}

FText AZankaArena::ReturnLabel()
{
	return FText::FromString(ZankaWorlds::Last() ? TEXT("来た地図へ戻る") : TEXT("序幕へ戻る"));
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
	++Group;
	if (!Squad.Spawn(*this, *Hero.Get(), Points, Group)) return false;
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
	Squad.ResetSurvivors(Points, Group);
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
		Choices.Add(FZankaUiButton{ReturnLabel(), [World] { AZankaArena::Travel(World.Get(), false); }});
		if (Ui->ShowBanner(FText::FromString(TEXT("稽古 おわり")), FText::GetEmpty(), Choices))
		{
			Hero->bInputLocked = true;
			Hero->StopInput(true);
		}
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
	if (auto* Ui = GetGameInstance()->GetSubsystem<UZankaUi>()) Squad.UpdateHud(*Ui, *Hero.Get());
	if (!Hero->Combat->Enabled())
	{
		// 確認用の体の切り替えでも、旧体に新しい敵を残さない。
		if (Group)
		{
			SetBot(false);
			for (TActorIterator<AZankaFoe> It(GetWorld()); It; ++It) It->Destroy();
			Squad = {};
			Group = Kills = 0;
			bPose = false;
			DownS = 0.f;
		}
		return;
	}
	if (bPose || Hero->IsInputLocked()) return;
	// 相打ちの撃破も復帰待ちの前に数える。
	Kills += Squad.CountDown();
	if (Hero->Combat->Down())
	{
		DownS += Dt;
		if (DownS >= UZankaCombatSettings::Get().RespawnS) Respawn();
		return;
	}
	if (!Squad.Think(*Hero.Get(), Dt))
	{
		if (Group == 3 && Kills == 6) Complete();
		else if (Group >= 3 || !SpawnGroup())
		{
			UE_LOG(LogZanka, Error, TEXT("稽古場の敵を揃えられません group=%d kills=%d"), Group, Kills);
			bDone = true;
		}
	}
	if (bBot && !bDone) Squad.Drive(*Hero.Get(), Dt);
}
