#include "ZankaStoryDirector.h"

#include "Ui/ZankaUiMath.h"
#include "Zanka.h"
#include "ZankaCharacter.h"
#include "ZankaCombatComponent.h"
#include "ZankaMotionMath.h"
#include "ZankaNpc.h"
#include "ZankaSafeReturnComponent.h"
#include "ZankaSettings.h"
#include "ZankaUi.h"
#include "ZankaWalkBot.h"
#include "AssetCompilingManager.h"
#include "Camera/CameraComponent.h"
#include "CollisionQueryParams.h"
#include "Components/CapsuleComponent.h"
#include "Engine/GameInstance.h"
#include "Engine/HitResult.h"
#include "Engine/World.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "GameFramework/Controller.h"
#include "GameFramework/PlayerController.h"
#include "GameFramework/SpringArmComponent.h"
#include "Kismet/GameplayStatics.h"
#include "HAL/IConsoleManager.h"
#include "Misc/CommandLine.h"
#include "Misc/Paths.h"
#include "UnrealClient.h"

// 試験用: 1 なら、始まりの幕（つづきから／はじめから）を出さずに、保存があれば「つづきから」を自動で選ぶ。
static TAutoConsoleVariable<int32> CVarStoryAuto(TEXT("zanka.story.auto"), 0,
	TEXT("1 = auto-select Resume at the start menu (tests only)"), ECVF_Default);

// 試験用: 1 なら、会話・字幕・目的・幕が変わるたびに、画面（UI を含む）を Saved/Evidence/ui_<番号>_<種類>.png へ撮る。
static TAutoConsoleVariable<int32> CVarStoryShots(TEXT("zanka.story.shots"), 0,
	TEXT("1 = save a screenshot including UI whenever the dialogue/caption/objective/banner changes (tests only)"), ECVF_Default);

// 試験用: 1 なら、5 秒ごとに主人公と二人の位置・距離を ZANKA_STORY_STATE として記録する。
static TAutoConsoleVariable<int32> CVarStoryLog(TEXT("zanka.story.log"), 0,
	TEXT("1 = log hero/NPC positions every 5 seconds (tests only)"), ECVF_Default);

static TAutoConsoleVariable<int32> CVarStoryEncounters(TEXT("zanka.story.encounters"), 1,
	TEXT("0 = 序幕の戦いを省く"), ECVF_Default);

static void UiShot(const TCHAR* Kind)
{
	static int32 Count = 0;
	if (CVarStoryShots.GetValueOnGameThread() == 0) return;
	const FString File = FPaths::ConvertRelativePathToFull(FPaths::Combine(FPaths::ProjectSavedDir(), TEXT("Evidence"),
		FString::Printf(TEXT("ui_%02d_%s.png"), ++Count, Kind)));
	FScreenshotRequest::RequestScreenshot(File, /*bInShowUI=*/true, /*bAddFilenameSuffix=*/false);
	UE_LOG(LogZanka, Display, TEXT("ZANKA_SHOT_UI %s"), *File);
}

AZankaStoryDirector::AZankaStoryDirector()
{
	PrimaryActorTick.bCanEverTick = true;
	PrimaryActorTick.TickGroup = TG_PrePhysics;
}

void AZankaStoryDirector::Lock(bool bLocked)
{
	if (Hero->bInputLocked == bLocked) return;
	Hero->bInputLocked = bLocked;
	if (bLocked) Hero->StopInput(true);
}

void AZankaStoryDirector::InteractPressed()
{
	if (Stage == EStage::Play && !Ui->IsPauseOpen() && !Ui->IsBannerOpen()) bPressed = true;
}

void AZankaStoryDirector::ReturnedToSafe()
{
	Flow.ResetTrail();
}

void AZankaStoryDirector::BindHero(AZankaCharacter* Player)
{
	ResetConversationCamera();
	if (IsValid(Hero.Get()))
	{
		Hero->GetCharacterMovement()->RemoveTickPrerequisiteActor(this);
		Hero->OnInteractPressed.RemoveDynamic(this, &AZankaStoryDirector::InteractPressed);
		if (Hero->SafeReturn)
			Hero->SafeReturn->OnReturnedToSafe.RemoveDynamic(this, &AZankaStoryDirector::ReturnedToSafe);
	}
	Hero = Player;
	bPressed = false;
	Flow.ResetTrail();
	if (!Hero) return;
	if (auto* PC = Hero->GetController()) AddTickPrerequisiteActor(PC);
	Hero->GetCharacterMovement()->AddTickPrerequisiteActor(this);
	Hero->OnInteractPressed.AddUniqueDynamic(this, &AZankaStoryDirector::InteractPressed);
	if (Hero->SafeReturn)
		Hero->SafeReturn->OnReturnedToSafe.AddUniqueDynamic(this, &AZankaStoryDirector::ReturnedToSafe);
}

