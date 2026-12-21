#include "ZankaCharacter.h"

#include "Zanka.h"
#include "ZankaAnimInstance.h"
#include "ZankaSettings.h"
#include "Animation/AnimSequence.h"
#include "Components/SkeletalMeshComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/SkeletalMesh.h"
#include "Engine/StaticMesh.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "GameFramework/RootMotionSource.h"
#include "Math/RotationMatrix.h"

void AZankaCharacter::LoadSword()
{
	const UZankaSettings& S = *UZankaSettings::Get();
	USkeletalMesh* Body = GetMesh()->GetSkeletalMeshAsset();
	auto Load = [Body](const TSoftObjectPtr<UAnimSequence>& Path) -> UAnimSequence*
	{
		UAnimSequence* Clip = Body ? Path.LoadSynchronous() : nullptr;
		return Clip && Clip->GetSkeleton() == Body->GetSkeleton() ? Clip : nullptr;
	};
	GuardClip = Load(S.SwordGuard);
	CutAClip = Load(S.SwordCutA);
	CutBClip = Load(S.SwordCutB);
	Katana->SetStaticMesh(S.KatanaMesh.LoadSynchronous());
	if (auto* Anim = Cast<UZankaAnimInstance>(GetMesh()->GetAnimInstance())) Anim->SetGuardClip(GuardClip);
}

void AZankaCharacter::HandleAttackPressed()
{
	UCharacterMovementComponent* Move = GetCharacterMovement();
	if (!ZankaSword::CanAttack(IsInputLocked(), Move->IsMovingOnGround(), IsRolling(), true)) return;
	if (bIsCrouched) Move->UnCrouch(false);
	if (!ZankaSword::CanAttack(IsInputLocked(), Move->IsMovingOnGround(), IsRolling(), !bIsCrouched)) return;
	UnCrouch();
	if (Sword.Press() == ZankaSword::EPress::Start) StartCut();
}

void AZankaCharacter::StartCut()
{
	const int32 Index = Sword.Next();
	const auto& Clip = ZankaSword::Clip(Index);
	auto* Anim = Cast<UZankaAnimInstance>(GetMesh()->GetAnimInstance());
	if (!Anim || Anim->PlayAction(Index ? CutBClip.Get() : CutAClip.Get(), float(Clip.BlendIn), float(Clip.BlendOut), 1.f) <= 0.f)
	{
		Sword.bBuffered = false;
		return;
	}
	// 戻り始めに次を出すと、まだ前の一歩が残る。残りだけは元の向きで進める。
	TailForward = SwordSource ? CutForward : FVector::ZeroVector;
	TailTime = Sword.Time;
	StopSwordTravel();
	StopInput(true);
	if (SwordInput.SizeSquared2D() > .2 * .2) SetActorRotation(SwordInput.Rotation());
	CutForward = GetActorForwardVector().GetSafeNormal2D();
	Sword.Start(Index);
	SwordSource = MakeShared<FRootMotionSource_ConstantForce>();
	SwordSource->InstanceName = TEXT("ZankaSword");
	SwordSource->AccumulateMode = ERootMotionAccumulateMode::Override;
	SwordSource->Priority = 500;
	SwordSource->Settings.SetFlag(ERootMotionSourceSettingsFlags::IgnoreZAccumulate);
	SwordSource->Force = FVector::ZeroVector;
	SwordSource->Duration = float(Clip.Seconds);
	SwordSource->FinishVelocityParams.Mode = ERootMotionFinishVelocityMode::SetVelocity;
	SwordSource->FinishVelocityParams.SetVelocity = FVector::ZeroVector;
	SwordSourceId = GetCharacterMovement()->ApplyRootMotionSource(SwordSource);
}

void AZankaCharacter::PrepareSwordInput(const FVector& Move, bool bAttack, bool bRoll, float Dt)
{
	// コントローラーで視点を確定したあと、CharacterMovement がこのコマの速度を読む前に更新する。
	SwordInput = Move;
	if (Sword.MustCancel(IsInputLocked(), GetCharacterMovement()->IsMovingOnGround()))
	{
		CancelSword();
		return;
	}
	if (!bRoll && Sword.bBuffered && Sword.Recovering()) StartCut();
	if (bAttack && !bRoll) OnAttackPressed.Broadcast();
	if (!Move.IsNearlyZero())
	{
		Sword.GuardLeft = 0.;
		if (Sword.Recovering() && !Sword.bBuffered)
		{
			Sword.bMovingOut = true;
			StopSwordTravel();
		}
	}
	if (!SwordSource) return;
	const auto& Clip = ZankaSword::Clip(Sword.Cut);
	SwordSource->Force = CutForward * Clip.SpeedCmS(Sword.Time, Dt)
		+ TailForward * ZankaSword::Clip(1 - Sword.Cut).SpeedCmS(TailTime + Sword.Time, Dt);
}

