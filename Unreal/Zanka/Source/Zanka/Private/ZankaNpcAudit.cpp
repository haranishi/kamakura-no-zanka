#include "ZankaNpcAudit.h"

#include "Zanka.h"
#include "ZankaCharacter.h"
#include "ZankaNpc.h"
#include "ZankaSkeleton.h"
#include "CollisionQueryParams.h"
#include "CollisionShape.h"
#include "Components/CapsuleComponent.h"
#include "Components/SkeletalMeshComponent.h"
#include "Dom/JsonObject.h"
#include "Dom/JsonValue.h"
#include "Engine/HitResult.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "HAL/FileManager.h"
#include "HAL/IConsoleManager.h"
#include "Misc/CoreDelegates.h"
#include "Misc/FileHelper.h"
#include "Misc/Paths.h"
#include "Serialization/JsonSerializer.h"
#include "Serialization/JsonWriter.h"

namespace ZankaAudit
{
static bool FootHeight(const ACharacter& Person, FName Bone, double& HeightCm, FName& Ground, double& SlopeDeg)
{
	const FVector Ankle = Person.GetMesh()->GetSocketTransform(Bone, RTS_World).GetLocation();
	if (Ankle.ContainsNaN()) return false;

	// すれ違う人物のカプセルを床と誤認しない。
	FCollisionResponseParams Floors(Person.GetCapsuleComponent()->GetCollisionResponseToChannels());
	Floors.CollisionResponse.SetResponse(ECC_Pawn, ECR_Ignore);
	FCollisionQueryParams Query;
	Query.AddIgnoredActor(&Person);
	FHitResult Hit;
	// 歩ける傾きかどうかは問わない。足の真下の面が、ほぼ垂直な壁でなければ測る。
	constexpr double MinFloorNormalZ = .3;
	if (!Person.GetWorld()->LineTraceSingleByChannel(Hit, Ankle + FVector(0, 0, 60),
		Ankle - FVector(0, 0, 350), ECC_Pawn, Query, Floors)
		|| Hit.ImpactNormal.GetSafeNormal().Z < MinFloorNormalZ) return false;
	// 床の面に垂直な距離。斜面でも、足が面に沿っていれば平地と同じ値になる。
	HeightCm = FVector::DotProduct(Ankle - Hit.ImpactPoint, Hit.ImpactNormal.GetSafeNormal());
	SlopeDeg = FMath::RadiansToDegrees(FMath::Acos(FMath::Clamp(Hit.ImpactNormal.GetSafeNormal().Z, -1., 1.)));
	Ground = Hit.GetComponent() ? Hit.GetComponent()->GetFName() : NAME_None;
	return FMath::IsFinite(HeightCm);
}

static double WallDepth(const ACharacter& Person, const FZankaAuditCapsule& Body)
{
	FCollisionQueryParams Query;
	Query.AddIgnoredActor(&Person);
	Query.bFindInitialOverlaps = true;
	FCollisionResponseParams Walls;
	Walls.CollisionResponse.SetAllChannels(ECR_Ignore);
	Walls.CollisionResponse.SetResponse(ECC_WorldStatic, ECR_Block);
	const FCollisionShape Shape = FCollisionShape::MakeCapsule(float(Body.Radius), float(Body.HalfHeight));
	TArray<FHitResult> Hits;
	Person.GetWorld()->SweepMultiByChannel(Hits, Body.Center, Body.Center + FVector(0, 0, -1),
		Person.GetCapsuleComponent()->GetComponentQuat(), ECC_Pawn, Shape, Query, Walls);
	double Depth = 0.;
	for (const FHitResult& Hit : Hits)
	{
		if (!Hit.bBlockingHit || !Hit.bStartPenetrating) continue;
		// 初期貫入では IsWalkable が偽になるため、押し戻し方向で床を除く。
		if (Hit.Normal.Z >= Person.GetCharacterMovement()->GetWalkableFloorZ()) continue;
		// 貫入していて深さが得られない場合は、接触なしの 0 と分ける。
		if (!FMath::IsFinite(Hit.PenetrationDepth) || Hit.PenetrationDepth <= 0.f) return -1.;
		Depth = FMath::Max(Depth, double(Hit.PenetrationDepth));
	}
	return Depth;
}

static void Record(FZankaAuditTrack& Track, const ACharacter& Person, int32 FrameNumber)
{
	const UCapsuleComponent* Capsule = Person.GetCapsuleComponent();
	Track.Body = {Capsule->GetComponentLocation(), Capsule->GetScaledCapsuleRadius(), Capsule->GetScaledCapsuleHalfHeight()};
	FZankaAuditSample& Sample = Track.Samples.AddDefaulted_GetRef();
	Sample.Frame = FrameNumber;
	Sample.SpeedCmS = Person.GetVelocity().Size();
	const USkeletalMeshComponent* Mesh = Person.GetMesh();
	const FZankaSkeleton* Rig = FZankaSkeleton::Find(Mesh);
	const bool bBones = Rig && Mesh->GetBoneIndex(Rig->Legs[0][2]) != INDEX_NONE && Mesh->GetBoneIndex(Rig->Legs[1][2]) != INDEX_NONE;
	Sample.Where = Capsule->GetComponentLocation();
	double SlopeRight = 0.;
	Sample.bFeetMeasured = bBones && FootHeight(Person, Rig->Legs[0][2], Sample.LeftCm, Sample.GroundLeft, Sample.SlopeDeg)
		&& FootHeight(Person, Rig->Legs[1][2], Sample.RightCm, Sample.GroundRight, SlopeRight);
	Sample.SlopeDeg = FMath::Max(Sample.SlopeDeg, SlopeRight);
	if (!Sample.bFeetMeasured && !Track.bReportedFeet)
	{
		UE_LOG(LogZanka, Warning, TEXT("ZANKA_AUDIT_FEET %s frame=%d 足を測れません。%s"),
			*Track.Name, FrameNumber, bBones ? TEXT("足首から床までの距離が不明です") : TEXT("左右の足首の骨が揃っていません"));
		Track.bReportedFeet = true;
	}
	Sample.WallCm = WallDepth(Person, Track.Body);
	if (Sample.WallCm < 0. && !Track.bReportedWall)
	{
		UE_LOG(LogZanka, Warning, TEXT("ZANKA_AUDIT_WALL %s frame=%d 貫入の深さが不明です"), *Track.Name, FrameNumber);
		Track.bReportedWall = true;
	}
}

static void SetPeaks(FJsonObject& Row, const FZankaAuditMetrics& Peaks)
{
	Row.SetNumberField(TEXT("hover_cm"), Peaks.HoverCm);
	Row.SetNumberField(TEXT("sink_cm"), Peaks.SinkCm);
	Row.SetNumberField(TEXT("overlap_people_cm"), Peaks.PeopleCm);
	Row.SetNumberField(TEXT("overlap_wall_cm"), Peaks.WallCm);
	Row.SetBoolField(TEXT("valid"), Peaks.bValid);
	Row.SetBoolField(TEXT("pass"), Peaks.Passed());
}
}