void AZankaStoryDirector::InitializeStory()
{
	auto* Player = Cast<AZankaCharacter>(UGameplayStatics::GetPlayerPawn(this, 0));
	if (!IsValid(Player) || !GetGameInstance()) return;
	// The existing unattended walking route has no player to dismiss a banner.
	if ((AZankaWalkBot::IsDriving(Player) && !AZankaWalkBot::IsStoryDriving(Player))
		|| FString(FCommandLine::Get()).Contains(TEXT("zanka.walkbot.start")))
	{
		SetActorTickEnabled(false);
		return;
	}
	Ui = GetGameInstance()->GetSubsystem<UZankaUi>();
	if (!Ui || !FZankaStoryData::Load(Story))
	{
		UE_LOG(LogZanka, Error, TEXT("Cannot initialize prologue UI or story data"));
		SetActorTickEnabled(false);
		return;
	}
	BindHero(Player);
	StartLocation = Hero->GetActorLocation();
	StartYaw = Hero->GetActorRotation().Yaw;
	// 準備（テクスチャ・シェーダーなど）が終わるまで幕で覆う。終わったら FinishWarmup が保存を調べて、始まりの幕か序幕を出す。
	Stage = EStage::Warmup;
	Lock(true);
	Ui->ShowCurtain(FText::FromString(TEXT("読み込み中")));
}

void AZankaStoryDirector::TickWarmup(float DeltaSeconds)
{
	// 準備の残りが 0 になって 0.5 秒続くまで待つ。長くても 2 分で打ち切る（初回の用意は時間がかかる）。
	constexpr float MinSeconds = 1.f;
	constexpr float MaxSeconds = 120.f;
	WarmClock += DeltaSeconds;
	const int32 Remaining = FAssetCompilingManager::Get().GetNumRemainingAssets();
	WarmQuiet = Remaining == 0 ? WarmQuiet + DeltaSeconds : 0.f;
	if (Remaining != WarmShown)
	{
		WarmShown = Remaining;
		Ui->ShowCurtain(Remaining > 0
			? FText::Format(FText::FromString(TEXT("読み込み中　残り {0}（初回は時間がかかります）")), FText::AsNumber(Remaining))
			: FText::FromString(TEXT("読み込み中")));
	}
	if ((WarmClock < MinSeconds || WarmQuiet < .5f) && WarmClock < MaxSeconds) return;
	UE_LOG(LogZanka, Display, TEXT("ZANKA_STORY warmup done in %.1f s remaining=%d"), WarmClock, Remaining);
	Ui->HideCurtain(1.f);
	FinishWarmup();
}

void AZankaStoryDirector::FinishWarmup()
{
	EZankaLoad Status = FZankaSave::Read(Story, Checkpoint);
	if (Status == EZankaLoad::Ready && Story.DoneAt(Checkpoint.Beat) == 0
		&& FVector::Dist(Checkpoint.Hero, StartLocation) > 150.) Status = EZankaLoad::Invalid;
	if (Status == EZankaLoad::Ready)
	{
		ShowMenu(false);
		return;
	}
	if (Status == EZankaLoad::Invalid)
		Ui->ShowToast(FText::FromString(TEXT("保存の記録を読めませんでした。最初から始めます")), 5.f);
	Start(false);
}

