#include "ZankaMotionProbe.h"

#include "Zanka.h"
#include "ZankaAnimInstance.h"
#include "ZankaCharacter.h"
#include "ZankaCombatComponent.h"
#include "ZankaLocomotionComponent.h"
#include "ZankaSafeReturnComponent.h"
#include "ZankaSettings.h"
#include "ZankaSkeleton.h"
#include "ZankaWalkBot.h"
#include "Components/BoxComponent.h"
#include "Components/CapsuleComponent.h"
#include "Components/SkeletalMeshComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Dom/JsonObject.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "GameFramework/Controller.h"
#include "HAL/FileManager.h"
#include "HAL/IConsoleManager.h"
#include "Kismet/GameplayStatics.h"
#include "Misc/FileHelper.h"
#include "Misc/Paths.h"
#include "Serialization/JsonSerializer.h"
#include "Serialization/JsonWriter.h"

namespace ZankaMotionTrial
{
enum class EInput { Idle, Walk, Stop, Run, Lower, Sneak, Rise, Roll, CutA, CutB };
struct FStep
{
	const TCHAR* Name;
	EInput Input;
	int32 Frames;
};

constexpr int32 Hz = FZankaFootMetrics::Hz;
// 足元の高さのずれの許容（cm）。床へのめり込みや浮きを 1 cm 以内に。
constexpr double BodyOffsetLimitCm = 1.;
constexpr FStep Steps[] = {
	{TEXT("idle"), EInput::Idle, 6 * Hz},
	{TEXT("walk"), EInput::Walk, 4 * Hz},
	{TEXT("walk_stop"), EInput::Stop, Hz},
	{TEXT("run"), EInput::Run, 4 * Hz},
	// 500 cm/s からの制動に約 0.78 秒。その後の 45 区間を最後まで採る。
	{TEXT("run_stop"), EInput::Stop, 2 * Hz},
	{TEXT("crouch"), EInput::Lower, Hz / 4},
	{TEXT("crouch_walk"), EInput::Sneak, 3 * Hz},
	{TEXT("crouch_stop"), EInput::Stop, Hz},
	{TEXT("stand"), EInput::Rise, Hz / 4},
	{TEXT("roll"), EInput::Roll, 0},
	{TEXT("sword_cut_a"), EInput::CutA, 13 * Hz / 10},
	{TEXT("sword_cut_b"), EInput::CutB, 12 * Hz / 10}
};
constexpr double FloorZ = 30000.;
// measure_clips の根の前進（縮尺 1）。突きの加速中に二通りの打ち切りを試す。
constexpr double RollCm = 522.2;
constexpr double DashTravelCm = 386.2;
constexpr int32 HitTrial = 108;
constexpr int32 RollTrial = 156;
constexpr int32 Interrupt = 14;
constexpr int32 LastFrame = RollTrial + Interrupt + 76;

static bool IsCut(EInput Input)
{
	return Input == EInput::CutA || Input == EInput::CutB;
}

static bool IsGait(EInput Input)
{
	return Input == EInput::Walk || Input == EInput::Run || Input == EInput::Sneak;
}

static bool IsFixedStep(float Dt)
{
	return FMath::IsNearlyEqual(Dt, 1.f / Hz, .00001f);
}
}

UZankaMotionDriver::UZankaMotionDriver()
{
	PrimaryComponentTick.bCanEverTick = true;
	PrimaryComponentTick.TickGroup = TG_PrePhysics;
}

void UZankaMotionDriver::TickComponent(float Dt, ELevelTick TickType, FActorComponentTickFunction* TickFunction)
{
	Super::TickComponent(Dt, TickType, TickFunction);
	CastChecked<AZankaMotionProbe>(GetOwner())->Drive(Dt);
}

AZankaMotionProbe::AZankaMotionProbe()
{
	PrimaryActorTick.bCanEverTick = true;
	PrimaryActorTick.TickGroup = TG_PostUpdateWork;
	Driver = CreateDefaultSubobject<UZankaMotionDriver>(TEXT("MotionDriver"));
	UBoxComponent* Floor = CreateDefaultSubobject<UBoxComponent>(TEXT("TrialFloor"));
	SetRootComponent(Floor);
	// 可動床だと移動側が足場側の Tick を待ち、採取順が循環する。
	Floor->SetMobility(EComponentMobility::Static);
	Floor->SetCollisionObjectType(ECC_WorldStatic);
	Floor->InitBoxExtent(FVector(7500, 500, 50));
	Floor->SetGenerateOverlapEvents(false);
	Floor->SetCollisionEnabled(ECollisionEnabled::QueryOnly);
	Floor->SetCollisionResponseToAllChannels(ECR_Ignore);
	Floor->SetCollisionResponseToChannel(ECC_Pawn, ECR_Block);
}