AZankaNpcAudit::AZankaNpcAudit()
{
	PrimaryActorTick.bCanEverTick = true;
	PrimaryActorTick.TickGroup = TG_PostUpdateWork;
}

void AZankaNpcAudit::Start(const TArray<FString>& Args, UWorld* World)
{
	if (!World || !World->IsGameWorld() || Args.Num() != 1 || Args[0].IsEmpty() || Args[0].Len() > 64 ||
		Args[0] != FPaths::MakeValidFileName(Args[0], TEXT('_')) || TActorIterator<AZankaNpcAudit>(World))
	{
		UE_LOG(LogZanka, Warning, TEXT("ZANKA_AUDIT_START ラベルが不正か、すでに測定中です"));
		return;
	}
	AZankaNpcAudit* Audit = World->SpawnActor<AZankaNpcAudit>();
	if (!Audit)
	{
		UE_LOG(LogZanka, Error, TEXT("ZANKA_AUDIT_START 測定を開始できません"));
		return;
	}
	Audit->AuditLabel = Args[0];
	FCoreDelegates::OnPreExit.AddUObject(Audit, &AZankaNpcAudit::Finish);
}

void AZankaNpcAudit::Stop(UWorld* World)
{
	if (!World) return;
	for (TActorIterator<AZankaNpcAudit> It(World); It; ++It)
	{
		It->Finish();
		It->Destroy();
	}
}