void AZankaStoryDirector::ShowMenu(bool bEnd)
{
	ResetConversationCamera();
	Stage = bEnd ? EStage::End : EStage::Menu;
	TArray<FZankaUiButton> Buttons;
	const TWeakObjectPtr<AZankaStoryDirector> Weak(this);
	auto Add = [&Buttons, Weak](const TCHAR* Label, EStage Choice)
	{
		Buttons.Add(FZankaUiButton{FText::FromString(Label), [Weak, Choice]()
		{
			// Process next tick, after Slate has closed the previous banner.
			if (auto* Self = Weak.Get()) Self->Stage = Choice;
		}});
	};
	if (bEnd)
	{
		Add(TEXT("はじめから遊ぶ"), EStage::Restart);
		Add(TEXT("閉じる"), EStage::Closed);
	}
	else
	{
		Add(TEXT("つづきから"), EStage::Resume);
		Add(TEXT("はじめから"), EStage::Restart);
	}
	const bool bShown = Ui->ShowBanner(FText::FromString(bEnd ? FString(TEXT("序幕　おわり")) : Story.Title),
		FText::GetEmpty(), Buttons);
	Lock(bShown);
	if (!bShown) return;
	UiShot(bEnd ? TEXT("end") : TEXT("menu"));
}

bool AZankaStoryDirector::PlaceHero(FVector Location, double Yaw, bool bAtFeet)
{
	AController* Controller = Hero->GetController();
	if (!Controller) return false;
	const FRotator Facing(0, Yaw, 0);
	if (bAtFeet || FVector::Dist2D(Location, Hero->GetActorLocation()) > 100.)
	{
		// A fresh pawn starts SafeReturn's floor history at the checkpoint.
		// Teleporting the old one downhill would immediately trigger fall recovery.
		FHitResult Hit;
		if (!GetWorld()->LineTraceSingleByObjectType(Hit, Location + FVector(0, 0, bAtFeet ? 350 : 50),
			Location - FVector(0, 0, bAtFeet ? 1050 : 300), FCollisionObjectQueryParams(ECC_WorldStatic))) return false;
		// 出し直す主人公は立っている。屈んだまま終えた体の高さで置くと、地面に埋まる。
		Location.Z = Hit.ImpactPoint.Z + UZankaSettings::Get()->CapsuleHalfHeightCm + 5.;
		FActorSpawnParameters Params;
		Params.SpawnCollisionHandlingOverride = ESpawnActorCollisionHandlingMethod::AdjustIfPossibleButDontSpawnIfColliding;
		AZankaCharacter* Replacement = GetWorld()->SpawnActor<AZankaCharacter>(Location, Facing, Params);
		if (!Replacement) return false;
		Controller->Possess(Replacement);
		if (Controller->GetPawn() != Replacement)
		{
			Replacement->Destroy();
			Controller->Possess(Hero.Get());
			return false;
		}
		AZankaCharacter* Previous = Hero.Get();
		AZankaWalkBot::TransferStory(*Previous, *Replacement);
		BindHero(Replacement);
		Previous->Destroy();
	}
	else Hero->SetActorRotation(Facing);
	Controller->SetControlRotation(Facing);
	return true;
}

void AZankaStoryDirector::Start(bool bResume)
{
	const bool bRestart = Stage == EStage::Restart;
	if (bResume && !PlaceHero(Checkpoint.Hero, Checkpoint.Yaw, !Checkpoint.Encounter.IsEmpty()))
	{
		Ui->ShowToast(FText::FromString(TEXT("保存の記録を読めませんでした。最初から始めます")), 5.f);
		bResume = false;
	}
	if (!bResume)
	{
		if (bRestart && !PlaceHero(StartLocation, StartYaw))
		{
			Ui->ShowToast(FText::FromString(TEXT("出発地点に戻れませんでした")), 4.f);
			ShowMenu(!Checkpoint.Beat.IsEmpty() && Story.DoneAt(Checkpoint.Beat) == Story.Stops.Num());
			return;
		}
		if (bRestart && !FZankaSave::Discard())
			Ui->ShowToast(FText::FromString(TEXT("保存の記録を消せませんでした")), 4.f);
		Checkpoint = FZankaSave();
	}
	const int32 Done = bResume ? Story.DoneAt(Checkpoint.Beat) : 0;
	Flow.Begin(Story, Done, Checkpoint.Played, Checkpoint.Cleared, Checkpoint.Encounter);
	if (Done > 0 && !Checkpoint.Encounter.IsEmpty())
	{
		// 帰路で再開した二人を寺に置き去りにしない。
		const auto& Joins = Story.Stops[Done - 1].Joins;
		const FVector Here = Hero->GetActorLocation();
		for (int32 I = 0; I < Joins.Num(); ++I)
		{
			AZankaNpc* Person = AZankaNpc::Place(GetWorld(), Story, Joins[I], Here);
			if (!Person) continue;
			const double Gap = FZankaStoryFlow::FollowGapCm + I * FZankaStoryFlow::FollowStepCm;
			Person->Rescue(Here - Hero->GetActorForwardVector() * Gap, Here);
			People.Add(Joins[I], Person);
		}
	}
	bLoggedBodySkip = false;
	bPressed = false;
	Stage = EStage::Play;
}

