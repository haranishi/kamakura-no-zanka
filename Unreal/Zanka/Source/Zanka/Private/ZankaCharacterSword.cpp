#include "ZankaCharacter.h"

#include "Zanka.h"
#include "ZankaAnimInstance.h"
#include "ZankaCombatComponent.h"
#include "ZankaSettings.h"
#include "ZankaSkeleton.h"
#include "Animation/AnimSequence.h"
#include "Components/SkeletalMeshComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/SkeletalMesh.h"
#include "Engine/StaticMesh.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "GameFramework/RootMotionSource.h"
#include "Math/RotationMatrix.h"
#include "ReferenceSkeleton.h"

void AZankaCharacter::LoadSword()
{
	const UZankaSettings& S = *UZankaSettings::Get();
	USkeletalMesh* Body = GetMesh()->GetSkeletalMeshAsset();
	BodyRig = FZankaSkeleton::Find(GetMesh());
	auto Load = [Body](const TSoftObjectPtr<UAnimSequence>& Path) -> UAnimSequence*
	{
		UAnimSequence* Clip = Body && !Path.IsNull() ? Path.LoadSynchronous() : nullptr;
		return Clip && Clip->GetSkeleton() == Body->GetSkeleton() ? Clip : nullptr;
	};
	const bool bLegacyCuts = BodyRig && !BodyRig->IsManny();
	GuardClip = bLegacyCuts ? Load(S.SwordGuard) : nullptr;
	CutAClip = bLegacyCuts ? Load(S.SwordCutA) : nullptr;
	CutBClip = bLegacyCuts ? Load(S.SwordCutB) : nullptr;
	Katana->SetStaticMesh(S.KatanaMesh.LoadSynchronous());
	Saya->SetStaticMesh(S.SayaMesh.IsNull() ? nullptr : S.SayaMesh.LoadSynchronous());
	bSayaRestHips = false;
	if (Body && BodyRig)
	{
		const FReferenceSkeleton& Ref = Body->GetRefSkeleton();
		const int32 Hips = Ref.FindBoneIndex(BodyRig->Hips);
		if (Hips != INDEX_NONE)
		{
			// 現在の腰と同じメッシュ基準で比べるため、安静時も根まで含める。
			SayaRestHips = Ref.GetRefBonePose()[Hips];
			for (int32 Parent = Ref.GetParentIndex(Hips); Parent != INDEX_NONE; Parent = Ref.GetParentIndex(Parent))
				SayaRestHips = SayaRestHips * Ref.GetRefBonePose()[Parent];
			bSayaRestHips = true;
		}
	}
	if (auto* Anim = Cast<UZankaAnimInstance>(GetMesh()->GetAnimInstance())) Anim->SetGuardClip(GuardClip);
}

bool AZankaCharacter::IsCutting() const
{
	return Sword.Cutting() || Combat->Attacking();
}

void AZankaCharacter::HandleAttackPressed()
{
	if (Combat->Enabled())
	{
		Combat->Attack(TEXT("Sword_Regular_A"), SwordInput);
		return;
	}
	// 旧体の斬りが無いときは、押しても屈みを解除しない。
	if (!CutAClip || !CutBClip) return;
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
	if (Combat->Enabled())
	{
		SwordInput = Move;
		if (bAttack && !bRoll) OnAttackPressed.Broadcast();
		return;
	}
	if (!CutAClip || !CutBClip) return;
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
	Combat->CancelInput();
	if (Sword.Cutting())
	{
		StopSwordTravel();
		if (auto* Anim = Cast<UZankaAnimInstance>(GetMesh()->GetAnimInstance())) Anim->StopAction(.15f);
	}
	Sword.Cancel();
	PendingContact = INDEX_NONE;
	if (Combat->Busy()) return;
	// 中断（前転・会話・休止・離地）では刀をすぐ鞘へ戻す。手から鞘へ 0.4 秒かけて飛ばすと、前転中や休止の再開直後に空中を動いて見える。
	KatanaBlend = 0.f;
	UpdateKatana();
}