void AZankaNpcAudit::Tick(float DeltaSeconds)
{
	Super::Tick(DeltaSeconds);
	if (bFinished) return;
	++AuditFrame;
	// 物語の進行で登場・退場する。退場後も集計用の記録を残す。
	for (TActorIterator<ACharacter> It(GetWorld()); It; ++It)
	{
		ACharacter* Person = *It;
		if (!Person->IsA<AZankaCharacter>() && !Person->IsA<AZankaNpc>()) continue;
		FZankaAuditTrack* Track = Tracks.FindByPredicate([Person](const FZankaAuditTrack& Entry)
		{
			return Entry.Person.Get() == Person;
		});
		if (!Track)
		{
			Track = &Tracks.AddDefaulted_GetRef();
			Track->Person = Person;
			Track->Name = Person->GetName();
			AddTickPrerequisiteComponent(Person->GetCharacterMovement());
			if (Person->GetMesh()) AddTickPrerequisiteComponent(Person->GetMesh());
		}
		ZankaAudit::Record(*Track, *Person, AuditFrame);
		for (FZankaAuditTrack& Other : Tracks)
		{
			if (&Other == Track || Other.Samples.Last().Frame != AuditFrame) continue;
			const double Depth = FZankaAuditMetrics::Overlap(Track->Body, Other.Body);
			for (FZankaAuditTrack* Member : {Track, &Other})
			{
				double& Peak = Member->Samples.Last().PeopleCm;
				if (Peak >= 0.) Peak = Depth < 0. ? Depth : FMath::Max(Peak, Depth);
			}
		}
	}
}

void AZankaNpcAudit::EndPlay(const EEndPlayReason::Type Reason)
{
	FCoreDelegates::OnPreExit.RemoveAll(this);
	Finish();
	Super::EndPlay(Reason);
}