void AZankaStoryDirector::ClearFallen(bool bAll)
{
	for (int32 I = Fallen.Num() - 1; I >= 0; --I)
	{
		if (AZankaFoe* Foe = Fallen[I].Get())
		{
			if (!bAll && FVector::Dist2D(Hero->GetActorLocation(), Foe->GetActorLocation()) < 6000.) continue;
			Foe->Destroy();
		}
		Fallen.RemoveAtSwap(I);
	}
}

bool AZankaStoryDirector::TickEncounter(const FZankaEncounter& Fight, bool bStarted, float Seconds)
{
	auto LogState = [this, &Fight](const TCHAR* State)
	{
		UE_LOG(LogZanka, Display, TEXT("ZANKA_STORY_ENCOUNTER id=%s state=%s foes=%d hp=%d"),
			*Fight.Id, State, Fight.Foes.Num(), Hero->Combat->HP());
	};
	const bool bCanFight = Hero->Combat->Enabled();
	if (!bCanFight || CVarStoryEncounters.GetValueOnGameThread() == 0)
	{
		Squad.Destroy();
		if (Hero->Combat->Down()) Hero->Combat->ResetFight();
		if (bCanFight || !bLoggedBodySkip) LogState(TEXT("skipped"));
		if (!bCanFight) bLoggedBodySkip = true;
		return true;
	}
	if (bStarted)
	{
		Ui->HideCaption();
		DownS = SpawnWait = 0.f;
		bRetry = false;
	}
	AZankaWalkBot::SetFighting(*Hero, true);
	Squad.UpdateHud(*Ui, *Hero);
	if (SpawnWait > 0.f && (SpawnWait -= Seconds) > 0.f) return false;
	Squad.CountDown(&Fallen);
	if (Hero->Combat->Down())
	{
		// 相打ちも全員そろえてやり直す。
		DownS += Seconds;
		if (!Hero->Combat->DownPoseFinished() || DownS < UZankaCombatSettings::Get().RespawnS) return false;
		Squad.Destroy();
		if (!PlaceHero(Fight.Retry.GetLocation(), Fight.Retry.Rotator().Yaw, true))
		{
			UE_LOG(LogZanka, Error, TEXT("戦いの再開位置に戻れません id=%s"), *Fight.Id);
			SpawnWait = 1.f;
			return false;
		}
		Hero->Combat->ResetFight();
		AZankaWalkBot::SetFighting(*Hero, true);
		Flow.RetryEncounter();
		DownS = 0.f;
		bRetry = true;
	}
	if (Squad.Cleared())
	{
		LogState(TEXT("cleared"));
		Squad = {};
		return true;
	}
	if (Squad.Members().IsEmpty())
	{
		if (!Squad.Spawn(*this, *Hero, Fight.Foes, Fight.Foes.Num(), true))
		{
			// 足場が一時的にふさがっても、撃破扱いにしない。
			UE_LOG(LogZanka, Error, TEXT("道中の敵を揃えられません id=%s"), *Fight.Id);
			SpawnWait = 1.f;
			return false;
		}
		LogState(bRetry ? TEXT("retry") : TEXT("start"));
	}
	else if (!Squad.Think(*Hero, Seconds))
	{
		UE_LOG(LogZanka, Error, TEXT("撃破前に敵が消えました id=%s"), *Fight.Id);
		Squad.Destroy();
		bRetry = true;
		return false;
	}
	if (Hero->Combat->IsDriven()) Squad.Drive(*Hero, Seconds);
	return false;
}

