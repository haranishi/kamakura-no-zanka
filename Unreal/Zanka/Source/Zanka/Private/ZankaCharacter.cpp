#include "ZankaCharacter.h"

#include "Zanka.h"
#include "ZankaAnimInstance.h"
#include "ZankaCombatComponent.h"
#include "ZankaSkeleton.h"
#include "ZankaInteractable.h"
#include "ZankaLeanMath.h"
#include "ZankaLocomotionComponent.h"
#include "ZankaMotionMath.h"
#include "ZankaSafeReturnComponent.h"
#include "ZankaSettings.h"
#include "ZankaSquad.h"
#include "Animation/AnimSequence.h"
#include "Camera/CameraComponent.h"
#include "CollisionQueryParams.h"
#include "CollisionShape.h"
#include "Components/CapsuleComponent.h"
#include "Components/SkeletalMeshComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/Engine.h"
#include "Engine/OverlapResult.h"
#include "Engine/SkeletalMesh.h"
#include "Engine/World.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "GameFramework/RootMotionSource.h"
#include "GameFramework/SpringArmComponent.h"
#include "HAL/IConsoleManager.h"
#include "Kismet/GameplayStatics.h"
#include "Materials/MaterialInterface.h"

static TAutoConsoleVariable<int32> CVarZankaHud(TEXT("zanka.hud"), 0, TEXT("Show movement and camera stats"));

AZankaCharacter::AZankaCharacter()
{
	PrimaryActorTick.bCanEverTick = true;
	bUseControllerRotationYaw = false;
	GetCapsuleComponent()->InitCapsuleSize(34.f, 86.f);
	GetMesh()->VisibilityBasedAnimTickOption = EVisibilityBasedAnimTickOption::AlwaysTickPoseAndRefreshBones;
	GetCharacterMovement()->bOrientRotationToMovement = false;
	GetCharacterMovement()->GetNavAgentPropertiesRef().bCanCrouch = true;

	Katana = CreateDefaultSubobject<UStaticMeshComponent>(TEXT("Katana"));
	Katana->SetupAttachment(GetRootComponent());
	Katana->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	Katana->SetGenerateOverlapEvents(false);
	Katana->SetCastShadow(true);
	Katana->SetVisibility(false);
	Saya = CreateDefaultSubobject<UStaticMeshComponent>(TEXT("Saya"));
	Saya->SetupAttachment(GetRootComponent());
	Saya->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	Saya->SetGenerateOverlapEvents(false);
	Saya->SetCastShadow(true);
	Saya->SetVisibility(false);

	CameraBoom = CreateDefaultSubobject<USpringArmComponent>(TEXT("CameraBoom"));
	CameraBoom->SetupAttachment(GetRootComponent());
	CameraBoom->bUsePawnControlRotation = true;
	CameraBoom->bDoCollisionTest = true;
	CameraBoom->ProbeChannel = ECC_Camera;

	FollowCamera = CreateDefaultSubobject<UCameraComponent>(TEXT("FollowCamera"));
	FollowCamera->SetupAttachment(CameraBoom, USpringArmComponent::SocketName);
	FollowCamera->bUsePawnControlRotation = false;
	Locomotion = CreateDefaultSubobject<UZankaLocomotionComponent>(TEXT("Locomotion"));
	Combat = CreateDefaultSubobject<UZankaCombatComponent>(TEXT("Combat"));
	SafeReturn = CreateDefaultSubobject<UZankaSafeReturnComponent>(TEXT("SafeReturn"));
}

