#include "ZankaCombatComponent.h"

#include "Zanka.h"
#include "ZankaAnimInstance.h"
#include "ZankaCharacter.h"
#include "ZankaSettings.h"
#include "ZankaSquad.h"
#include "Animation/AnimSequence.h"
#include "Components/CapsuleComponent.h"
#include "Components/SkeletalMeshComponent.h"
#include "Engine/SkeletalMesh.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "GameFramework/SpringArmComponent.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "Materials/MaterialInterface.h"

UZankaCombatComponent::UZankaCombatComponent()
{
	PrimaryComponentTick.bCanEverTick = true;
	PrimaryComponentTick.bStartWithTickEnabled = false;
	// 相手も移動を終え、手の骨が確定した後に一度だけ掃く。
	PrimaryComponentTick.TickGroup = TG_PostUpdateWork;
}

AZankaCharacter* UZankaCombatComponent::Person() const
{
	return CastChecked<AZankaCharacter>(GetOwner());
}

UZankaAnimInstance* UZankaCombatComponent::Anim() const
{
	return Cast<UZankaAnimInstance>(Person()->GetMesh()->GetAnimInstance());
}

int32 UZankaCombatComponent::MaxHP() const
{
	const auto& S = UZankaCombatSettings::Get();
	return bFoe ? S.FoeHP : S.PlayerHP;
}

void UZankaCombatComponent::Configure(bool bManny)
{
	AZankaCharacter* Owner = Person();
	bFoe = Owner->IsA<AZankaFoe>();
	if (!bManny)
	{
		if (bEnabled) ResetFight();
		bEnabled = false;
		Clips.Reset();
		Cloth = nullptr;
		SetComponentTickEnabled(false);
		return;
	}
	USkeletalMeshComponent* Mesh = Owner->GetMesh();
	const auto& S = UZankaCombatSettings::Get();
	if (!bEnabled)
	{
		Health = MaxHP();
		for (const auto& Entry : S.Clips)
		{
			UAnimSequence* Clip = Entry.Value.IsEmpty() ? nullptr : LoadObject<UAnimSequence>(nullptr, *Entry.Value);
			if (Clip && Clip->GetSkeleton() == Mesh->GetSkeletalMeshAsset()->GetSkeleton()) Clips.Add(Entry.Key, Clip);
			else UE_LOG(LogZanka, Error, TEXT("戦闘の動きを読み込めません %s"), *Entry.Key.ToString());
		}
		bEnabled = true;
		SetComponentTickEnabled(true);
	}
	// 休止画面で感度を変えても残り体力や再生位置を初期化しない。
	UMaterialInterface* Material = bFoe ? LoadObject<UMaterialInterface>(nullptr, *S.FoeMaterial) : Mesh->GetMaterial(0);
	Cloth = Material ? UMaterialInstanceDynamic::Create(Material, this) : nullptr;
	if (Cloth)
	{
		for (int32 I = 0; I < Mesh->GetNumMaterials(); ++I) Mesh->SetMaterial(I, Cloth);
		Cloth->SetVectorParameterValue(TEXT("FlashColor"), FLinearColor(1.f, .28f, .1f));
		UpdateFlash(0.f);
	}
	else UE_LOG(LogZanka, Warning, TEXT("戦闘の布の材質を読み込めません"));
}

bool UZankaCombatComponent::CanRoll() const
{
	using ZankaCombat::EState;
	return FreezeLeft <= 0.f && State != EState::Stagger && State != EState::Down && State != EState::Pose;
}

bool UZankaCombatComponent::Drawn() const
{
	return bEnabled && (bFoe || Busy() || Linger > 0.f);
}

void UZankaCombatComponent::Stop(bool bKeepPose)
{
	// 前の踏み込みを次の差し込みに混ぜない。空中の落下速度は変えない。
	if (Busy())
	{
		if (auto* Instance = Anim())
		{
			// 連続斬りでは、前の姿勢だけを残して立ち姿が一瞬混ざるのを防ぐ。
			if (bKeepPose) Instance->SetActionRate(0.f);
			Instance->StopAction(bKeepPose ? .06f : 0.f);
		}
		auto* Movement = Person()->GetCharacterMovement();
		Movement->Velocity.X = Movement->Velocity.Y = 0.;
	}
	Chain.Clear();
	Swing = {};
	Action = NAME_None;
	State = ZankaCombat::EState::Idle;
	Time = Length = PushLeft = FreezeLeft = 0.f;
	bHoldingEnd = false;
}

void UZankaCombatComponent::CancelInput()
{
	using ZankaCombat::EState;
	if (State == EState::Attack || State == EState::Recovery || State == EState::Block || State == EState::Windup) Stop();
	Linger = 0.f;
}