void AZankaCharacter::StopSwordTravel()
{
	if (!SwordSource) return;
	auto* Move = GetCharacterMovement();
	Move->RemoveRootMotionSourceByID(SwordSourceId);
	// 空中で打ち切られたときは横の勢いを残す（転がりの EndRoll と同じ。足場を外れた直後に止めるとその場で落ちる）。
	if (Move->IsMovingOnGround()) Move->Velocity.X = Move->Velocity.Y = 0.;
	SwordSource.Reset();
}

void AZankaCharacter::CancelSword()
{
	if (Sword.Cutting())
	{
		StopSwordTravel();
		if (auto* Anim = Cast<UZankaAnimInstance>(GetMesh()->GetAnimInstance())) Anim->StopAction(.15f);
	}
	Sword.Cancel();
	PendingContact = INDEX_NONE;
	Katana->SetVisibility(false);
}

void AZankaCharacter::AdvanceSword(float Dt)
{
	if (Sword.MustCancel(IsInputLocked(), GetCharacterMovement()->IsMovingOnGround()))
	{
		CancelSword();
		return;
	}
	const int32 Cut = Sword.Cut;
	const double Linger = GuardClip ? UZankaSettings::Get()->CombatLingerS : 0.;
	if (Sword.Advance(Dt, Linger)) PendingContact = Cut;
	if (!Sword.Cutting()) StopSwordTravel();
	if (bIsCrouched || GetCharacterMovement()->bWantsToCrouch) Sword.GuardLeft = 0.;
}

void AZankaCharacter::UpdateKatana()
{
	const int32 Contact = PendingContact;
	PendingContact = INDEX_NONE;
	if (!Sword.Cutting() && !Sword.Guarding() && Contact == INDEX_NONE)
	{
		Katana->SetVisibility(false);
		return;
	}
	USkeletalMeshComponent* Body = GetMesh();
	const auto& S = *UZankaSettings::Get();
	auto Palm = [Body, &S](FName Hand, FName Arm)
	{
		const FVector Wrist = Body->GetSocketLocation(Hand);
		return Wrist + (Wrist - Body->GetSocketLocation(Arm)).GetSafeNormal() * S.KatanaPalmForwardCm;
	};
	const FVector Left = Palm(TEXT("LeftHand"), TEXT("LeftForeArm"));
	const FVector Right = Palm(TEXT("RightHand"), TEXT("RightForeArm"));
	const FVector Dir = (Right - Left).GetSafeNormal();
	if (Dir.IsNearlyZero())
	{
		Katana->SetVisibility(false);
		UE_LOG(LogZanka, Warning, TEXT("ZANKA_SWORD 両手から刀の向きを求められません"));
		return;
	}
	const FVector Origin = Left - Dir * S.KatanaKashiraBackCm;
	const double T = FMath::Clamp((FMath::Abs(Dir.Z) - .6) / .25, 0., 1.);
	const FVector Reference = FMath::Lerp(FVector::UpVector, -GetActorForwardVector(), T).GetSafeNormal();
	FVector Spine = FVector::VectorPlaneProject(Reference, Dir).GetSafeNormal();
	if (Spine.IsNearlyZero()) Spine = FVector::VectorPlaneProject(FVector::UpVector, Dir).GetSafeNormal();
	const FTransform Pose(FRotationMatrix::MakeFromYZ(-Dir, Spine).ToQuat(), Origin);
	Katana->SetWorldTransform(Pose);
	Katana->SetVisibility(Sword.Cutting() || Sword.Guarding());
	if (Contact == INDEX_NONE) return;

	// katana_manifest.json の露出長は約70cm、切先の反りは約6cm。UE では刀身が -Y。
	const FVector Root = Pose.TransformPosition(FVector(0., -30., 0.));
	const FVector Tip = Pose.TransformPosition(FVector(0., -100., 6.));
	UE_LOG(LogZanka, Display, TEXT("ZANKA_SWORD contact cut=%s t=%.2f root=%s tip=%s forward=%s"),
		Contact ? TEXT("B") : TEXT("A"), ZankaSword::Clip(Contact).ContactTime(),
		*Root.ToString(), *Tip.ToString(), *CutForward.ToString());
	OnSwordContact.Broadcast(Contact, Root, Tip, CutForward);
}