void AZankaCharacter::BeginPlay()
{
	Super::BeginPlay();
	OnAttackPressed.AddDynamic(this, &AZankaCharacter::HandleAttackPressed);
	OnRollPressed.AddDynamic(this, &AZankaCharacter::HandleRollPressed);
	AddTickPrerequisiteComponent(GetCharacterMovement());
	Locomotion->AddTickPrerequisiteComponent(GetCharacterMovement());
	GetMesh()->AddTickPrerequisiteComponent(Locomotion);
	GetMesh()->AddTickPrerequisiteActor(this);
	Combat->AddTickPrerequisiteComponent(GetMesh());
	UZankaSettings::Get()->Apply(this);
	// 刀は、骨が確定したそのコマの手に付ける。評価直後の通知では前のコマの姿勢が読まれ、速い振りで刀が手より1コマ遅れる
	// （測定器の診断: 前のコマの手との距離 1.3cm・今の手との距離 5.5〜6.1cm）。
	BonesFinalizedHandle = GetMesh()->RegisterOnBoneTransformsFinalizedDelegate(
		FOnBoneTransformsFinalizedMultiCast::FDelegate::CreateUObject(this, &AZankaCharacter::UpdateKatana));
}

void AZankaCharacter::EndPlay(const EEndPlayReason::Type Reason)
{
	if (BonesFinalizedHandle.IsValid())
	{
		GetMesh()->UnregisterOnBoneTransformsFinalizedDelegate(BonesFinalizedHandle);
		BonesFinalizedHandle.Reset();
	}
	Super::EndPlay(Reason);
}

void AZankaCharacter::ApplyTuning()
{
	const UZankaSettings& S = *UZankaSettings::Get();
	UCharacterMovementComponent* Movement = GetCharacterMovement();
	Movement->MaxWalkSpeed = S.WalkSpeedCm;
	Movement->MaxWalkSpeedCrouched = S.CrouchSpeedCm;
	Movement->MaxAcceleration = S.AccelCmS2;
	Movement->BrakingDecelerationWalking = S.BrakeCmS2;
	Movement->GroundFriction = S.GroundFriction;
	Movement->bUseSeparateBrakingFriction = true;
	Movement->BrakingFriction = S.BrakingFriction;
	Movement->SetWalkableFloorAngle(S.WalkableFloorAngle);
	Movement->MaxStepHeight = S.MaxStepHeight;
	Movement->SetCrouchedHalfHeight(FMath::Clamp(S.CrouchedHalfHeight,
		GetCapsuleComponent()->GetUnscaledCapsuleRadius(), S.CapsuleHalfHeightCm));

	CameraBoom->TargetArmLength = S.CameraDistanceCm;
	CameraBoom->SocketOffset = S.CameraShoulderOffsetCm;
	CameraBoom->bEnableCameraLag = S.CameraLagSpeed > 0.f;
	CameraBoom->CameraLagSpeed = S.CameraLagSpeed;
	CameraBoom->ProbeSize = S.CameraProbeRadiusCm;
	FollowCamera->SetFieldOfView(S.HorizontalFovDeg);
	// プロジェクトの既定は動きのぼかしなし（静止画の撮影用）。遊ぶときはカメラ側で上書きして、動きをなめらかに見せる。
	FPostProcessSettings& Post = FollowCamera->PostProcessSettings;
	Post.bOverride_MotionBlurAmount = true;
	Post.MotionBlurAmount = S.MotionBlurAmount;
	Post.bOverride_MotionBlurMax = true;
	Post.MotionBlurMax = S.MotionBlurMaxPercent;
	Post.bOverride_MotionBlurTargetFPS = true;
	Post.MotionBlurTargetFPS = 30;
	FollowCamera->PostProcessBlendWeight = 1.f;

	const bool bFoe = IsA<AZankaFoe>();
	const auto& BodyMesh = bFoe && !S.FoeBodyMesh.IsNull() ? S.FoeBodyMesh : S.DefaultBodyMesh;
	const auto& Dress = bFoe ? S.FoeBodyMaterial : S.BodyMaterial;
	USkeletalMesh* Body = BodyMesh.LoadSynchronous();
	if (!Body && !BodyMesh.IsNull())
	{
		UE_LOG(LogZanka, Warning, TEXT("体の形を読み込めません %s"), *BodyMesh.ToString());
	}
	if (Body != GetMesh()->GetSkeletalMeshAsset())
	{
		// 古い体の踏み込み、足の固定、再生中の差し込みを新しい骨格へ持ち越さない。
		if (IsRolling()) EndRoll(true);
		CancelSword();
		bSayaRestHips = false;
		GetMesh()->SetAnimInstanceClass(nullptr);
		GetMesh()->SetSkeletalMeshAsset(Body);
	}
	GetMesh()->EmptyOverrideMaterials();
	if (Body && !Dress.IsNull())
	{
		if (UMaterialInterface* Material = Dress.LoadSynchronous())
		{
			for (int32 I = 0; I < GetMesh()->GetNumMaterials(); ++I) GetMesh()->SetMaterial(I, Material);
		}
		else UE_LOG(LogZanka, Warning, TEXT("体の材質を読み込めません"));
	}
	FitBody();
	Locomotion->Refresh();
	RollClip = Body ? S.RollDodge.LoadSynchronous() : nullptr;
	if (RollClip && RollClip->GetSkeleton() != Body->GetSkeleton()) RollClip = nullptr;
	LoadSword();
	Combat->Configure(BodyRig && BodyRig->IsManny());
	UpdateKatana();
}