void UZankaCombatComponent::ResetFight()
{
	Stop();
	Locked.Reset();
	Health = MaxHP();
	FlashLeft = Linger = 0.f;
	UpdateFlash(0.f);
	Person()->GetCapsuleComponent()->SetCollisionResponseToChannel(ECC_Pawn, ECR_Block);
}

void UZankaCombatComponent::Face(FVector Direction)
{
	const FVector Unit = Direction.GetSafeNormal2D();
	if (!Unit.IsNearlyZero()) Person()->SetActorRotation(Unit.Rotation());
}

bool UZankaCombatComponent::Start(ZankaCombat::EState Next, FName Clip, float Rate)
{
	using ZankaCombat::EState;
	UAnimSequence* Asset = Clips.FindRef(Clip).Get();
	auto* Instance = Anim();
	Stop(State == EState::Windup && Next == EState::Attack);
	if (!bEnabled || !Asset || !Instance) return false;
	AZankaCharacter* Owner = Person();
	Owner->StopInput(true);
	const bool bFixed = Next == EState::Block || Next == EState::Windup || Next == EState::Pose;
	// A・B の末尾と専用の戻りの先頭は、元からつながった姿勢。
	const auto* Move = UZankaCombatSettings::Get().Moves.Find(Clip);
	const float Out = bFixed || Next == EState::Down || (Move && !Move->Return.IsNone()) ? 0.f : .06f;
	const float In = Next == EState::Pose || Next == EState::Recovery ? 0.f : .06f;
	if (Instance->PlayAction(Asset, In, Out, Rate, true) <= 0.f) return false;
	Action = Clip;
	State = Next;
	Length = Asset->GetPlayLength();
	RateNow = Rate;
	if (bFixed) Instance->HoldAction(UZankaCombatSettings::Get().BlockPoseS);
	if (Next == EState::Attack)
	{
		// 向きが決まった瞬間を速度計の原点にする。抜刀が終わるコマは描画の刻みで変わる。
		FTransform Grip;
		if (Owner->GetKatanaGrip(Grip))
		{
			const auto& S = UZankaCombatSettings::Get();
			Swing.Sample(ZankaCombat::FBlade::FromGrip(Grip), 0., S.BladeOn, S.BladeOff, false, [](const ZankaCombat::FSweep&) {});
		}
		UE_LOG(LogZanka, Display, TEXT("ZANKA_COMBAT_ATTACK t=%.3f who=%s move=%s"),
			GetWorld()->GetTimeSeconds(), *Owner->GetName(), *Clip.ToString());
	}
	return true;
}

bool UZankaCombatComponent::Attack(FName Name, FVector Direction)
{
	using ZankaCombat::EState;
	AZankaCharacter* Owner = Person();
	if (!bEnabled || Owner->IsInputLocked() || Owner->IsRolling() || Owner->bIsCrouched ||
		Owner->GetCharacterMovement()->bWantsToCrouch || !Owner->GetCharacterMovement()->IsMovingOnGround()) return false;
	const auto& Moves = UZankaCombatSettings::Get().Moves;
	if (Attacking()) return Name == TEXT("Sword_Regular_A") && Chain.Queue(Moves.FindChecked(Action), Time);
	if ((Busy() && State != EState::Windup) || FreezeLeft > 0.f) return false;
	const auto* Move = Moves.Find(Name);
	if (!Move) return false;
	if (AZankaCharacter* Enemy = Target()) Direction = Enemy->GetActorLocation() - Owner->GetActorLocation();
	Face(Direction);
	return Start(EState::Attack, Name, Move->Rate);
}

void UZankaCombatComponent::Guard(bool bHeld, FVector Direction)
{
	using ZankaCombat::EState;
	if (!bEnabled || FreezeLeft > 0.f) return;
	if (!bHeld)
	{
		if (State == EState::Block) Stop();
		return;
	}
	AZankaCharacter* Owner = Person();
	if (Owner->IsInputLocked() || Owner->IsRolling() || Owner->bIsCrouched ||
		!Owner->GetCharacterMovement()->IsMovingOnGround() || (Busy() && State != EState::Block)) return;
	if (AZankaCharacter* Enemy = Target()) Direction = Enemy->GetActorLocation() - Owner->GetActorLocation();
	Face(Direction);
	if (!Busy()) Start(EState::Block, TEXT("Sword_Block"));
}

bool UZankaCombatComponent::Windup(FVector Direction)
{
	Face(Direction);
	return Start(ZankaCombat::EState::Windup, TEXT("Sword_Block"));
}

bool UZankaCombatComponent::Pose(FName Name, float Seconds)
{
	if (!Clips.Contains(Name) || !Start(ZankaCombat::EState::Pose, Name)) return false;
	Anim()->HoldAction(Seconds);
	Person()->KatanaBlend = 1.f;
	Locked.Reset();
	return true;
}