void AZankaCharacter::AdvanceSword(float Dt)
{
	if (Combat->Enabled())
	{
		if (bInputLocked || !GetCharacterMovement()->IsMovingOnGround()) Combat->CancelInput();
		return;
	}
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
	const FTransform HipsNow = Body->GetSocketTransform(BodyRig->Hips, RTS_Component);
	FTransform Pose = Desired * SayaRestHips.Inverse() * HipsNow * Body->GetComponentTransform();
	// 腰までの位置だけを体に合わせ、鞘と刀の長さを保つ。
	Pose.SetScale3D(FVector::OneVector);
	return Pose;
}

bool AZankaCharacter::HasSaya() const
{
	return Saya && Saya->GetStaticMesh() && BodyRig && bSayaRestHips;
}

bool AZankaCharacter::GetKatanaGrip(FTransform& Pose) const
{
	const auto& S = *UZankaSettings::Get();
	const USkeletalMeshComponent* Body = GetMesh();
	if (!BodyRig || Body->GetBoneIndex(BodyRig->Hands[1]) == INDEX_NONE) return false;
	if (S.bKatanaRightHand)
	{
		// 手の世界行列に体の縮尺が入っているので、位置にだけ一度掛ける。
		const FTransform Hand = Body->GetSocketTransform(BodyRig->Hands[1], RTS_World);
		Pose = FTransform(Hand.GetRotation() * S.KatanaHandRotation.Quaternion(), Hand.TransformPosition(S.KatanaHandOffsetCm));
		return true;
	}
	if (Body->GetBoneIndex(BodyRig->Hands[0]) == INDEX_NONE || Body->GetBoneIndex(BodyRig->Forearms[0]) == INDEX_NONE
		|| Body->GetBoneIndex(BodyRig->Forearms[1]) == INDEX_NONE) return false;
	auto Palm = [Body, &S](FName Hand, FName Arm)
	{
		const FVector Wrist = Body->GetSocketLocation(Hand);
		return Wrist + (Wrist - Body->GetSocketLocation(Arm)).GetSafeNormal() * S.KatanaPalmForwardCm;
	};
	const FVector Left = Palm(BodyRig->Hands[0], BodyRig->Forearms[0]);
	const FVector Right = Palm(BodyRig->Hands[1], BodyRig->Forearms[1]);
	const FVector Dir = (Right - Left).GetSafeNormal();
	if (Dir.IsNearlyZero()) return false;
	const FVector Origin = Left - Dir * S.KatanaKashiraBackCm;
	const double T = FMath::Clamp((FMath::Abs(Dir.Z) - .6) / .25, 0., 1.);
	const FVector Reference = FMath::Lerp(FVector::UpVector, -GetActorForwardVector(), T).GetSafeNormal();
	FVector Spine = FVector::VectorPlaneProject(Reference, Dir).GetSafeNormal();
	if (Spine.IsNearlyZero()) Spine = FVector::VectorPlaneProject(FVector::UpVector, Dir).GetSafeNormal();
	Pose = FTransform(FRotationMatrix::MakeFromYZ(-Dir, Spine).ToQuat(), Origin);
	return true;
}

void AZankaCharacter::UpdateKatana()
{
	const int32 Contact = PendingContact;
	PendingContact = INDEX_NONE;
	const auto& S = *UZankaSettings::Get();
	const bool bDrawn = Combat->Drawn() || Sword.Cutting() || Sword.Guarding() || Contact != INDEX_NONE;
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
	FTransform Pose;
	if (!GetKatanaGrip(Pose))
	{
		Katana->SetVisibility(false);
		UE_LOG(LogZanka, Warning, TEXT("ZANKA_SWORD 手から刀の向きを求められません"));
		return;
	}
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
	const auto [Root, Tip] = ZankaCombat::FBlade::FromGrip(Pose);
	UE_LOG(LogZanka, Display, TEXT("ZANKA_SWORD contact cut=%s t=%.2f root=%s tip=%s forward=%s"),
		Contact ? TEXT("B") : TEXT("A"), ZankaSword::Clip(Contact).ContactTime(),
		*Root.ToString(), *Tip.ToString(), *CutForward.ToString());
	OnSwordContact.Broadcast(Contact, Root, Tip, CutForward);
}