void AZankaCharacter::FitBody()
{
	const UZankaSettings& S = *UZankaSettings::Get();
	UCapsuleComponent* Capsule = GetCapsuleComponent();
	// 屈み解除で既定の高さに戻されるため、足元を保って設定値へ合わせ直す。
	if (!bIsCrouched)
	{
		const float Height = FMath::Max(S.CapsuleHalfHeightCm, Capsule->GetUnscaledCapsuleRadius());
		const float Delta = Height - Capsule->GetUnscaledCapsuleHalfHeight();
		if (!FMath::IsNearlyZero(Delta))
		{
			const FVector Center = GetActorLocation() + FVector::UpVector * Delta * Capsule->GetShapeScale();
			const FCollisionShape Shape = FCollisionShape::MakeCapsule(Capsule->GetScaledCapsuleRadius(), Height * Capsule->GetShapeScale());
			if (Delta < 0.f || !GetWorld()->OverlapBlockingTestByProfile(Center, FQuat::Identity,
				Capsule->GetCollisionProfileName(), Shape, FCollisionQueryParams(NAME_None, false, this)))
			{
				SetActorLocation(Center, false, nullptr, ETeleportType::TeleportPhysics);
				Capsule->SetCapsuleHalfHeight(Height);
			}
		}
	}
	// 屈み始めはエンジンが相対位置だけを直接書き換える（既定の足元が 0 のため +35 cm になる）。
	// 世界行列が古いままだと、設定先が今の位置と同じに見えて SetRelativeLocation が何もしない。先に行列を合わせる。
	GetMesh()->UpdateComponentToWorld();
	GetMesh()->SetRelativeScale3D(FVector(S.BodyScale));
	GetMesh()->SetRelativeLocationAndRotation(FVector(0, 0, -Capsule->GetUnscaledCapsuleHalfHeight()),
		FRotator(0, S.BodyYawOffsetDeg, 0));
	CacheInitialMeshOffset(GetMesh()->GetRelativeLocation(), GetMesh()->GetRelativeRotation());
}

void AZankaCharacter::OnStartCrouch(float HalfHeightAdjust, float ScaledHalfHeightAdjust)
{
	Super::OnStartCrouch(HalfHeightAdjust, ScaledHalfHeightAdjust);
	FitBody();
}

void AZankaCharacter::OnEndCrouch(float HalfHeightAdjust, float ScaledHalfHeightAdjust)
{
	Super::OnEndCrouch(HalfHeightAdjust, ScaledHalfHeightAdjust);
	FitBody();
}

