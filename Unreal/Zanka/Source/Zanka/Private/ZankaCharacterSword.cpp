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
	Saya->SetStaticMesh(S.SayaMesh.IsNull() ? nullptr : S.SayaMesh.LoadSynchronous());
	bSayaRestHips = false;
	if (Body)
	{
		const FReferenceSkeleton& Ref = Body->GetRefSkeleton();
		const int32 Hips = Ref.FindBoneIndex(TEXT("Hips"));
		if (Hips != INDEX_NONE && Ref.GetParentIndex(Hips) == INDEX_NONE)
		{
			SayaRestHips = Ref.GetRefBonePose()[Hips];
			bSayaRestHips = true;
		}
	}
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
	// 中断（前転・会話・休止・離地）では刀をすぐ鞘へ戻す。手から鞘へ 0.4 秒かけて飛ばすと、前転中や休止の再開直後に空中を動いて見える。
	KatanaBlend = 0.f;
	UpdateKatana();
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

// 鞘の世界での位置。口の位置と向きを、安静時の体の座標系で決め、腰の骨の動き（安静時からの差）だけを追わせる。
FTransform AZankaCharacter::SayaWorld() const
{
	const UZankaSettings& S = *UZankaSettings::Get();
	USkeletalMeshComponent* Body = GetMesh();
	// 刀身は鞘の局所の -Y 向き（刀と同じ軸の約束）。口から鐺へ、後ろ・下・やや外（左）へ。
	const float Down = FMath::DegreesToRadians(S.SayaDownDeg);
	const float Out = FMath::DegreesToRadians(S.SayaOutDeg);
	const FVector Blade(-FMath::Cos(Down) * FMath::Cos(Out), -FMath::Cos(Down) * FMath::Sin(Out), -FMath::Sin(Down));
	// 峰（局所の +Z）は下向き。刃は上（刃を上にして差す）。
	const FVector Spine = FVector::VectorPlaneProject(-FVector::UpVector, Blade).GetSafeNormal();
	// 体の座標系の前（X）は、メッシュの向きの補正（BodyYawOffsetDeg）の逆。傾きの層と同じ約束で口の位置と向きを回す。
	const FQuat Frame(FVector::ZAxisVector, FMath::DegreesToRadians(-Body->GetRelativeRotation().Yaw));
	const FTransform Desired(Frame * FRotationMatrix::MakeFromYZ(-Blade, Spine).ToQuat(), Frame.RotateVector(S.SayaMouthCm));
	const FTransform HipsNow = bSayaRestHips ? Body->GetSocketTransform(TEXT("Hips"), RTS_Component) : SayaRestHips;
	return Desired * SayaRestHips.Inverse() * HipsNow * Body->GetComponentTransform();
}

bool AZankaCharacter::HasSaya() const
{
	return Saya && Saya->GetStaticMesh() && bSayaRestHips;
}

void AZankaCharacter::UpdateKatana()
{
	const int32 Contact = PendingContact;
	PendingContact = INDEX_NONE;
	const auto& S = *UZankaSettings::Get();
	USkeletalMeshComponent* Body = GetMesh();
	const bool bDrawn = Sword.Cutting() || Sword.Guarding() || Contact != INDEX_NONE;
	const bool bHasSaya = HasSaya();
	// 鞘が無いときは従来どおり、構えの間だけ手に出す。
	if (bHasSaya)
	{
		// 骨の確定の通知は 1 コマに複数回来ることがある。進めるのは 1 コマに 1 回だけ。
		if (GFrameCounter != KatanaBlendFrame)
		{
			KatanaBlendFrame = GFrameCounter;
			const float Dt = GetWorld() ? GetWorld()->GetDeltaSeconds() : 0.f;
			KatanaBlend = FMath::FInterpConstantTo(KatanaBlend, bDrawn ? 1.f : 0.f, Dt, 1.f / (bDrawn ? S.DrawS : S.SheatheS));
		}
	}
	else
	{
		KatanaBlend = bDrawn ? 1.f : 0.f;
	}
	FTransform Sheathed = FTransform::Identity;
	if (bHasSaya)
	{
		const FTransform SayaPose = SayaWorld();
		Saya->SetWorldTransform(SayaPose);
		Saya->SetVisibility(true);
		// 刀は鞘の口に鍔が当たる位置まで納める（刀の座標では +Y が柄頭側。刀身は -Y）。
		Sheathed = FTransform(FQuat::Identity, FVector(0., S.KatanaInSayaCm, 0.)) * SayaPose;
	}
	else if (Saya)
	{
		Saya->SetVisibility(false);
	}
	// 当たりの通知は、刀がまだ鞘にあるコマ（時間が進まないコマ）でも落とさない。
	if (KatanaBlend <= 0.f && Contact == INDEX_NONE)
	{
		if (bHasSaya)
		{
			Katana->SetWorldTransform(Sheathed);
			Katana->SetVisibility(true);
		}
		else
		{
			Katana->SetVisibility(false);
		}
		return;
	}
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
	FTransform Shown = Pose;
	if (KatanaBlend < 1.f && bHasSaya)
	{
		// 抜くときは鞘の口から刀身が出てから手へ振る。位置は後半で急ぎ、向きは前半から回す。
		const float Alpha = FMath::SmoothStep(0.f, 1.f, KatanaBlend);
		const float Slide = FMath::Pow(Alpha, 1.5f);
		Shown.SetLocation(FMath::Lerp(Sheathed.GetLocation(), Pose.GetLocation(), Slide));
		Shown.SetRotation(FQuat::Slerp(Sheathed.GetRotation(), Pose.GetRotation(), Alpha).GetNormalized());
	}
	Katana->SetWorldTransform(Shown);
	Katana->SetVisibility(true);
	if (Contact == INDEX_NONE) return;

	// katana_manifest.json の露出長は約70cm、切先の反りは約6cm。UE では刀身が -Y。
	const FVector Root = Pose.TransformPosition(FVector(0., -30., 0.));
	const FVector Tip = Pose.TransformPosition(FVector(0., -100., 6.));
	UE_LOG(LogZanka, Display, TEXT("ZANKA_SWORD contact cut=%s t=%.2f root=%s tip=%s forward=%s"),
		Contact ? TEXT("B") : TEXT("A"), ZankaSword::Clip(Contact).ContactTime(),
		*Root.ToString(), *Tip.ToString(), *CutForward.ToString());
	OnSwordContact.Broadcast(Contact, Root, Tip, CutForward);
}
