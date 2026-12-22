#include "ZankaPlayerController.h"

#include "Zanka.h"
#include "ZankaCharacter.h"
#include "ZankaCombatComponent.h"
#include "ZankaInputSetup.h"
#include "ZankaMotionMath.h"
#include "ZankaSettings.h"
#include "ZankaUi.h"
#include "ZankaWalkBot.h"
#include "Camera/PlayerCameraManager.h"
#include "Components/CapsuleComponent.h"
#include "Engine/GameInstance.h"
#include "Engine/LocalPlayer.h"
#include "EnhancedInputComponent.h"
#include "EnhancedInputSubsystems.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "HAL/PlatformApplicationMisc.h"
#include "InputAction.h"
#include "InputMappingContext.h"

void AZankaPlayerController::SetupInputComponent()
{
	Super::SetupInputComponent();
	UEnhancedInputComponent* Enhanced = Cast<UEnhancedInputComponent>(InputComponent);
	if (!Enhanced)
	{
		UE_LOG(LogZanka, Error, TEXT("EnhancedInputComponent is required"));
		return;
	}
	Actions = NewObject<UZankaInputSetup>(this);
	Actions->Build();
	Enhanced->BindActionValue(Actions->Move);
	Enhanced->BindActionValue(Actions->Look);
	Enhanced->BindActionValue(Actions->Run);
	Enhanced->BindActionValue(Actions->Crouch);
	Enhanced->BindActionValue(Actions->Roll);
	Enhanced->BindActionValue(Actions->Attack);
	Enhanced->BindActionValue(Actions->Thrust);
	Enhanced->BindActionValue(Actions->Heavy);
	Enhanced->BindActionValue(Actions->Guard);
	Enhanced->BindActionValue(Actions->LockOn);
	Enhanced->BindActionValue(Actions->Interact);
	Enhanced->BindActionValue(Actions->Pause);
}

bool AZankaPlayerController::IsStrayKey(const FKey& Key, EInputEvent Event, bool bSimulated, bool bForeground)
{
	// 押しっぱなしの知らせも、初めて届けば押したことになる。
	return Key.IsModifierKey() && Event != IE_Released && !bSimulated && !bForeground;
}

bool AZankaPlayerController::InputKey(const FInputKeyEventArgs& Params)
{
	return IsStrayKey(Params.Key, Params.Event, Params.IsSimulatedInput(), FPlatformApplicationMisc::IsThisApplicationForeground())
		|| Super::InputKey(Params);
}

bool AZankaPlayerController::IsInsideBody(const FVector& View, const FVector& Center, double HalfHeight)
{
	const FVector Up(0., 0., HalfHeight);
	return FMath::PointDistToSegment(View, Center - Up, Center + Up) < 55.;
}

void AZankaPlayerController::UpdateHiddenActors(const FVector& ViewLocation)
{
	Super::UpdateHiddenActors(ViewLocation);
	// 体の中からは、両面を描く髪だけが大きく写る。その間は主人公を映さない。
	ACharacter* Hero = GetCharacter();
	if (!Hero) return;
	if (IsInsideBody(ViewLocation, Hero->GetActorLocation(), Hero->GetCapsuleComponent()->GetScaledCapsuleHalfHeight())) HiddenActors.AddUnique(Hero);
	else HiddenActors.Remove(Hero);
}

void AZankaPlayerController::BeginPlay()
{
	Super::BeginPlay();
	ApplyPitchLimits();
	if (Actions && IsLocalController())
	{
		if (auto* Subsystem = ULocalPlayer::GetSubsystem<UEnhancedInputLocalPlayerSubsystem>(GetLocalPlayer()))
		{
			Subsystem->AddMappingContext(Actions->Context, 0);
		}
	}
}