void UZankaCombatComponent::Freeze()
{
	FreezeLeft = UZankaCombatSettings::Get().HitStopS;
	FreezeFrame = GFrameCounter;
	if (FreezeLeft > 0.f)
	{
		if (auto* Instance = Anim()) Instance->SetActionRate(0.f);
		Person()->GetCharacterMovement()->StopMovementImmediately();
	}
}

void UZankaCombatComponent::React(FName Hit, FVector ToSource)
{
	using ZankaCombat::EState;
	AZankaCharacter* Owner = Person();
	if (Owner->IsRolling()) Owner->EndRoll(true);
	if (Owner->bIsCrouched) Owner->GetCharacterMovement()->UnCrouch(false);
	Owner->UnCrouch();
	Face(ToSource);
	if (Health > 0)
	{
		Start(EState::Stagger, Hit);
		return;
	}
	Locked.Reset();
	if (!Start(EState::Down, TEXT("Death01")))
	{
		State = EState::Down;
		bHoldingEnd = true;
	}
	// 倒れた人は床に残し、後続の足だけ通す。
	Owner->GetCapsuleComponent()->SetCollisionResponseToChannel(ECC_Pawn, ECR_Ignore);
	if (bFoe) Owner->SetLifeSpan(UZankaCombatSettings::Get().DisappearS);
	else UE_LOG(LogZanka, Display, TEXT("ZANKA_COMBAT_PLAYER_DOWN"));
}

void UZankaCombatComponent::Receive(AZankaCharacter& Source, const ZankaCombat::FMove& Move)
{
	using namespace ZankaCombat;
	const auto& S = UZankaCombatSettings::Get();
	AZankaCharacter* Owner = Person();
	const FVector ToSource = Source.GetActorLocation() - Owner->GetActorLocation();
	const bool bBlocked = State == EState::Block && InGuard(Owner->GetActorForwardVector(), ToSource, S.BlockArcDeg);
	const int32 Before = Health;
	Health = Hurt(Health, Move.Damage, bBlocked);
	if (bBlocked) PushLeft = S.BlockPushCm;
	else
	{
		React(Move.Hit, ToSource);
		FlashLeft = S.FlashS;
	}
	Source.Combat->Freeze();
	Freeze();
	UE_LOG(LogZanka, Display, TEXT("ZANKA_COMBAT_HIT t=%.3f from=%s to=%s move=%s clip_s=%.3f blocked=%d damage=%d hp=%d"),
		GetWorld()->GetTimeSeconds(), *Source.GetName(), *Owner->GetName(), *Move.Name.ToString(),
		Source.Combat->ClipTime(), int32(bBlocked), Before - Health, Health);
}

void UZankaCombatComponent::Trace(const ZankaCombat::FSweep& Sweep, const ZankaCombat::FMove& Move)
{
	const auto& S = UZankaCombatSettings::Get();
	for (TActorIterator<AZankaCharacter> It(GetWorld()); It; ++It)
	{
		AZankaCharacter* Other = *It;
		UZankaCombatComponent* Victim = Other->Combat;
		if (!Victim->Enabled() || bFoe == Victim->bFoe || Victim->Down() ||
			ZankaCombat::Invulnerable(Other->IsRolling(), Other->RollSeconds, S.RollSafeFromS, S.RollSafeToS)) continue;
		const auto* Body = Other->GetCapsuleComponent();
		if (Sweep.Touches(Body->GetComponentLocation(), Body->GetScaledCapsuleHalfHeight() + S.BladeRadiusCm,
			Body->GetScaledCapsuleRadius() + S.BladeRadiusCm) && Swing.Mark(Other->GetUniqueID()))
			Victim->Receive(*Person(), Move);
	}
}

void UZankaCombatComponent::UpdateFlash(float Dt)
{
	const float Duration = UZankaCombatSettings::Get().FlashS;
	FlashLeft = FMath::Max(0.f, FlashLeft - Dt);
	if (Cloth) Cloth->SetScalarParameterValue(TEXT("Flash"),
		Duration > 0.f ? 1.f - FMath::Abs(2.f * FlashLeft / Duration - 1.f) : 0.f);
}