void AZankaMotionProbe::Start(const TArray<FString>& Args, UWorld* World)
{
	using namespace ZankaMotionTrial;
	if (!World || !World->IsGameWorld() || Args.Num() != 1 || Args[0].IsEmpty() || Args[0].Len() > 64 ||
		Args[0] != FPaths::MakeValidFileName(Args[0], TEXT('_')) || TActorIterator<AZankaMotionProbe>(World))
	{
		UE_LOG(LogZanka, Warning, TEXT("ZANKA_MOTION_RESULT fail ラベルが不正か、すでに測定中です"));
		return;
	}
	FActorSpawnParameters Params;
	Params.SpawnCollisionHandlingOverride = ESpawnActorCollisionHandlingMethod::AlwaysSpawn;
	auto* Probe = World->SpawnActor<AZankaMotionProbe>(FVector(0, 0, FloorZ - 50.), FRotator::ZeroRotator, Params);
	if (!Probe)
	{
		UE_LOG(LogZanka, Error, TEXT("ZANKA_MOTION_RESULT fail 足場を作れません"));
		return;
	}
	Probe->Label = Args[0];
	auto* Hero = Cast<AZankaCharacter>(UGameplayStatics::GetPlayerPawn(World, 0));
	if (!Hero || !Hero->GetController() || Hero->IsInputLocked() || Hero->IsRolling() || Hero->IsCutting() || Hero->bIsCrouched ||
		AZankaWalkBot::IsDriving(Hero))
	{
		Probe->Finish(TEXT("操作できる立ち姿の主人公が必要です"));
		return;
	}
	USkeletalMeshComponent* Mesh = Hero->GetMesh();
	Probe->Rig = FZankaSkeleton::Find(Mesh);
	if (!Probe->Rig || !Cast<UZankaAnimInstance>(Mesh->GetAnimInstance()) || !Hero->Locomotion->HasCrouchWalk() ||
		(Probe->Rig->IsManny() && !Hero->Locomotion->HasCrouchIdle()) || Mesh->GetBoneIndex(Probe->Rig->Root) == INDEX_NONE ||
		Mesh->GetBoneIndex(Probe->Rig->Legs[0][2]) == INDEX_NONE || Mesh->GetBoneIndex(Probe->Rig->Legs[1][2]) == INDEX_NONE)
	{
		Probe->Finish(TEXT("主人公の動きか足首の骨がありません"));
		return;
	}
	Probe->OriginalTransform = Hero->GetActorTransform();
	Probe->Target = Hero;
	Hero->OnSwordContact.AddDynamic(Probe, &AZankaMotionProbe::RecordContact);
	Probe->bSafeReturnEnabled = Hero->SafeReturn->IsComponentTickEnabled();
	// 試験台の高さを安全な復帰先として本編に記録させない。
	Hero->SafeReturn->SetComponentTickEnabled(false);
	Hero->StopInput(true);
	const FVector StartPoint(0., 0., FloorZ + Hero->GetCapsuleComponent()->GetScaledCapsuleHalfHeight() + 2.);
	if (!Hero->SetActorLocationAndRotation(StartPoint, FRotator::ZeroRotator, false, nullptr, ETeleportType::TeleportPhysics))
	{
		Probe->Finish(TEXT("主人公を足場に置けません"));
		return;
	}
	UCharacterMovementComponent* Movement = Hero->GetCharacterMovement();
	Movement->SetMovementMode(MOVE_Walking);
	// 空の入力が台本を消さないよう、コントローラー → 台本 → 移動 → メッシュ → 採取の順に固定する。
	Probe->Driver->AddTickPrerequisiteActor(Hero->GetController());
	Movement->AddTickPrerequisiteComponent(Probe->Driver);
	Probe->AddTickPrerequisiteComponent(Movement);
	Probe->AddTickPrerequisiteComponent(Mesh);
	Probe->AddTickPrerequisiteComponent(Hero->Combat);
}

void AZankaMotionProbe::RecordContact(int32 CutIndex, FVector BladeRoot, FVector BladeTip, FVector Forward)
{
	using namespace ZankaMotionTrial;
	const EInput Input = Steps[Phase].Input;
	if (IsCut(Input) && CutIndex == (Input == EInput::CutA ? 0 : 1) && !BladeRoot.ContainsNaN()
		&& !BladeTip.ContainsNaN() && FVector::Distance(BladeRoot, BladeTip) > 69. && Forward.IsNormalized())
	{
		++Contacts[CutIndex];
	}
}