void AZankaStoryDirector::UpdatePeople(const FZankaStoryFrame& Frame, float Seconds)
{
	for (auto It = People.CreateIterator(); It; ++It)
	{
		if (Frame.Visible.Contains(It.Key()) && IsValid(It.Value().Get())) continue;
		if (IsValid(It.Value().Get())) It.Value()->Destroy();
		It.RemoveCurrent();
	}
	const FVector Here = Hero->GetActorLocation();
	for (const FString& Id : Frame.Visible)
	{
		auto& Person = People.FindOrAdd(Id);
		if (!Person) Person = AZankaNpc::Place(GetWorld(), Story, Id, Here);
		if (!Person) continue;
		if (Frame.bEncounterStarted) Person->GetCharacterMovement()->StopMovementImmediately();
		if (const FVector* Site = Frame.RescueTargets.Find(Id))
		{
			const double Distance = FVector::Dist2D(Person->GetActorLocation(), Here);
			if (Person->Rescue(*Site, Here))
			{
				Flow.ConfirmRescue(Id);
				UE_LOG(LogZanka, Display, TEXT("ZANKA_STORY_RESCUE who=%s dist=%.0f"), *Id, Distance);
				continue;
			}
		}
		Person->Guide(Frame.FollowTargets.Find(Id), Here, Seconds);
	}
}

void AZankaStoryDirector::Present(const FZankaStoryFrame& Frame)
{
	if (!Frame.bCompleted) Lock(Frame.Dialogue != nullptr);
	auto Speaker = [this](const FZankaStoryLine& L) { return FText::FromString(Story.Cast.FindChecked(L.Who)); };
	if (OnScreen != Frame.Dialogue)
	{
		const bool bStarted = OnScreen == nullptr;
		OnScreen = Frame.Dialogue;
		if (OnScreen)
		{
			UE_LOG(LogZanka, Display, TEXT("ZANKA_STORY line %s: %s"), *Speaker(*OnScreen).ToString(), *OnScreen->Text);
			Ui->ShowDialogue(Speaker(*OnScreen), FText::FromString(OnScreen->Text), Frame.bLast);
			if (bStarted) AimConversationCamera();
			UiShot(TEXT("line"));
		}
		else
		{
			Ui->HideDialogue();
			if (bFrameConversation) bRestoreCamera = true;
			bFrameConversation = false;
			bHasLastRestoredPitch = false;
		}
	}
	if (Frame.Caption)
	{
		UE_LOG(LogZanka, Display, TEXT("ZANKA_STORY caption %s: %s"), *Speaker(*Frame.Caption).ToString(), *Frame.Caption->Text);
		Ui->ShowCaption(Speaker(*Frame.Caption), FText::FromString(Frame.Caption->Text), Frame.CaptionSeconds);
		UiShot(TEXT("caption"));
	}
	if (Frame.Objective != Objective)
	{
		Objective = Frame.Objective;
		UE_LOG(LogZanka, Display, TEXT("ZANKA_STORY objective %s"), *Objective);
		Ui->SetObjective(FText::FromString(Objective));
		if (!Objective.IsEmpty()) UiShot(TEXT("objective"));
	}
	if (Frame.Prompt != Prompt)
	{
		Prompt = Frame.Prompt;
		Ui->SetPrompt(FText::FromString(Prompt));
	}
	if (Frame.bCompleted)
	{
		UE_LOG(LogZanka, Display, TEXT("ZANKA_STORY_COMPLETED"));
		ShowMenu(true);
	}
}

void AZankaStoryDirector::AimConversationCamera()
{
	// 近く（10m 以内）にいる人の中心を相手とみなす。語りだけで近くに誰もいなければ、カメラは動かさない。
	const FVector2D HeroPos(Hero->GetActorLocation());
	FVector2D Sum = FVector2D::ZeroVector;
	int32 Count = 0;
	for (const auto& Pair : People)
	{
		if (!IsValid(Pair.Value.Get())) continue;
		const FVector2D Place(Pair.Value->GetActorLocation());
		if (FVector2D::Distance(Place, HeroPos) > 1000.) continue;
		Sum += Place;
		++Count;
	}
	const APlayerController* Controller = UGameplayStatics::GetPlayerController(this, 0);
	bFrameConversation = Count > 0 && Controller;
	if (!bFrameConversation) return;
	if (!bHasSavedCameraPitch)
	{
		const UZankaSettings& S = *UZankaSettings::Get();
		SavedCameraPitch = FMath::Clamp(float(FRotator::NormalizeAxis(Controller->GetControlRotation().Pitch)),
			S.PitchMinDeg, S.PitchMaxDeg);
		bHasSavedCameraPitch = true;
	}
	bHasLastRestoredPitch = false;
	ConversationYaw = FZankaMotionMath::ConversationYaw(HeroPos, Sum / Count, Controller->GetControlRotation().Yaw, 35.f);
	UE_LOG(LogZanka, Display, TEXT("ZANKA_STORY camera two-shot yaw=%.0f people=%d"), ConversationYaw, Count);
}