void UZankaCombatComponent::TickComponent(float Dt, ELevelTick TickType, FActorComponentTickFunction* TickFunction)
{
	using ZankaCombat::EState;
	Super::TickComponent(Dt, TickType, TickFunction);
	if (!bEnabled || Dt <= 0.f) return;
	if (FlashLeft > 0.f) UpdateFlash(Dt);
	Linger = FMath::Max(0.f, Linger - Dt);
	if (!Busy() || State == EState::Pose || bHoldingEnd) return;
	if (FreezeLeft > 0.f)
	{
		// 攻め手と受け手の更新順によって、停止が一コマ短くならないようにする。
		if (FreezeFrame == GFrameCounter) return;
		FreezeLeft -= Dt;
		if (FreezeLeft > 0.f) return;
		if (State != EState::Block)
		{
			if (auto* Instance = Anim()) Instance->SetActionRate(RateNow);
			return;
		}
	}
	if (PushLeft > 0.f)
	{
		Person()->AddActorWorldOffset(-Person()->GetActorForwardVector() * PushLeft, true);
		PushLeft = 0.f;
	}
	if (State == EState::Block || State == EState::Windup) return;
	const float Before = Time;
	Time += Dt * RateNow;
	if (Down())
	{
		if (Time + Dt * RateNow >= Length - .001f)
		{
			if (auto* Instance = Anim()) Instance->HoldAction(Length - .002f);
			bHoldingEnd = true;
		}
		return;
	}
	const bool bEnded = Time + 1.e-5f >= Length;
	if (Attacking())
	{
		const auto& S = UZankaCombatSettings::Get();
		const auto& Move = S.Moves.FindChecked(Action);
		FTransform Grip;
		// 抜刀で鞘から手に飛ぶ区間は、振りの速さに含めない。
		if (Person()->GetKatanaGrip(Grip))
			Swing.Sample(ZankaCombat::FBlade::FromGrip(Grip), Dt, S.BladeOn, S.BladeOff,
				Person()->KatanaBlend >= .999f && Time >= Move.HitFromS,
				[this, &Move](const ZankaCombat::FSweep& Sweep) { Trace(Sweep, Move); });
		if (FreezeLeft > 0.f) return;
		const FName Next = Chain.Follow(Move, Before, Time, bEnded);
		if (!Next.IsNone())
		{
			if (Next == Move.Return) Start(EState::Recovery, Next);
			else
			{
				Stop(true);
				Attack(Next, Person()->SwordInput);
			}
			return;
		}
	}
	if (bEnded)
	{
		Stop();
		Linger = UZankaSettings::Get()->CombatLingerS;
	}
}

AZankaCharacter* UZankaCombatComponent::Target() const
{
	AZankaCharacter* Other = Locked.Get();
	return Other && !Other->Combat->Down() &&
		FVector::Dist(Person()->GetActorLocation(), Other->GetActorLocation()) <= UZankaCombatSettings::Get().LockRangeCm
		? Other : nullptr;
}

void UZankaCombatComponent::UpdateView(FRotator& View, bool bToggle, float Dt)
{
	if (!bEnabled || bFoe) return;
	auto* Hero = Person();
	if (bToggle && !Down() && State != ZankaCombat::EState::Pose)
	{
		if (Target()) Locked.Reset();
		else
		{
			double Best = UZankaCombatSettings::Get().LockRangeCm;
			for (TActorIterator<AZankaFoe> It(GetWorld()); It; ++It)
			{
				const FVector Delta = It->GetActorLocation() - Hero->GetActorLocation();
				if (It->Combat->Down() || FVector::DotProduct(Delta, Hero->GetActorForwardVector()) <= 0.) continue;
				if (Delta.Size() < Best)
				{
					Best = Delta.Size();
					Locked = *It;
				}
			}
		}
	}
	const auto& S = *UZankaSettings::Get();
	float Distance = S.CameraDistanceCm;
	if (const auto* Enemy = Target())
	{
		// 腕の根元は主人公のまま。近い相手ほど横から見て、肩に敵を隠さない。
		const FVector Delta = Enemy->GetActorLocation() - Hero->GetActorLocation();
		const double Range = Delta.Size2D();
		const double Bias = FMath::Clamp(6500. / FMath::Max(Range, 1.), 4., 32.);
		const double Pitch = FMath::Clamp(-18. + Range * .008, -18., -7.);
		View = FMath::RInterpTo(View, FRotator(Pitch, Delta.Rotation().Yaw - Bias, 0), Dt, 7.f);
		View.Pitch = FMath::Clamp(FRotator::NormalizeAxis(View.Pitch), double(S.PitchMinDeg), double(S.PitchMaxDeg));
		Distance = FMath::Max(Distance, 425.f);
		bFraming = true;
	}
	else Locked.Reset();
	if (bFraming)
	{
		float& Arm = Hero->CameraBoom->TargetArmLength;
		Arm = FMath::FInterpTo(Arm, Distance, Dt, 6.f);
		if (!Locked.IsValid() && FMath::Abs(Arm - Distance) < .1f)
		{
			Arm = Distance;
			bFraming = false;
		}
	}
}