void AZankaPlayerController::EndPlay(const EEndPlayReason::Type Reason)
{
	if (UGameInstance* Instance = GetGameInstance())
	{
		if (UZankaUi* Ui = Instance->GetSubsystem<UZankaUi>()) Ui->ResetForWorldEnd(this);
	}
	if (Actions && GetLocalPlayer())
	{
		if (auto* Subsystem = ULocalPlayer::GetSubsystem<UEnhancedInputLocalPlayerSubsystem>(GetLocalPlayer()))
		{
			Subsystem->RemoveMappingContext(Actions->Context);
		}
	}
	Super::EndPlay(Reason);
}

void AZankaPlayerController::ApplyPitchLimits()
{
	if (PlayerCameraManager)
	{
		PlayerCameraManager->ViewPitchMin = UZankaSettings::Get()->PitchMinDeg;
		PlayerCameraManager->ViewPitchMax = UZankaSettings::Get()->PitchMaxDeg;
	}
}

void AZankaPlayerController::PostProcessInput(const float DeltaTime, const bool bGamePaused)
{
	Super::PostProcessInput(DeltaTime, bGamePaused);
	if (!Actions || !IsLocalController()) return;
	UEnhancedInputComponent* Enhanced = Cast<UEnhancedInputComponent>(InputComponent);
	if (!Enhanced) return;
	auto Pressed = [Enhanced](UInputAction* Action, bool& bWasDown)
	{
		const bool bDown = Enhanced->GetBoundActionValue(Action).Get<bool>();
		const bool bPressed = bDown && !bWasDown;
		bWasDown = bDown;
		return bPressed;
	};
	const bool bPause = Pressed(Actions->Pause, bPauseDown);
	const bool bCrouch = Pressed(Actions->Crouch, bCrouchDown);
	const bool bAttack = Pressed(Actions->Attack, bAttackDown);
	const bool bThrust = Pressed(Actions->Thrust, bThrustDown);
	const bool bHeavy = Pressed(Actions->Heavy, bHeavyDown);
	const bool bLockOn = Pressed(Actions->LockOn, bLockOnDown);
	const bool bGuard = Enhanced->GetBoundActionValue(Actions->Guard).Get<bool>();
	const bool bRoll = Pressed(Actions->Roll, bRollDown);
	const bool bInteract = Pressed(Actions->Interact, bInteractDown);
	AZankaCharacter* Hero = Cast<AZankaCharacter>(GetPawn());
	if (!Hero) return;
	UZankaUi* Ui = GetGameInstance()->GetSubsystem<UZankaUi>();
	if (Ui) Ui->RefreshViewport();
	if (bPause && Ui && !Ui->IsBannerOpen())
	{
		// UIOnly 中の Esc / Start は Slate で消費し、ここにはゲーム側の押下だけが届く。
		if (Ui->IsPauseOpen()) Ui->HidePause();
		else if (!bGamePaused && !Hero->bInputLocked) Ui->ShowPause();
	}
	const bool bUiOpen = Ui && (Ui->IsPauseOpen() || Ui->IsBannerOpen());
	// 会話の送りのため、入力を止めているときも「押した」を伝える（休止中は出さない）。
	const bool bSendClick = Hero->bInputLocked && WasInputKeyJustPressed(EKeys::LeftMouseButton);
	if ((bInteract || bSendClick) && !bGamePaused && !bUiOpen) Hero->OnInteractPressed.Broadcast();

	const UZankaSettings& S = *UZankaSettings::Get();
	FVector2D Move = Enhanced->GetBoundActionValue(Actions->Move).Get<FVector2D>();
	// 微小なドリフトで休止後の解除待ちが続かないようにする。
	if (Move.SizeSquared() <= FMath::Square(S.PadDeadZone)) Move = FVector2D::ZeroVector;
	const FVector2D Look = Enhanced->GetBoundActionValue(Actions->Look).Get<FVector2D>();
	const bool bRun = Enhanced->GetBoundActionValue(Actions->Run).Get<bool>();
	const bool bLocked = bGamePaused || bPause || bUiOpen || Hero->IsInputLocked();
	bBlockMove = (bLocked || bBlockMove) && !Move.IsNearlyZero();
	bBlockRun = (bLocked || bBlockRun) && bRun;
	bBlockGuard = (bLocked || bBlockGuard) && bGuard;
	const FVector2D RightStick(GetInputAnalogKeyState(EKeys::Gamepad_RightX), GetInputAnalogKeyState(EKeys::Gamepad_RightY));
	bBlockLook = (bLocked || bBlockLook) && RightStick.SizeSquared() > FMath::Square(S.PadDeadZone);
	if (bLocked)
	{
		NoLookTime = 0.f;
		Hero->StopInput(!Hero->GetCharacterMovement()->IsFalling());
		return;
	}
	if (bInteract) Hero->Interact();
	if (Hero->IsInputLocked())
	{
		bBlockMove = bBlockRun = bBlockLook = true;
		Hero->StopInput(!Hero->GetCharacterMovement()->IsFalling());
		return;
	}
	const bool bCombatBot = Hero->Combat->IsDriven();
	const bool bBot = bCombatBot || AZankaWalkBot::IsDriving(Hero);
	FRotator View = GetControlRotation();
	if (!bBlockLook && !Look.IsNearlyZero())
	{
		NoLookTime = 0.f;
		View.Yaw = FRotator::NormalizeAxis(View.Yaw + Look.X);
		View.Pitch = FMath::Clamp(FRotator::NormalizeAxis(View.Pitch) + Look.Y, double(S.PitchMinDeg), double(S.PitchMaxDeg));
	}
	else
	{
		NoLookTime += DeltaTime;
		if (S.bCameraAutoRecenter && !bBot && !Hero->IsRolling() && !bBlockMove && Move.Y > .1 &&
			FMath::Abs(Move.X) < .1 && NoLookTime >= S.RecenterDelayS)
		{
			View.Yaw = FZankaMotionMath::TurnToward(View.Yaw, Hero->GetActorRotation().Yaw, S.RecenterRateDegS, DeltaTime);
		}
	}
	Hero->Combat->UpdateView(View, bLockOn && !bBot, DeltaTime);
	SetControlRotation(View);
	if (Hero->IsRolling() || bCombatBot) return;
	const FVector Direction = bBot || bBlockMove ? FVector::ZeroVector
		: FRotator(0, View.Yaw, 0).RotateVector(FVector(Move.Y, Move.X, 0));
	if (Hero->Combat->Enabled() && !bRoll)
	{
		Hero->Combat->Guard(bGuard && !bBlockGuard, Direction);
		if (bThrust || bHeavy) Hero->Combat->Attack(bThrust ? TEXT("Sword_Dash") : TEXT("Sword_Attack"), Direction);
	}
	Hero->PrepareSwordInput(Direction, bAttack && !bThrust && !bHeavy, bRoll, DeltaTime);
	if (!bBot && !Direction.IsNearlyZero())
	{
		const bool bKeyboard = IsInputKeyDown(EKeys::W) || IsInputKeyDown(EKeys::A) || IsInputKeyDown(EKeys::S)
			|| IsInputKeyDown(EKeys::D) || IsInputKeyDown(EKeys::Up) || IsInputKeyDown(EKeys::Down)
			|| IsInputKeyDown(EKeys::Left) || IsInputKeyDown(EKeys::Right);
		Hero->MoveInDirection(Direction, bKeyboard ? 1.f : FMath::Min(1.0, Move.Size()), bRun && !bBlockRun, !bKeyboard, DeltaTime);
	}
	else if (!bBot)
	{
		Hero->StopInput(false);
	}
	// 同じフレームの移動入力が確定してから、転がる向きを決める。
	if (bRoll) Hero->OnRollPressed.Broadcast();
	if (bCrouch && !Hero->IsRolling() && !Hero->IsCutting() && !Hero->Combat->Busy())
	{
		if (Hero->GetCharacterMovement()->bWantsToCrouch) Hero->UnCrouch();
		else Hero->Crouch();
	}
}