void AZankaStoryDirector::FrameConversation(float DeltaSeconds)
{
	APlayerController* Controller = UGameplayStatics::GetPlayerController(this, 0);
	if (!Controller) return;
	int32 ViewW = 0, ViewH = 0;
	Controller->GetViewportSize(ViewW, ViewH);
	const float Aspect = ViewW > 0 && ViewH > 0 ? float(ViewW) / float(ViewH) : (1280.f / 720.f);
	const UZankaSettings& S = *UZankaSettings::Get();
	const float FovDeg = Hero->FollowCamera ? Hero->FollowCamera->FieldOfView : S.HorizontalFovDeg;
	const float HalfHeight = Hero->GetCapsuleComponent()
		? Hero->GetCapsuleComponent()->GetScaledCapsuleHalfHeight() : S.CapsuleHalfHeightCm;
	const FVector HeroLoc = Hero->GetActorLocation();
	const float YawRad = FMath::DegreesToRadians(ConversationYaw);
	const FVector2D CamForward(FMath::Cos(YawRad), FMath::Sin(YawRad));
	TArray<FZankaUiMath::FConversationSubject> Partners;
	for (const auto& Pair : People)
	{
		const AZankaNpc* Person = Pair.Value.Get();
		if (!IsValid(Person)) continue;
		const FVector PersonLoc = Person->GetActorLocation();
		if (FVector::Dist2D(PersonLoc, HeroLoc) > 1000.) continue;
		const float ForwardCm = float(FVector2D::DotProduct(FVector2D(PersonLoc - HeroLoc), CamForward));
		const float PersonHalf = Person->GetCapsuleComponent()
			? Person->GetCapsuleComponent()->GetScaledCapsuleHalfHeight() : S.CapsuleHalfHeightCm;
		Partners.Add(FZankaUiMath::FConversationSubject{
			ForwardCm, float(PersonLoc.Z - HeroLoc.Z), PersonHalf});
	}
	const auto Goal = FZankaUiMath::ConversationFrame(Ui->DialogueBottomRatio(), FovDeg, Aspect, HalfHeight,
		S.CameraDistanceCm, Partners.GetData(), Partners.Num());
	const FRotator Target(Goal.PitchDeg, ConversationYaw, 0.);
	Controller->SetControlRotation(FMath::RInterpTo(Controller->GetControlRotation(), Target, DeltaSeconds, 2.5f));
	if (Hero->CameraBoom)
	{
		// ピッチと距離だけでは通常時の肩上オフセット（+55cm）により足元が会話枠の下に残るため、縦ずらしも合わせる。
		Hero->CameraBoom->TargetArmLength = FMath::FInterpTo(Hero->CameraBoom->TargetArmLength, Goal.DistanceCm, DeltaSeconds, 2.5f);
		const FVector TargetOffset(S.CameraShoulderOffsetCm.X, S.CameraShoulderOffsetCm.Y, Goal.SocketOffsetZCm);
		Hero->CameraBoom->SocketOffset = FMath::VInterpTo(Hero->CameraBoom->SocketOffset, TargetOffset, DeltaSeconds, 2.5f);
		bRestoreCamera = true;
	}
}

