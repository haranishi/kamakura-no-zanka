#include "ZankaMotionProbe.h"

#include "Zanka.h"
#include "ZankaAnimInstance.h"
#include "ZankaCharacter.h"
#include "ZankaLocomotionComponent.h"
#include "ZankaSafeReturnComponent.h"
#include "ZankaSettings.h"
#include "ZankaWalkBot.h"
#include "Components/BoxComponent.h"
#include "Components/CapsuleComponent.h"
#include "Components/SkeletalMeshComponent.h"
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
enum class EInput { Idle, Walk, Stop, Run, Lower, Sneak, Rise, Roll };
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
	{TEXT("run_stop"), EInput::Stop, 3 * Hz / 2},
	{TEXT("crouch"), EInput::Lower, Hz / 4},
	{TEXT("crouch_walk"), EInput::Sneak, 3 * Hz},
	{TEXT("crouch_stop"), EInput::Stop, Hz},
	{TEXT("stand"), EInput::Rise, Hz / 4},
	{TEXT("roll"), EInput::Roll, 0}
};
const FName LeftFoot(TEXT("LeftFoot"));
const FName RightFoot(TEXT("RightFoot"));
constexpr double FloorZ = 30000.;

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
	if (!Hero || !Hero->GetController() || Hero->IsInputLocked() || Hero->IsRolling() || Hero->bIsCrouched ||
		AZankaWalkBot::IsDriving(Hero))
	{
		Probe->Finish(TEXT("操作できる立ち姿の主人公が必要です"));
		return;
	}
	USkeletalMeshComponent* Mesh = Hero->GetMesh();
	if (!Cast<UZankaAnimInstance>(Mesh->GetAnimInstance()) || !Hero->Locomotion->HasCrouchWalk() ||
		Mesh->GetBoneIndex(LeftFoot) == INDEX_NONE || Mesh->GetBoneIndex(RightFoot) == INDEX_NONE)
	{
		Probe->Finish(TEXT("主人公の動きか足首の骨がありません"));
		return;
	}
	Probe->OriginalTransform = Hero->GetActorTransform();
	Probe->Target = Hero;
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
	const EInput Input = Steps[Phase].Input;
	if (IsGait(Input))
	{
		Hero->MoveInDirection(FVector::ForwardVector, 1.f, Input == EInput::Run, false, Dt);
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
	FZankaFootSample& Now = Samples.AddDefaulted_GetRef();
	Now.Center = Hero->GetActorLocation();
	Now.Feet[0] = Mesh->GetSocketTransform(LeftFoot, RTS_World);
	Now.Feet[1] = Mesh->GetSocketTransform(RightFoot, RTS_World);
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
		if (!Hero->IsRolling() && ++RecoveryFrames >= Hz / 4) Finish();
		else if (Frame >= 10 * Hz) Finish(TEXT("転がりが終わりません"));
		return;
	}
	if (Frame < Step.Frames) return;
	if ((Step.Input == EInput::Lower && (!Hero->bIsCrouched || Hero->Locomotion->GetCrouchWeight() < .99f)) ||
		(Step.Input == EInput::Rise && (Hero->bIsCrouched || Hero->Locomotion->GetCrouchWeight() > .01f)))
	{
		Finish(TEXT("立ちと屈みの切り替えが完了しません"));
		return;
	}
	Frame = 0;
	++Phase;
}

void AZankaMotionProbe::EndPlay(const EEndPlayReason::Type Reason)
{
	if (AZankaCharacter* Hero = Target.Get())
	{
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
	Report->SetNumberField(TEXT("hz"), Hz);
	Report->SetNumberField(TEXT("frames"), Samples.Num());
	Report->SetNumberField(TEXT("slide_limit_cm"), FZankaFootMetrics::SlideLimitCm);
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
		Report->SetNumberField(TEXT("max_body_offset_cm"), MaxBodyOffset);
		Report->SetNumberField(TEXT("body_offset_limit_cm"), BodyOffsetLimitCm);
		int32 StartIndex = 0;
		for (int32 I = 0; I < int32(UE_ARRAY_COUNT(Steps)); ++I)
		{
			const FStep& Step = Steps[I];
			const int32 Count = Step.Frames > 0 ? Step.Frames : All.Num() - StartIndex;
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
				bSlide = bSlide && Feet.Passed();
				bValid = bValid && Feet.Count[0] > 0 && Feet.Count[1] > 0;
				Row->SetNumberField(TEXT("contacts_left"), Feet.Count[0]);
				Row->SetNumberField(TEXT("contacts_right"), Feet.Count[1]);
				Row->SetNumberField(TEXT("max_slide_cm"), Feet.MaxSlideCm);
				Detail = FString::Printf(TEXT(" contacts_left=%d contacts_right=%d max_slide_cm=%.3f"),
					Feet.Count[0], Feet.Count[1], Feet.MaxSlideCm);
				for (const auto& Interval : Feet.Intervals)
				{
					if (Interval.SlideCm <= FZankaFootMetrics::SlideLimitCm) continue;
					UE_LOG(LogZanka, Display, TEXT("ZANKA_MOTION_CONTACT %s foot=%d start=%d frames=%d slide_cm=%.2f speed_at_start=%.1f"),
						Step.Name, Interval.Foot, Interval.Start, Interval.Frames, Interval.SlideCm, Interval.StartSpeedCmS);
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
				for (int32 Offset = 0; Offset <= 45 && First + Offset < Segment.Num(); Offset += 5)
				{
					double Drift = 0.;
					for (int32 Foot = 0; Foot < 2; ++Foot)
						Drift = FMath::Max(Drift, FVector::Distance(Segment[First].Feet[Foot].GetLocation(), Segment[First + Offset].Feet[Foot].GetLocation()));
					Trace += FString::Printf(TEXT(" %d:%.2f"), Offset, Drift);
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
				Row->SetNumberField(TEXT("target_cm"), UZankaSettings::Get()->RollDistanceCm);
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