void AZankaMotionProbe::Drive(float Dt)
{
	using namespace ZankaMotionTrial;
	AZankaCharacter* Hero = Target.Get();
	if (!Hero || Hero->IsInputLocked() || bInputSent || !IsFixedStep(Dt))
	{
		Finish(TEXT("入力と採取を固定 60 Hz で続けられません"));
		return;
	}
	bInputSent = true;
	if (RootFrame != INDEX_NONE)
	{
		DriveRoot(*Hero);
		return;
	}
	const EInput Input = Steps[Phase].Input;
	if (IsGait(Input))
	{
		if (Rig->IsManny() && Input == EInput::Sneak && Frame == 0)
		{
			// 屈んでいる間は攻撃を始めず、屈みと納刀を保つ。
			Hero->OnAttackPressed.Broadcast();
			if (!Hero->bIsCrouched || Hero->IsCutting())
			{
				Finish(TEXT("標準の体で攻撃入力が屈みを解除しました"));
				return;
			}
		}
		Hero->MoveInDirection(FVector::ForwardVector, 1.f, Input == EInput::Run, false, Dt);
		return;
	}
	if (IsCut(Input))
	{
		if (Frame == 0) Hero->OnAttackPressed.Broadcast();
		if (Hero->CurrentCut() != (Input == EInput::CutA ? 0 : 1))
			Finish(TEXT("指定した斬りが始まらないか、途中で止まりました"));
		return;
	}
	if (!Hero->IsRolling()) Hero->StopInput(false);
	if (Frame != 0) return;
	if (Input == EInput::Lower) Hero->Crouch();
	if (Input == EInput::Rise) Hero->UnCrouch();
	if (Input == EInput::Roll)
	{
		Hero->OnRollPressed.Broadcast();
		if (!Hero->IsRolling()) Finish(TEXT("転がりを開始できません"));
	}
}

void AZankaMotionProbe::DriveRoot(AZankaCharacter& Hero)
{
	using namespace ZankaMotionTrial;
	if (RootFrame == 0 || RootFrame == HitTrial || RootFrame == RollTrial)
	{
		RootStart = Hero.GetActorLocation();
		if (!Hero.Combat->Attack(TEXT("Sword_Dash"), FVector::ForwardVector))
			Finish(TEXT("突きを開始できません"));
	}
	else if (RootFrame == HitTrial + Interrupt || RootFrame == RollTrial + Interrupt)
	{
		if (!Hero.Combat->Attacking() || Hero.GetActorLocation().X - RootStart.X < 1.)
		{
			Finish(TEXT("突きの前進中に打ち切れません"));
			return;
		}
		RootStart = Hero.GetActorLocation();
		if (RootFrame == HitTrial + Interrupt)
		{
			Hero.Combat->React(TEXT("Hit_Chest"), FVector::ForwardVector);
			if (Hero.Combat->Phase() != ZankaCombat::EState::Stagger) Finish(TEXT("のけぞりを開始できません"));
		}
		else
		{
			// 踏み込みと反対に転がり、前の突きが残った分を距離の不足として検出する。
			Hero.PrepareSwordInput(-FVector::ForwardVector, false, true, 1.f / Hz);
			Hero.OnRollPressed.Broadcast();
			if (!Hero.IsRolling() || Hero.IsCutting()) Finish(TEXT("突きから前転へ移れません"));
		}
	}
}

void AZankaMotionProbe::MeasureRoot(const AZankaCharacter& Hero)
{
	using namespace ZankaMotionTrial;
	const FVector Delta = Hero.GetActorLocation() - RootStart;
	if (RootFrame == HitTrial - 1)
	{
		DashCm = Delta.X;
		SideCm = FMath::Abs(Delta.Y);
	}
	if (RootFrame >= HitTrial + Interrupt && RootFrame < RollTrial)
		HitDriftCm = FMath::Max(HitDriftCm, Delta.Size2D());
	if (RootFrame++ != LastFrame) return;
	RollErrorCm = (Delta + FVector::ForwardVector * (RollCm * UZankaSettings::Get()->BodyScale)).Size2D();
	Finish();
}