bool AZankaCharacter::IsInputLocked() const
{
	return bInputLocked || UGameplayStatics::IsGamePaused(this);
}

void AZankaCharacter::StopInput(bool bImmediate)
{
	if (IsInputLocked()) CancelSword();
	bRunning = false;
	YawVelDegS = 0.f;
	bFacingVelocity = false;
	ConsumeMovementInputVector();
	// 休止や画面が開いただけでは転がりを打ち切らない（再開後に続ける）。物語の入力停止だけが打ち切る。
	if (bImmediate && IsRolling() && bInputLocked) EndRoll(true);
	GetCharacterMovement()->BrakingDecelerationWalking = UZankaSettings::Get()->BrakeCmS2;
	if (bImmediate)
	{
		GetCharacterMovement()->StopMovementImmediately();
	}
}

void AZankaCharacter::MoveInDirection(const FVector& Direction, float Amount, bool bRun, bool bStick, float Dt)
{
	if (IsRolling() || Combat->Busy() || (Sword.Cutting() && !Sword.bMovingOut)) return;
	if (IsInputLocked() || Amount <= 0.f || Direction.IsNearlyZero())
	{
		StopInput(false);
		return;
	}
	const UZankaSettings& S = *UZankaSettings::Get();
	const FZankaGaitTuning Tuning{S.WalkSpeedCm, S.RunSpeedCm, S.CrouchSpeedCm, S.RunStickThreshold, bStick};
	bRunning = !bIsCrouched && (bRun || (bStick && Amount >= S.RunStickThreshold));
	UCharacterMovementComponent* Movement = GetCharacterMovement();
	// 傾きは上限速度だけに掛け、加速入力で二重に掛けない。
	Movement->MaxWalkSpeed = FZankaMotionMath::GaitSpeed(Amount, bRun, false, Tuning);
	Movement->MaxWalkSpeedCrouched = FZankaMotionMath::GaitSpeed(Amount, bRun, true, Tuning);
	const FVector Unit = Direction.GetSafeNormal2D();
	const FVector Velocity2D = GetVelocity().GetSafeNormal2D();
	const bool bTurning = !Velocity2D.IsNearlyZero() && FVector::DotProduct(Unit, Velocity2D) < .99;
	const float Speed = GetVelocity().Size2D();
	// 動き出しは素早く、最高速に近づくほどゆるやかに（人は一歩目で速度の半分近くまで出し、あとはなだらかに伸びる）。
	// 体の向きが進みたい向きと大きくずれているあいだは加速を弱める（向きを変えきる前に走り出して横滑りしない）。
	const float Align = FVector::DotProduct(GetActorForwardVector().GetSafeNormal2D(), Unit);
	const float AlignScale = FMath::Lerp(S.TurnAlignAccelMin, 1.f, FMath::SmoothStep(0.f, 1.f, FMath::Clamp((Align + .2f) / .9f, 0.f, 1.f)));
	Movement->MaxAcceleration = S.AccelCmS2 * AlignScale
		* (1.f - S.AccelFalloff * FMath::Clamp(Speed / FMath::Max(1.f, S.RunSpeedCm), 0.f, 1.f));
	Movement->BrakingDecelerationWalking = bTurning ? S.TurnBrakeCmS2 : S.BrakeCmS2;
	// 方向転換時の摩擦による速度変化にも同じ減速上限を使う。
	Movement->GroundFriction = bTurning
		? FMath::Min(S.GroundFriction, S.TurnBrakeCmS2 / FMath::Max(1.f, Speed * float((Velocity2D - Unit).Size())))
		: S.GroundFriction;
	const float Ratio = FMath::Clamp(Speed / FMath::Max(1.f, S.RunSpeedCm), 0.f, 1.f);
	const float Rate = FMath::Lerp(S.TurnRateDegS, S.RunTurnRateDegS, Ratio);
	// 動いているあいだは進行方向へ、止まっているあいだは入力の向きへ体を向ける。
	bFacingVelocity = Speed >= S.FaceVelocityMinCmS * (bFacingVelocity ? .65f : 1.25f);
	const float TargetYaw = bFacingVelocity ? Velocity2D.Rotation().Yaw : Unit.Rotation().Yaw;
	const float Yaw = FZankaMotionMath::SmoothTurn(GetActorRotation().Yaw, TargetYaw, YawVelDegS, Rate, S.TurnAccelDegS2, S.TurnEaseS, Dt);
	SetActorRotation(FRotator(0, Yaw, 0));
	AddMovementInput(Unit, 1.f);
}