void AZankaNpcAudit::Finish()
{
	if (bFinished || AuditLabel.IsEmpty()) return;
	bFinished = true;
	const TSharedRef<FJsonObject> Report = MakeShared<FJsonObject>();
	Report->SetStringField(TEXT("label"), AuditLabel);
	Report->SetNumberField(TEXT("frames"), AuditFrame);
	Report->SetNumberField(TEXT("hover_limit_cm"), FZankaAuditMetrics::HoverLimitCm);
	Report->SetNumberField(TEXT("sink_limit_cm"), FZankaAuditMetrics::SinkLimitCm);
	Report->SetNumberField(TEXT("people_limit_cm"), FZankaAuditMetrics::PeopleLimitCm);
	Report->SetNumberField(TEXT("wall_limit_cm"), FZankaAuditMetrics::WallLimitCm);
	TArray<TSharedPtr<FJsonValue>> Persons;
	FZankaAuditMetrics Overall;
	Overall.bValid = !Tracks.IsEmpty();
	for (const FZankaAuditTrack& Track : Tracks)
	{
		const FZankaAuditMetrics Stats = FZankaAuditMetrics::Measure(Track.Samples);
		Overall.bValid = Overall.bValid && Stats.bValid;
		Overall.HoverCm = FMath::Max(Overall.HoverCm, Stats.HoverCm);
		Overall.SinkCm = FMath::Max(Overall.SinkCm, Stats.SinkCm);
		Overall.PeopleCm = FMath::Max(Overall.PeopleCm, Stats.PeopleCm);
		Overall.WallCm = FMath::Max(Overall.WallCm, Stats.WallCm);
		const TSharedRef<FJsonObject> Row = MakeShared<FJsonObject>();
		Row->SetStringField(TEXT("name"), Track.Name);
		Row->SetNumberField(TEXT("frames"), Track.Samples.Num());
		Row->SetNumberField(TEXT("foot_frames"), Stats.FootFrames);
		Row->SetNumberField(TEXT("stopped_frames"), Stats.StoppedFrames);
		if (Stats.FootFrames) Row->SetNumberField(TEXT("baseline_cm"), Stats.BaselineCm);
		Row->SetNumberField(TEXT("worst_frame"), Stats.WorstFrame);
		Row->SetNumberField(TEXT("run_hover_cm"), Stats.RunHoverCm);
		Row->SetNumberField(TEXT("hover_over_frames"), Stats.HoverOver);
		Row->SetNumberField(TEXT("sink_over_frames"), Stats.SinkOver);
		ZankaAudit::SetPeaks(*Row, Stats);
		for (const auto& Kind : {TPair<const TCHAR*, int32>(TEXT("hover"), Stats.HoverFrame), TPair<const TCHAR*, int32>(TEXT("sink"), Stats.SinkFrame)})
		{
			const FZankaAuditSample* At = Track.Samples.FindByPredicate([&Kind](const FZankaAuditSample& S) { return S.Frame == Kind.Value; });
			if (!At) continue;
			const TSharedRef<FJsonObject> Worst = MakeShared<FJsonObject>();
			Worst->SetNumberField(TEXT("frame"), At->Frame);
			Worst->SetStringField(TEXT("where"), FString::Printf(TEXT("%.0f,%.0f,%.0f"), At->Where.X, At->Where.Y, At->Where.Z));
			Worst->SetNumberField(TEXT("speed_cm_s"), At->SpeedCmS);
			Worst->SetNumberField(TEXT("left_cm"), At->LeftCm);
			Worst->SetNumberField(TEXT("right_cm"), At->RightCm);
			Worst->SetNumberField(TEXT("slope_deg"), At->SlopeDeg);
			Worst->SetStringField(TEXT("ground_left"), At->GroundLeft.ToString());
			Worst->SetStringField(TEXT("ground_right"), At->GroundRight.ToString());
			Row->SetObjectField(FString::Printf(TEXT("worst_%s"), Kind.Key), Worst);
		}
		// 足が測れなかったコマ（床が見つからない・歩ける面でない）。どこで起きるかを診断に残す。
		int32 Missing = 0;
		const FZankaAuditSample* FirstMissing = nullptr;
		for (const FZankaAuditSample& S : Track.Samples)
		{
			if (S.bFeetMeasured) continue;
			++Missing;
			if (!FirstMissing) FirstMissing = &S;
		}
		Row->SetNumberField(TEXT("feet_missing_frames"), Missing);
		if (FirstMissing)
		{
			Row->SetStringField(TEXT("first_missing"), FString::Printf(TEXT("frame=%d where=%.0f,%.0f,%.0f speed=%.0f"),
				FirstMissing->Frame, FirstMissing->Where.X, FirstMissing->Where.Y, FirstMissing->Where.Z, FirstMissing->SpeedCmS));
		}
		Persons.Add(MakeShared<FJsonValueObject>(Row));
		UE_LOG(LogZanka, Display, TEXT("ZANKA_AUDIT_PERSON %s frames=%d hover_cm=%.3f sink_cm=%.3f overlap_people_cm=%.3f overlap_wall_cm=%.3f worst_frame=%d foot_frames=%d valid=%d"),
			*Track.Name, Track.Samples.Num(), Stats.HoverCm, Stats.SinkCm, Stats.PeopleCm, Stats.WallCm,
			Stats.WorstFrame, Stats.FootFrames, int32(Stats.bValid));
	}
	Report->SetArrayField(TEXT("persons"), Persons);
	ZankaAudit::SetPeaks(*Report, Overall);
	FString Json;
	const FString Directory = FPaths::Combine(FPaths::ProjectSavedDir(), TEXT("Evidence"));
	const FString File = FPaths::Combine(Directory, FString::Printf(TEXT("audit_%s.json"), *AuditLabel));
	auto Writer = TJsonWriterFactory<>::Create(&Json);
	const bool bSaved = FJsonSerializer::Serialize(Report, Writer) &&
		IFileManager::Get().MakeDirectory(*Directory, true) &&
		FFileHelper::SaveStringToFile(Json, *File, FFileHelper::EEncodingOptions::ForceUTF8WithoutBOM);
	if (!bSaved) UE_LOG(LogZanka, Error, TEXT("人物の測定結果を保存できません"));
	UE_LOG(LogZanka, Display, TEXT("ZANKA_AUDIT_RESULT %s hover=%.3f sink=%.3f people=%.3f wall=%.3f frames=%d saved=%d"),
		Overall.Passed() && bSaved ? TEXT("pass") : TEXT("fail"), Overall.HoverCm, Overall.SinkCm,
		Overall.PeopleCm, Overall.WallCm, AuditFrame, int32(bSaved));
}

#if !UE_BUILD_SHIPPING
static FAutoConsoleCommandWithWorldAndArgs ZankaAuditStart(TEXT("zanka.audit.start"),
	TEXT("<ラベル> 主人公と登場人物の足元とめり込みを測る"),
	FConsoleCommandWithWorldAndArgsDelegate::CreateStatic(&AZankaNpcAudit::Start));
static FAutoConsoleCommandWithWorld ZankaAuditStop(TEXT("zanka.audit.stop"),
	TEXT("人物の測定を終えて保存する"), FConsoleCommandWithWorldDelegate::CreateStatic(&AZankaNpcAudit::Stop));
#endif