void AZankaMotionProbe::Tick(float Dt)
{
	using namespace ZankaMotionTrial;
	Super::Tick(Dt);
	// SpawnActor が PrePhysics より後だったフレームは台本に含めない。
	if (!bInputSent && Samples.IsEmpty()) return;
	AZankaCharacter* Hero = Target.Get();
	if (!Hero || !bInputSent || !IsFixedStep(Dt))
	{
		Finish(TEXT("移動と足首の採取が同じコマになっていません"));
		return;
	}
	bInputSent = false;
	const USkeletalMeshComponent* Mesh = Hero->GetMesh();
	if (Rig != FZankaSkeleton::Find(Mesh))
	{
		Finish(TEXT("測定中に体が切り替わりました"));
		return;
	}
	if (Rig->IsManny())
	{
		const FVector Root = Mesh->GetBoneLocation(Rig->Root, EBoneSpaces::ComponentSpace);
		MaxRootOffsetCm = FMath::Max(MaxRootOffsetCm, Root.Size2D() * Mesh->GetRelativeScale3D().X);
		if (RootFrame != INDEX_NONE)
		{
			MeasureRoot(*Hero);
			return;
		}
		if (Steps[Phase].Input == EInput::Sneak && Frame == 0)
		{
			// 刀は抜かず、握った場合の位置を手の座標に戻して、縮尺の二重掛けを検出する。
			const auto& S = *UZankaSettings::Get();
			const FTransform Hand = Mesh->GetSocketTransform(Rig->Hands[1], RTS_World);
			FTransform Grip;
			bHandGrip = Hero->GetKatanaGrip(Grip) && Grip.GetScale3D().Equals(FVector::OneVector, .001)
				&& Hand.InverseTransformPosition(Grip.GetLocation()).Equals(S.KatanaHandOffsetCm, .01)
				&& (Hand.GetRotation().Inverse() * Grip.GetRotation()).Equals(S.KatanaHandRotation.Quaternion(), .001);
			const FTransform& Saya = Hero->Saya->GetComponentTransform();
			const FTransform& Sword = Hero->Katana->GetComponentTransform();
			bSheathed = Hero->Katana->GetStaticMesh() && Hero->Saya->GetStaticMesh()
				&& Hero->Katana->IsVisible() && Hero->Saya->IsVisible()
				&& Sword.GetScale3D().Equals(FVector::OneVector, .001) && Saya.GetScale3D().Equals(FVector::OneVector, .001)
				&& Saya.InverseTransformPosition(Sword.GetLocation()).Equals(FVector(0, S.KatanaInSayaCm, 0), .01)
				&& Sword.GetRotation().Equals(Saya.GetRotation(), .001);
		}
	}
	FZankaFootSample& Now = Samples.AddDefaulted_GetRef();
	Now.Center = Hero->GetActorLocation();
	Now.Feet[0] = Mesh->GetSocketTransform(Rig->Legs[0][2], RTS_World);
	Now.Feet[1] = Mesh->GetSocketTransform(Rig->Legs[1][2], RTS_World);
	Now.SpeedCmS = Hero->GetVelocity().Size2D();
	Now.CrouchRate = Hero->Locomotion->GetCrouchRate();
	Now.BodyOffsetCm = FMath::Abs(Mesh->GetComponentLocation().Z -
		(Hero->GetActorLocation().Z - Hero->GetCapsuleComponent()->GetScaledCapsuleHalfHeight()));
	if (Now.Feet[0].ContainsNaN() || Now.Feet[1].ContainsNaN() || !Hero->GetCharacterMovement()->IsMovingOnGround())
	{
		Finish(TEXT("足首の座標が不正か、主人公が足場を離れました"));
		return;
	}
	++Frame;
	const FStep& Step = Steps[Phase];
	if (Step.Input == EInput::Roll)
	{
		if (Frame >= 10 * Hz)
		{
			Finish(TEXT("転がりが終わりません"));
			return;
		}
		if (Hero->IsRolling() || ++RecoveryFrames < Hz / 4) return;
		RollFrames = Frame;
	}
	if (IsCut(Step.Input))
	{
		if (!Hero->Katana->GetStaticMesh() || !Hero->Katana->IsVisible())
		{
			Finish(TEXT("斬りと構えの間に刀がありません"));
			return;
		}
		// 評価直後の装着と、全更新後の手を照合する。1コマ遅れなら振りの速い区間で差が出る。
		const int32 Cut = Step.Input == EInput::CutA ? 0 : 1;
		const auto& S = *UZankaSettings::Get();
		const FVector Wrist = Mesh->GetSocketLocation(Rig->Hands[0]);
		const FVector Palm = Wrist + (Wrist - Mesh->GetSocketLocation(Rig->Forearms[0])).GetSafeNormal() * S.KatanaPalmForwardCm;
		const FVector Grip = Hero->Katana->GetComponentTransform().TransformPosition(FVector(0., -S.KatanaKashiraBackCm, 0.));
		MaxGripError[Cut] = FMath::Max(MaxGripError[Cut], FVector::Distance(Palm, Grip));
		if (bHavePreviousPalm) MaxGripToPrevious[Cut] = FMath::Max(MaxGripToPrevious[Cut], FVector::Distance(PreviousPalm, Grip));
		PreviousPalm = Palm;
		bHavePreviousPalm = true;
	}
	if (Frame < Step.Frames) return;
	if ((Step.Input == EInput::Lower && (!Hero->bIsCrouched || Hero->Locomotion->GetCrouchWeight() < .99f)) ||
		(Step.Input == EInput::Rise && (Hero->bIsCrouched || Hero->Locomotion->GetCrouchWeight() > .01f)))
	{
		Finish(TEXT("立ちと屈みの切り替えが完了しません"));
		return;
	}
	if (IsCut(Step.Input) && Hero->IsCutting())
	{
		Finish(TEXT("斬りが所定の秒数で終わりません"));
		return;
	}
	if (Rig->IsManny() && Step.Input == EInput::Roll)
	{
		RootFrame = 0;
		return;
	}
	if (Phase + 1 == int32(UE_ARRAY_COUNT(Steps)))
	{
		Finish();
		return;
	}
	Frame = 0;
	++Phase;
}

void AZankaMotionProbe::EndPlay(const EEndPlayReason::Type Reason)
{
	if (AZankaCharacter* Hero = Target.Get())
	{
		Hero->OnSwordContact.RemoveDynamic(this, &AZankaMotionProbe::RecordContact);
		Hero->CancelSword();
		Hero->GetCharacterMovement()->RemoveTickPrerequisiteComponent(Driver);
		Hero->StopInput(true);
		Hero->UnCrouch();
		Hero->SetActorTransform(OriginalTransform, false, nullptr, ETeleportType::TeleportPhysics);
		Hero->SafeReturn->SetComponentTickEnabled(bSafeReturnEnabled);
	}
	Super::EndPlay(Reason);
}