void AZankaCharacter::HandleRollPressed()
{
	UCharacterMovementComponent* Movement = GetCharacterMovement();
	const UZankaSettings& S = *UZankaSettings::Get();
	const float Distance = S.RollDistanceCm;
	UZankaAnimInstance* Anim = Cast<UZankaAnimInstance>(GetMesh()->GetAnimInstance());
	const bool bRootRoll = BodyRig && BodyRig->IsManny();
	if (!Combat->CanRoll() || !Sword.CanRoll() || !Anim || !RollClip || (!bRootRoll && Distance <= 0.f) ||
		Roll.Check(IsInputLocked(), Movement->IsMovingOnGround(), true) != EZankaRollDecision::Ready) return;

	// 通常の屈み解除と同じ天井・床判定を使う。失敗時は次のフレームでも屈みを保つ。
	if (bIsCrouched) Movement->UnCrouch(false);
	if (Roll.Check(IsInputLocked(), Movement->IsMovingOnGround(), !bIsCrouched) != EZankaRollDecision::Ready) return;
	UnCrouch();
	const FVector RollInput = (Combat->Enabled() || IsCutting()) ? SwordInput : GetPendingMovementInputVector();
	CancelSword();
	const float Rate = FMath::Clamp(S.RollPlayRate, .25f, 4.f);
	const float Duration = Anim->PlayAction(RollClip, .1f, .15f, Rate, true);
	if (Duration <= 0.f) return;

	FVector Direction = RollInput.GetSafeNormal2D();
	if (Direction.IsNearlyZero()) Direction = GetActorForwardVector().GetSafeNormal2D();
	StopInput(true);
	SetActorRotation(Direction.Rotation());
	RollSeconds = 0.f;
	Roll.Start(Duration);
	// 標準の前転は差し込みから前進が届く。定速の力まで足すと二重に進む。
	if (bRootRoll) return;
	// 歩行と同じ床・段差・壁の処理を通す。水平移動の担当は CharacterMovement だけ。
	TSharedPtr<FRootMotionSource_ConstantForce> Source = MakeShared<FRootMotionSource_ConstantForce>();
	Source->InstanceName = TEXT("ZankaRoll");
	Source->AccumulateMode = ERootMotionAccumulateMode::Override;
	Source->Priority = 500;
	// 転がり中に足場を外れても、落下の速度は転がりで上書きしない。
	Source->Settings.SetFlag(ERootMotionSourceSettingsFlags::IgnoreZAccumulate);
	// 旧体の前転だけ、立ち上がりの間も入力を止めたまま力を切れる。
	const float Travel = S.RollTravelS > 0.f ? FMath::Min(Duration, S.RollTravelS / Rate) : Duration;
	Source->Force = Direction * (Distance / Travel);
	Source->Duration = Travel;
	Source->FinishVelocityParams.Mode = ERootMotionFinishVelocityMode::SetVelocity;
	Source->FinishVelocityParams.SetVelocity = FVector::ZeroVector;
	RollSourceId = Movement->ApplyRootMotionSource(Source);
}