void AZankaStoryDirector::RestoreConversationCamera(float DeltaSeconds)
{
	const UZankaSettings& S = *UZankaSettings::Get();
	bool bBoomDone = true;
	if (Hero->CameraBoom)
	{
		Hero->CameraBoom->TargetArmLength = FMath::FInterpTo(Hero->CameraBoom->TargetArmLength, S.CameraDistanceCm, DeltaSeconds, 3.5f);
		Hero->CameraBoom->SocketOffset = FMath::VInterpTo(Hero->CameraBoom->SocketOffset, S.CameraShoulderOffsetCm, DeltaSeconds, 3.5f);
		if (FMath::IsNearlyEqual(Hero->CameraBoom->TargetArmLength, S.CameraDistanceCm, .5f)
			&& Hero->CameraBoom->SocketOffset.Equals(S.CameraShoulderOffsetCm, .5))
		{
			Hero->CameraBoom->TargetArmLength = S.CameraDistanceCm;
			Hero->CameraBoom->SocketOffset = S.CameraShoulderOffsetCm;
		}
		else bBoomDone = false;
	}
	bool bPitchDone = true;
	if (bHasSavedCameraPitch)
	{
		if (APlayerController* Controller = GetWorld() ? UGameplayStatics::GetPlayerController(this, 0) : nullptr)
		{
			FRotator Rot = Controller->GetControlRotation();
			const float CurrentPitch = float(FRotator::NormalizeAxis(Rot.Pitch));
			// 復帰の途中で操作者が上下へ視点を動かしたら、そちらを優先してピッチ復帰を切り上げる。
			if (bHasLastRestoredPitch && FMath::Abs(CurrentPitch - LastRestoredPitch) > 1.f)
			{
				bHasSavedCameraPitch = false;
				bHasLastRestoredPitch = false;
			}
			else
			{
				float NextPitch = FMath::FInterpTo(CurrentPitch, SavedCameraPitch, DeltaSeconds, 3.5f);
				if (FMath::IsNearlyEqual(NextPitch, SavedCameraPitch, .25f))
				{
					NextPitch = SavedCameraPitch;
					bHasSavedCameraPitch = false;
					bHasLastRestoredPitch = false;
				}
				else
				{
					bPitchDone = false;
					LastRestoredPitch = NextPitch;
					bHasLastRestoredPitch = true;
				}
				Rot.Pitch = NextPitch;
				Controller->SetControlRotation(Rot);
			}
		}
		else
		{
			bHasSavedCameraPitch = false;
			bHasLastRestoredPitch = false;
		}
	}
	if (bBoomDone && bPitchDone) bRestoreCamera = false;
}

void AZankaStoryDirector::ResetConversationCamera()
{
	if (!bFrameConversation && !bRestoreCamera && !bHasSavedCameraPitch) return;
	const UZankaSettings& S = *UZankaSettings::Get();
	if (IsValid(Hero.Get()) && Hero->CameraBoom)
	{
		Hero->CameraBoom->TargetArmLength = S.CameraDistanceCm;
		Hero->CameraBoom->SocketOffset = S.CameraShoulderOffsetCm;
	}
	if (bHasSavedCameraPitch)
	{
		if (APlayerController* Controller = GetWorld() ? UGameplayStatics::GetPlayerController(this, 0) : nullptr)
		{
			FRotator Rot = Controller->GetControlRotation();
			Rot.Pitch = SavedCameraPitch;
			Controller->SetControlRotation(Rot);
		}
	}
	bFrameConversation = false;
	bRestoreCamera = false;
	bHasSavedCameraPitch = false;
	bHasLastRestoredPitch = false;
}

void AZankaStoryDirector::Save(const FZankaStoryFrame& Frame)
{
	if (Frame.SaveBeat.IsEmpty() && !Frame.bSaveBanter && Checkpoint.Cleared == Flow.ClearedEncounters()) return;
	// Banter updates keep the checkpoint transform, never a mid-route location.
	if (!Frame.SaveBeat.IsEmpty())
	{
		Checkpoint.Beat = Frame.SaveBeat;
		Checkpoint.Encounter = Frame.EncounterId;
		const auto* Fight = Story.FindEncounter(Checkpoint.Encounter);
		Checkpoint.Hero = Fight ? Fight->Retry.GetLocation() : Hero->GetActorLocation();
		Checkpoint.Yaw = Fight ? Fight->Retry.Rotator().Yaw : Hero->GetActorRotation().Yaw;
		Checkpoint.bHasTalkStart = !Fight && Frame.bHasTalkStart;
		Checkpoint.TalkStart = Frame.TalkStart;
	}
	Checkpoint.Played = Flow.PlayedBanter();
	Checkpoint.Cleared = Flow.ClearedEncounters();
	UE_LOG(LogZanka, Display, TEXT("ZANKA_STORY save beat=%s"), *Checkpoint.Beat);
	if (!Checkpoint.Write()) Ui->ShowToast(FText::FromString(TEXT("保存できませんでした")), 4.f);
}