void AZankaMotionProbe::Finish(const FString& Error)
{
	using namespace ZankaMotionTrial;
	const TSharedRef<FJsonObject> Report = MakeShared<FJsonObject>();
	Report->SetStringField(TEXT("label"), Label);
	if (Rig) Report->SetStringField(TEXT("body"), Rig->IsManny() ? TEXT("manny") : TEXT("hero"));
	Report->SetNumberField(TEXT("hz"), Hz);
	Report->SetNumberField(TEXT("frames"), Samples.Num());
	Report->SetNumberField(TEXT("slide_limit_cm"), FZankaFootMetrics::SlideLimitCm);
	Report->SetNumberField(TEXT("transition_slide_limit_cm"), FZankaFootMetrics::TransitionSlideLimitCm);
	Report->SetNumberField(TEXT("angle_limit_deg"), FZankaFootMetrics::AngleLimitDeg);
	Report->SetNumberField(TEXT("drift_limit_cm"), FZankaFootMetrics::DriftLimitCm);
	Report->SetNumberField(TEXT("stop_frames"), FZankaFootMetrics::StopFrames);
	Report->SetNumberField(TEXT("contact_band_cm"), FZankaFootMetrics::ContactBandCm);
	bool bSlide = Error.IsEmpty();
	bool bAngles = Error.IsEmpty();
	bool bStop = Error.IsEmpty();
	bool bBody = Error.IsEmpty();
	bool bValid = Error.IsEmpty();
	if (!bValid)
	{
		Report->SetStringField(TEXT("error"), Error);
		UE_LOG(LogZanka, Warning, TEXT("ZANKA_MOTION_METRIC error %s"), *Error);
	}
	else
	{
		const TSharedRef<FJsonObject> Stages = MakeShared<FJsonObject>();
		const TConstArrayView<FZankaFootSample> All(Samples);
		// 屈みの開始でエンジンが体の高さを書き換え、足元が 90 cm 浮いたことがある。足元の高さが全コマで合っていること。
		double MaxBodyOffset = 0.;
		for (const FZankaFootSample& Sample : All) MaxBodyOffset = FMath::Max(MaxBodyOffset, Sample.BodyOffsetCm);
		bBody = MaxBodyOffset <= BodyOffsetLimitCm;
		if (Rig->IsManny())
		{
			const double Expected = DashTravelCm * UZankaSettings::Get()->BodyScale;
			const bool bRoot = FMath::Abs(DashCm - Expected) <= 3. && SideCm <= 1. && HitDriftCm <= 1. && RollErrorCm <= 3.;
			bBody = bBody && bRoot;
			Report->SetNumberField(TEXT("dash_cm"), DashCm);
			Report->SetNumberField(TEXT("dash_side_cm"), SideCm);
			Report->SetNumberField(TEXT("hit_drift_cm"), HitDriftCm);
			Report->SetNumberField(TEXT("cancel_roll_error_cm"), RollErrorCm);
			UE_LOG(LogZanka, Display, TEXT("ZANKA_MOTION_METRIC root pass=%d dash_cm=%.2f target_cm=%.2f side_cm=%.2f hit_drift_cm=%.2f cancel_roll_error_cm=%.2f"),
				int32(bRoot), DashCm, Expected, SideCm, HitDriftCm, RollErrorCm);
			Report->SetNumberField(TEXT("max_root_offset_cm"), MaxRootOffsetCm);
			Report->SetBoolField(TEXT("hand_grip_pass"), bHandGrip);
			Report->SetBoolField(TEXT("sheathed_pass"), bSheathed);
			bBody = bBody && MaxRootOffsetCm <= BodyOffsetLimitCm && bHandGrip && bSheathed;
			UE_LOG(LogZanka, Display, TEXT("ZANKA_MOTION_METRIC manny root_cm=%.3f grip=%d sheathed=%d"),
				MaxRootOffsetCm, int32(bHandGrip), int32(bSheathed));
		}
		Report->SetNumberField(TEXT("max_body_offset_cm"), MaxBodyOffset);
		Report->SetNumberField(TEXT("body_offset_limit_cm"), BodyOffsetLimitCm);
		int32 StartIndex = 0;
		for (int32 I = 0; I <= Phase; ++I)
		{
			const FStep& Step = Steps[I];
			const int32 Count = Step.Input == EInput::Roll ? RollFrames : Step.Frames;
			const auto Segment = All.Slice(StartIndex, Count);
			const auto* Previous = StartIndex > 0 ? &All[StartIndex - 1] : nullptr;
			const auto Angles = FZankaFootMetrics::Angles(Segment, Previous);
			bAngles = bAngles && Angles.Jumps == 0;
			const TSharedRef<FJsonObject> Row = MakeShared<FJsonObject>();
			const double Distance = FVector::Dist2D(Previous ? Previous->Center : Segment[0].Center, Segment.Last().Center);
			Row->SetNumberField(TEXT("frames"), Count);
			Row->SetNumberField(TEXT("distance_cm"), Distance);
			Row->SetNumberField(TEXT("max_angle_deg"), Angles.MaxDegrees);
			Row->SetNumberField(TEXT("jumps"), Angles.Jumps);
			FString Detail;
			if (IsGait(Step.Input))
			{
				// 入力を離した後も減速中は同じ歩み。角度の集計は各段階で重ねずに行う。
				const bool bSneak = Step.Input == EInput::Sneak;
				const UZankaSettings& Tuned = *UZankaSettings::Get();
				const double TargetSpeed = bSneak ? Tuned.CrouchSpeedCm : 0.;
				const double SteadySpeed = bSneak ? Tuned.CrouchSpeedCm : (Step.Input == EInput::Run ? Tuned.RunSpeedCm : Tuned.WalkSpeedCm);
				const auto Feet = FZankaFootMetrics::Contacts(All.Slice(StartIndex, Count + Steps[I + 1].Frames), TargetSpeed, SteadySpeed);
				bSlide = bSlide && Feet.GaitPassed();
				bValid = bValid && Feet.Count[0] > 0 && Feet.Count[1] > 0;
				Row->SetNumberField(TEXT("contacts_left"), Feet.Count[0]);
				Row->SetNumberField(TEXT("contacts_right"), Feet.Count[1]);
				// max_slide_cm は等速の接地だけ（上限 3cm）。歩き出し・止まりの途中は別の欄（上限 20cm）。
				Row->SetNumberField(TEXT("max_slide_cm"), Feet.MaxSteadySlideCm);
				Row->SetNumberField(TEXT("max_transition_slide_cm"), Feet.MaxTransitionSlideCm);
				Detail = FString::Printf(TEXT(" contacts_left=%d contacts_right=%d max_slide_cm=%.3f max_transition_slide_cm=%.3f"),
					Feet.Count[0], Feet.Count[1], Feet.MaxSteadySlideCm, Feet.MaxTransitionSlideCm);
				for (const auto& Interval : Feet.Intervals)
				{
					if (Interval.SlideCm <= FZankaFootMetrics::SlideLimitCm) continue;
					UE_LOG(LogZanka, Display, TEXT("ZANKA_MOTION_CONTACT %s kind=%s foot=%d start=%d frames=%d slide_cm=%.2f speed_at_start=%.1f speed_span=%.1f"),
						Step.Name, Interval.IsTransition() ? TEXT("transition") : TEXT("steady"), Interval.Foot, Interval.Start, Interval.Frames,
						Interval.SlideCm, Interval.StartSpeedCmS, Interval.MaxSpeedCmS - Interval.MinSpeedCmS);
				}
				if (!bSneak && Feet.RatioSamples > 0 && Feet.StanceRatio > .05)
				{
					const double Now = Step.Input == EInput::Run ? Tuned.RunStrideScale : Tuned.WalkStrideScale;
					Row->SetNumberField(TEXT("stance_ratio"), Feet.StanceRatio);
					Row->SetNumberField(TEXT("stride_scale"), Now);
					Row->SetNumberField(TEXT("recommended_stride_scale"), Now / Feet.StanceRatio);
					Detail += FString::Printf(TEXT(" stance_ratio=%.3f stride_scale=%.4f recommended_stride_scale=%.4f"),
						Feet.StanceRatio, Now, Now / Feet.StanceRatio);
				}
				if (bSneak)
				{
					bValid = bValid && Feet.RecommendedRate > 0.;
					Row->SetNumberField(TEXT("rate_samples"), Feet.RateSamples);
					Row->SetNumberField(TEXT("crouch_speed_cm_s"), TargetSpeed);
					Row->SetNumberField(TEXT("play_rate"), Segment.Last().CrouchRate);
					Row->SetNumberField(TEXT("natural_cm_s"), Feet.NaturalCmS);
					Row->SetNumberField(TEXT("recommended_play_rate"), Feet.RecommendedRate);
					Detail += FString::Printf(TEXT(" rate_samples=%d natural_cm_s=%.3f recommended_play_rate=%.6f"),
						Feet.RateSamples, Feet.NaturalCmS, Feet.RecommendedRate);
				}
			}
			else if (IsCut(Step.Input))
			{
				const int32 Cut = Step.Input == EInput::CutA ? 0 : 1;
				const auto Feet = FZankaFootMetrics::Contacts(Segment);
				const double Forward = Segment.Last().Center.X - Previous->Center.X;
				// report_sword.json の floor_test。足首と足裏の実測距離から平床での沈みを見積もる。
				constexpr double SoleToAnkle[] = {12.4510939382, 12.4073930056};
				double MinSole = TNumericLimits<double>::Max();
				double Offset = 0.;
				double MaxError = 0.;
				for (int32 J = 0; J < Count; ++J)
				{
					const auto& Sample = Segment[J];
					for (int32 Foot = 0; Foot < 2; ++Foot)
						MinSole = FMath::Min(MinSole, Sample.Feet[Foot].GetLocation().Z - FloorZ - SoleToAnkle[Foot]);
					Offset = FMath::Max(Offset, Sample.BodyOffsetCm);
					const double Expected = ZankaSword::Clip(Cut).DistanceCm(double(J + 1) / Hz);
					MaxError = FMath::Max(MaxError, FMath::Abs(Sample.Center.X - Previous->Center.X - Expected));
				}
				// 斬りの踏み込みでは片足が歩み出して接地区間を作らないことがある。支える足が1つ測れれば足りる。
				const bool bMeasured = Feet.Count[0] + Feet.Count[1] > 0 && Contacts[Cut] == 1;
				const bool bTravel = FMath::Abs(Forward - 29.93) <= 1.5;
				// 歩き・走りと同じ上限。斬りBの2.97cmは、歩み出した足が着く最初の5コマの落ち着きで、着いたあとは0cm（ZANKA_MOTION_CONTACT_TRACE）。
				const bool bSlideOk = Feet.MaxSlideCm <= FZankaFootMetrics::SlideLimitCm;
				// 足裏は足首の高さからの推定で、足が回ると数cmの誤差が出る。沈みの欠陥の目安は他の試験と同じ3cm。
				const bool bFloor = MinSole >= -3. && Offset <= BodyOffsetLimitCm;
				bValid = bValid && bMeasured && bTravel;
				bSlide = bSlide && bSlideOk;
				bBody = bBody && bFloor;
				Row->SetBoolField(TEXT("pass"), bMeasured && bTravel && bSlideOk && bFloor && !Angles.Jumps);
				Row->SetNumberField(TEXT("contacts_left"), Feet.Count[0]);
				Row->SetNumberField(TEXT("contacts_right"), Feet.Count[1]);
				Row->SetNumberField(TEXT("sword_contacts"), Contacts[Cut]);
				Row->SetNumberField(TEXT("forward_cm"), Forward);
				Row->SetNumberField(TEXT("max_curve_error_cm"), MaxError);
				Row->SetNumberField(TEXT("max_grip_error_cm"), MaxGripError[Cut]);
				Row->SetNumberField(TEXT("max_grip_to_previous_palm_cm"), MaxGripToPrevious[Cut]);
				Row->SetNumberField(TEXT("max_body_offset_cm"), Offset);
				Row->SetNumberField(TEXT("min_estimated_sole_cm"), MinSole);
				Row->SetNumberField(TEXT("max_slide_cm"), Feet.MaxSlideCm);
				Row->SetNumberField(TEXT("slide_limit_cm"), FZankaFootMetrics::SlideLimitCm);
				Detail = FString::Printf(TEXT(" slide_cm=%.3f forward_cm=%.3f body_cm=%.3f min_sole_cm=%.3f curve_error_cm=%.3f hits=%d"),
					Feet.MaxSlideCm, Forward, Offset, MinSole, MaxError, Contacts[Cut]);
				for (const auto& Interval : Feet.Intervals)
				{
					if (Interval.SlideCm <= FZankaFootMetrics::SlideLimitCm * .6) continue;
					UE_LOG(LogZanka, Display, TEXT("ZANKA_MOTION_CONTACT %s foot=%d start=%d frames=%d slide_cm=%.3f"),
						Step.Name, Interval.Foot, Interval.Start, Interval.Frames, Interval.SlideCm);
					// どの時刻で動くか。足の水平位置（接地の最初のコマから）と、同じ間のカプセルの進みを5コマおきに出す。
					const FVector Origin = Segment[Interval.Start].Feet[Interval.Foot].GetLocation();
					const double CenterOrigin = Segment[Interval.Start].Center.X;
					for (int32 K = 0; K < Interval.Frames; K += 5)
					{
						const FVector Now = Segment[Interval.Start + K].Feet[Interval.Foot].GetLocation();
						UE_LOG(LogZanka, Display, TEXT("ZANKA_MOTION_CONTACT_TRACE %s t=%.3f foot_dx=%.2f foot_dy=%.2f center_dx=%.2f"),
							Step.Name, double(Interval.Start + K) / Hz, Now.X - Origin.X, Now.Y - Origin.Y,
							Segment[Interval.Start + K].Center.X - CenterOrigin);
					}
				}
			}
			else if (Step.Input == EInput::Idle)
			{
				// 待機の動きそのものの足の動き（0.75 秒の窓での最大の移動）。止まった直後の移動の下限の目安。
				double Worst = 0.;
				int32 WorstAt = 0;
				for (int32 Begin = 0; Begin + FZankaFootMetrics::StopFrames < Segment.Num(); ++Begin)
					for (int32 Foot = 0; Foot < 2; ++Foot)
					{
						const double D = FVector::Distance(Segment[Begin].Feet[Foot].GetLocation(), Segment[Begin + FZankaFootMetrics::StopFrames].Feet[Foot].GetLocation());
						if (D > Worst) { Worst = D; WorstAt = Begin; }
					}
				Row->SetNumberField(TEXT("window_drift_cm"), Worst);
				Detail = FString::Printf(TEXT(" window_drift_cm=%.3f at_frame=%d"), Worst, WorstAt);
			}
			else if (Step.Input == EInput::Stop)
			{
				const auto Stopped = FZankaFootMetrics::Stop(Segment);
				// 止まった直後に足がどう動くか（ブレンドの残りか、待機の動きそのものか）を見分ける診断。
				int32 First = 0;
				while (First < Segment.Num() && Segment[First].SpeedCmS > FZankaFootMetrics::StoppedCmS) ++First;
				FString Trace;
				// 止まる前の 3 コマと後の 8 コマは 1 コマずつ、その先は 5 コマおき。「コマ:足の動き(cm)/体の速さ(cm/s)」。
				for (int32 Offset = -3; Offset <= 45 && First + Offset < Segment.Num(); Offset += (Offset < 8 ? 1 : 5))
				{
					if (First + Offset < 0) continue;
					double Drift = 0.;
					for (int32 Foot = 0; Foot < 2; ++Foot)
						Drift = FMath::Max(Drift, FVector::Distance(Segment[First].Feet[Foot].GetLocation(), Segment[First + Offset].Feet[Foot].GetLocation()));
					Trace += FString::Printf(TEXT(" %d:%.2f/%.1f"), Offset, Drift, Segment[First + Offset].SpeedCmS);
				}
				UE_LOG(LogZanka, Display, TEXT("ZANKA_MOTION_STOPTRACE %s first_stopped=%d drift_by_frame%s"), Step.Name, First, *Trace);
				bValid = bValid && Stopped.bComplete;
				bStop = bStop && Stopped.Passed();
				Row->SetBoolField(TEXT("complete"), Stopped.bComplete);
				Row->SetNumberField(TEXT("max_drift_cm"), Stopped.MaxDriftCm);
				Detail = FString::Printf(TEXT(" complete=%d max_drift_cm=%.3f"), int32(Stopped.bComplete), Stopped.MaxDriftCm);
			}
			else if (Step.Input == EInput::Roll)
			{
				bValid = bValid && Distance > 0.;
				const double TargetCm = Rig->IsManny() ? RollCm * UZankaSettings::Get()->BodyScale : UZankaSettings::Get()->RollDistanceCm;
				Row->SetNumberField(TEXT("target_cm"), TargetCm);
				if (Rig->IsManny()) bBody = bBody && FMath::Abs(Distance - TargetCm) <= 3.;
			}
			Stages->SetObjectField(Step.Name, Row);
			UE_LOG(LogZanka, Display, TEXT("ZANKA_MOTION_METRIC %s frames=%d distance_cm=%.2f max_angle_deg=%.3f jumps=%d%s"),
				Step.Name, Count, Distance, Angles.MaxDegrees, Angles.Jumps, *Detail);
			StartIndex += Count;
		}
		Report->SetObjectField(TEXT("stages"), Stages);
	}
	Report->SetBoolField(TEXT("valid"), bValid);
	Report->SetBoolField(TEXT("slide_pass"), bSlide);
	Report->SetBoolField(TEXT("angle_pass"), bAngles);
	Report->SetBoolField(TEXT("stop_pass"), bStop);
	Report->SetBoolField(TEXT("body_pass"), bBody);
	const bool bPassed = bValid && bSlide && bAngles && bStop && bBody;
	Report->SetBoolField(TEXT("pass"), bPassed);
	FString Json;
	const FString Directory = FPaths::Combine(FPaths::ProjectSavedDir(), TEXT("Evidence"));
	const FString File = FPaths::Combine(Directory, FString::Printf(TEXT("motion_%s.json"), *Label));
	auto Writer = TJsonWriterFactory<>::Create(&Json);
	const bool bSaved = FJsonSerializer::Serialize(Report, Writer) &&
		IFileManager::Get().MakeDirectory(*Directory, true) &&
		FFileHelper::SaveStringToFile(Json, *File, FFileHelper::EEncodingOptions::ForceUTF8WithoutBOM);
	if (!bSaved) UE_LOG(LogZanka, Error, TEXT("動きの測定結果を保存できません"));
	UE_LOG(LogZanka, Display, TEXT("ZANKA_MOTION_RESULT %s slide=%d angle=%d stop=%d body=%d valid=%d saved=%d"),
		bPassed && bSaved ? TEXT("pass") : TEXT("fail"), int32(bSlide), int32(bAngles), int32(bStop), int32(bBody), int32(bValid), int32(bSaved));
	Destroy();
}

#if !UE_BUILD_SHIPPING
static FAutoConsoleCommandWithWorldAndArgs ZankaMotionMeasure(TEXT("zanka.motion.measure"),
	TEXT("<ラベル> 固定 60 Hz で足の滑り、足首の角度、停止後の移動と屈み歩きの推奨倍率を測る"),
	FConsoleCommandWithWorldAndArgsDelegate::CreateStatic(&AZankaMotionProbe::Start));
#endif