void AZankaCharacter::EndRoll(bool bInterrupted)
{
	UCharacterMovementComponent* Movement = GetCharacterMovement();
	if (!BodyRig || !BodyRig->IsManny()) Movement->RemoveRootMotionSourceByID(RollSourceId);
	RollSourceId = 0;
	// 空中で打ち切られたときは、横の勢いを残す（その場で垂直に落ちない）。
	if (Movement->IsMovingOnGround()) Movement->Velocity.X = Movement->Velocity.Y = 0.;
	if (bInterrupted)
	{
		Roll.Finish();
		if (auto* Anim = Cast<UZankaAnimInstance>(GetMesh()->GetAnimInstance())) Anim->StopAction(BodyRig && BodyRig->IsManny() ? 0.f : .15f);
	}
}

void AZankaCharacter::Interact()
{
	if (IsInputLocked()) return;
	const float Radius = UZankaSettings::Get()->InteractRangeCm * .5f;
	if (Radius <= 0.f) return;
	const FVector Origin = GetActorLocation();
	const FVector Center = Origin + GetActorForwardVector() * Radius;
	TArray<FOverlapResult> Hits;
	GetWorld()->OverlapMultiByObjectType(Hits, Center, FQuat::Identity,
		FCollisionObjectQueryParams(FCollisionObjectQueryParams::AllObjects),
		FCollisionShape::MakeSphere(Radius), FCollisionQueryParams(NAME_None, false, this));
	AActor* Closest = nullptr;
	double Best = FMath::Square(2.0 * Radius);
	for (const FOverlapResult& Hit : Hits)
	{
		AActor* Other = Hit.GetActor();
		if (!IsValid(Other) || !Other->Implements<UZankaInteractable>()) continue;
		const FVector Offset = Other->GetActorLocation() - Origin;
		if (Offset.SizeSquared() <= Best && FVector::DotProduct(Offset, GetActorForwardVector()) > 0)
		{
			Best = Offset.SizeSquared();
			Closest = Other;
		}
	}
	if (Closest) IZankaInteractable::Execute_Interact(Closest, this);
}

void AZankaCharacter::Tick(float DeltaSeconds)
{
	Super::Tick(DeltaSeconds);
	if (IsRolling()) RollSeconds += DeltaSeconds;
	if (IsRolling() && (bInputLocked || !GetCharacterMovement()->IsMovingOnGround())) EndRoll(true);
	else if (Roll.Advance(DeltaSeconds)) EndRoll(false);
	AdvanceSword(DeltaSeconds);
	if (bInputLocked) StopInput(false);
	if (IsLocallyControlled() && FollowCamera && DeltaSeconds > 0.f)
	{
		// 走るほど画角を少し広げる。止まる・斬る・会話の間は元へなめらかに戻る（急に変えると画面が揺れて見える）。
		const UZankaSettings& S = *UZankaSettings::Get();
		const float Goal = Combat->Busy() ? 0.f :
			FZankaLeanMath::FovKick(GetVelocity().Size2D(), S.RunSpeedCm, S.RunFovKickDeg);
		FovKickDeg = FZankaLeanMath::SmoothDamp(FovKickDeg, Goal, FovKickVelocity, .35f, DeltaSeconds);
		FollowCamera->SetFieldOfView(S.HorizontalFovDeg + FovKickDeg);
	}
	if (IsLocallyControlled() && GEngine && CVarZankaHud.GetValueOnGameThread() != 0)
	{
		const double Distance = FVector::Distance(CameraBoom->GetComponentLocation(), FollowCamera->GetComponentLocation());
		GEngine->AddOnScreenDebugMessage(15390, 0.f, FColor::White,
			FString::Printf(TEXT("%.0f cm/s  %s  %.1f FPS  Camera %.0f cm"), GetVelocity().Size2D(),
				bIsCrouched ? TEXT("Crouch") : bRunning ? TEXT("Run") : TEXT("Walk"),
				DeltaSeconds > 0.f ? 1.f / DeltaSeconds : 0.f, Distance));
	}
}