void AZankaStoryDirector::Tick(float DeltaSeconds)
{
	Super::Tick(DeltaSeconds);
	const bool bInitializing = Stage == EStage::Init;
	if (bInitializing) InitializeStory();
	if (Stage == EStage::Init || !Ui) return;
	if (!IsValid(Hero.Get()))
	{
		ResetConversationCamera();
		auto* Player = Cast<AZankaCharacter>(UGameplayStatics::GetPlayerPawn(this, 0));
		if (!IsValid(Player)) return;
		BindHero(Player);
		Lock(OnScreen != nullptr || Ui->IsBannerOpen());
	}
	Ui->TickCurtain(DeltaSeconds);
	if (Stage == EStage::Warmup)
	{
		TickWarmup(DeltaSeconds);
		return;
	}
	if (Ui->IsPauseOpen())
	{
		ResetConversationCamera();
		return;
	}
	if (!bInitializing && (Stage == EStage::Menu || Stage == EStage::End) && !Ui->IsBannerOpen())
		ShowMenu(Stage == EStage::End);
	if (Stage == EStage::Closed)
	{
		Lock(false);
		SetActorTickEnabled(false);
		return;
	}
	if (Stage == EStage::Menu && CVarStoryAuto.GetValueOnGameThread() != 0)
	{
		Ui->HideBanner();
		Stage = EStage::Resume;
	}
	if (Stage == EStage::Resume || Stage == EStage::Restart) Start(Stage == EStage::Resume);
	if (Stage != EStage::Play) return;
	TMap<FString, FVector2D> Positions;
	for (const auto& Pair : People)
		if (IsValid(Pair.Value.Get())) Positions.Add(Pair.Key, FVector2D(Pair.Value->GetActorLocation()));
	if (CVarStoryLog.GetValueOnGameThread() != 0 && (LogClock += DeltaSeconds) >= 5.f)
	{
		LogClock = 0.f;
		FString Who;
		for (const auto& Pair : People)
			if (IsValid(Pair.Value.Get()))
				Who += FString::Printf(TEXT(" %s@(%.0f,%.0f) d=%.0f v=%.0f"), *Pair.Key, Pair.Value->GetActorLocation().X, Pair.Value->GetActorLocation().Y,
					FVector::Dist2D(Pair.Value->GetActorLocation(), Hero->GetActorLocation()), Pair.Value->GetVelocity().Size2D());
		UE_LOG(LogZanka, Display, TEXT("ZANKA_STORY_STATE hero@(%.0f,%.0f) v=%.0f%s"), Hero->GetActorLocation().X, Hero->GetActorLocation().Y,
			Hero->GetVelocity().Size2D(), *Who);
	}
	const FVector Location = Hero->GetActorLocation();
	auto Frame = Flow.Step(FVector2D(Location), Positions, bPressed, DeltaSeconds,
		Hero->GetCharacterMovement()->IsMovingOnGround(), Location.Z);
	bPressed = false;
	if (const auto* Fight = Story.FindEncounter(Frame.EncounterId))
	{
		if (TickEncounter(*Fight, Frame.bEncounterStarted, DeltaSeconds))
		{
			Flow.ConfirmEncounter(Fight->Id);
			AZankaWalkBot::SetFighting(*Hero, false);
			Ui->SetHealth(-1, 0, -1, 0);
			Frame = Flow.Step(FVector2D(Location), Positions, false, 0.f,
				Hero->GetCharacterMovement()->IsMovingOnGround(), Location.Z);
		}
	}
	ClearFallen(Frame.bCompleted);
	UpdatePeople(Frame, DeltaSeconds);
	Save(Frame);
	Present(Frame);
	if (bFrameConversation) FrameConversation(DeltaSeconds);
	else if (bRestoreCamera) RestoreConversationCamera(DeltaSeconds);
}

void AZankaStoryDirector::EndPlay(const EEndPlayReason::Type Reason)
{
	ResetConversationCamera();
	Squad.Destroy();
	ClearFallen(true);
	if (IsValid(Hero.Get())) Lock(false);
	BindHero(nullptr);
	for (const auto& Pair : People)
		if (IsValid(Pair.Value.Get())) Pair.Value->Destroy();
	if (IsValid(Ui.Get())) Ui->ResetForWorldEnd();
	Super::EndPlay(Reason);
}
