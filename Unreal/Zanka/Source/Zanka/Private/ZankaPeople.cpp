#include "ZankaPeople.h"

#include "Zanka.h"
#include "ZankaCharacter.h"
#include "ZankaCombatComponent.h"
#include "ZankaSquad.h"
#include "Animation/AnimSequence.h"
#include "Animation/AnimSequenceTransformProviderBuilder.h"
#include "Animation/Skeleton.h"
#include "Camera/PlayerCameraManager.h"
#include "CollisionShape.h"
#include "Components/CapsuleComponent.h"
#include "Components/InstancedSkinnedMeshComponent.h"
#include "Components/InstancedStaticMeshComponent.h"
#include "Engine/SkeletalMesh.h"
#include "Engine/StaticMesh.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "HAL/IConsoleManager.h"
#include "Kismet/GameplayStatics.h"
#include "Misc/PackageName.h"
#include "UObject/UnrealType.h"

namespace ZankaCrowd
{
using C = EZankaPersonClip;
using R = EZankaPersonRole;
constexpr int32 Samples = 12, FadeCm = 10000, CullCm = 11000;
constexpr double PatrolMatch = 10., Below = 20000.;
// 動かない兵の、突き出した手と武器まで届く太さと、その半分の高さ。
constexpr float ArmsCm = 60.f, ArmsHalf = 90.f;
static TAutoConsoleVariable<int32> Walk(TEXT("zanka.people.walk"), 1, TEXT("0 で町の人と兵を元の置き物に戻す。"));
static FAutoConsoleCommandWithWorld Report(TEXT("zanka.people.report"), TEXT("町の人と兵の歩き方を記録する。"),
	FConsoleCommandWithWorldDelegate::CreateLambda([](UWorld* World)
	{
		if (auto* People = UWorld::GetSubsystem<UZankaPeople>(World)) People->Report();
	}));

static FString Asset(const FString& Path)
{
	return Path.Contains(TEXT(".")) ? Path : Path + TEXT(".") + FPackageName::GetShortName(*Path);
}

static bool Offset(USkeletalMesh& Mesh, UAnimSequence& Anim, FVector& Out)
{
	if (!Anim.GetSkeleton()) return false;
	const int32 Hip = Anim.GetSkeleton()->GetReferenceSkeleton().FindBoneIndex(TEXT("Hips"));
	const auto& Bones = Mesh.GetRefSkeleton();
	const int32 Ref = Bones.FindBoneIndex(TEXT("Hips"));
	if (Hip == INDEX_NONE || Ref == INDEX_NONE) return false;
	for (int32 I = 0; I < Samples; ++I)
	{
		FTransform Pose;
		Anim.GetBoneTransform(Pose, FSkeletonPoseBoneIndex(Hip), FAnimExtractContext(Anim.GetPlayLength() * (double(I) / Samples)), false);
		Out += Pose.GetLocation();
	}
	Out = Out / double(Samples) - Bones.GetRefBonePose()[Ref].GetLocation();
	Out.Z = 0.;
	return !Out.ContainsNaN();
}

// 兵の当たりは体の太さだけなので、そばを通る主人公の体を、手と槍が通り抜ける。歩く人の当たりだけを止める筒を足す。
// 兵の当たりそのものを太くすると、後ろから付いて来るカメラも引っかかり、画が急に寄る。
static void KeepAway(AActor& Owner, const FVector& Feet)
{
	auto* Body = NewObject<UCapsuleComponent>(&Owner);
	Body->InitCapsuleSize(ArmsCm, ArmsHalf);
	Body->SetWorldLocation(Feet + FVector(0., 0., ArmsHalf));
	Body->SetCollisionEnabled(ECollisionEnabled::QueryAndPhysics);
	Body->SetCollisionObjectType(ECC_WorldDynamic);
	Body->SetCollisionResponseToAllChannels(ECR_Ignore);
	Body->SetCollisionResponseToChannel(ECC_Pawn, ECR_Block);
	Body->CanCharacterStepUpOn = ECB_No;
	Body->RegisterComponent();
}
}

bool UZankaPeople::FBundle::Build(UWorld& World, const FZankaPeopleBody& Body)
{
	using namespace ZankaCrowd;
	auto* Skin = LoadObject<USkeletalMesh>(nullptr, *Asset(Body.Mesh));
	if (!Skin) return false;
	AActor* Owner = World.SpawnActor<AActor>();
	if (!Owner) return false;
	auto* Comp = NewObject<UInstancedSkinnedMeshComponent>(Owner);
	Mesh = Comp;
	Owner->SetRootComponent(Comp);
	Comp->SetVisibility(false);
	Comp->SetSkinnedAssetAndUpdate(Skin);
	auto* GPU = FindFProperty<FBoolProperty>(Comp->GetClass(), TEXT("bUseGpuLodSelection"));
	if (!GPU) return false;
	GPU->SetPropertyValue_InContainer(Comp, true);
	Comp->SetAnimationMinScreenSize(-1.f);
	Comp->SetCastShadow(true);
	Comp->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	Comp->SetCullDistances(FadeCm, CullCm);
	Comp->SetHasPerInstancePrevTransforms(true);
	Comp->SetNumCustomDataFloats(FMath::Max(0, Body.DyeCount));
	auto* Builder = UAnimSequenceTransformProviderBuilder::MakeBuilder(Skin);
	if (!Builder) return false;
	for (const auto& Pair : Body.Clips)
	{
		auto* Anim = LoadObject<UAnimSequence>(nullptr, *Asset(Pair.Value.Anim));
		if (!Anim || Anim->GetPlayLength() <= 0.f) return false;
#if WITH_EDITOR
		// 圧縮が終わる前に渡すと、描画の側が代わりに初めの姿勢を覚え、そこを通るたびに一瞬だけ両腕を広げる。
		Anim->WaitOnExistingCompression();
#endif
		if (!Anim->IsCompressedDataValid()) return false;
		FAnimSequenceTransformProviderSequence Seq;
		Seq.Sequence = Anim;
		// 既定の姿勢を使うと座る人の腰が立った高さに残る。
		Seq.RootMotionMode = EAnimSequenceRootMotionMode::Animated;
		FMotion& M = Motions.Add(Pair.Key);
		M.Index = Builder->AddSequence(Seq);
		M.Speed = Pair.Value.Speed;
		if (M.Index == INDEX_NONE || (Pair.Key != C::Walk && Pair.Key != C::Run && !Offset(*Skin, *Anim, M.Hips))) return false;
	}
	TArray<FText> Errors;
	Tracks.Reset(Builder->Build(Comp, Errors));
	for (const FText& Error : Errors) UE_LOG(LogZanka, Warning, TEXT("ZANKA_PEOPLE %s"), *Error.ToString());
	if (!Tracks) return false;
	Comp->SetTransformProvider(Tracks.Get());
	return true;
}

bool UZankaPeople::FWalker::Draw(FBundle& Bundle, const FZankaResident& P, double Dt, bool bSnap)
{
	using namespace ZankaCrowd;
	auto* Comp = Bundle.Mesh.Get();
	if (!Comp) return false;
	C Shown = Gait.Clip;
	if (!Bundle.Motions.Contains(Shown)) Shown = Bundle.Motions.Contains(C::Look) ? C::Look : C::Walk;
	const FMotion& M = Bundle.Motions.FindChecked(Shown);
	const bool First = Motion == INDEX_NONE;
	const float NewRate = Shown == C::Walk && Gait.Clip != C::Walk ? 0.f :
		float(Gait.State.Rate(Gait.Velocity.Size(), M.Speed, P.Scale, Shown));
	if (Motion != M.Index)
	{
		FAnimSequenceTrackAutoPlayData Play;
		Play.SequenceIndex = M.Index;
		Play.Position = First ? float(P.Phase) : 0.f;
		Play.BlendTime = First ? 0.f : Blend;
		Play.PlayRate = NewRate;
		if (!Bundle.Tracks->SetAutoPlayData(Track, 0, Play)) return false;
		Motion = M.Index;
		Rate = NewRate;
		PreviousHips = Hips;
		Fade = First ? 1. : 0.;
	}
	else if (FMath::Abs(Rate - NewRate) > .001f)
	{
		if (!Bundle.Tracks->SetPlayRate(Track, 0, NewRate)) return false;
		Rate = NewRate;
	}
	Fade = FMath::Min(1., Fade + Dt / Blend);
	Hips = PreviousHips + (M.Hips - PreviousHips) * (Fade * Fade * (3. - 2. * Fade));
	const FRotator Face(0., Gait.Yaw, 0.);
	const FVector Foot(Gait.Position.X, Gait.Position.Y, Z);
	const FTransform To(Face, Foot - Face.RotateVector(Hips * P.Scale), FVector(P.Scale));
	if (First)
	{
		Id = Comp->AddInstance(To, Track, true);
		if (!Id.IsValid() || (!P.Dye.IsEmpty() && !Comp->SetCustomData(Id, P.Dye))) return false;
	}
	else
	{
		const bool Changed = !To.Equals(Last);
		// 止まった直後に一度だけ同じ姿勢を二つ送り、前の速度を消す。
		if (!Changed && !bMoving && !bSnap) return true;
		if (!Comp->SetInstanceTransforms(Id, To, bSnap ? To : Last, true)) return false;
		bMoving = Changed && !bSnap;
	}
	Last = To;
	return true;
}

bool UZankaPeople::Build(UWorld& World)
{
	for (const auto& Body : Data.Bodies)
		if (!Bundles.AddDefaulted_GetRef().Build(World, Body)) return false;
	for (const auto& P : Data.People)
	{
		FBundle& B = Bundles[P.Body];
		const int32 I = Walkers.Num();
		FWalker& W = Walkers.AddDefaulted_GetRef();
		W.Gait.Reset(P, Data.Path(P));
		W.Z = W.Gait.Position.Z;
		W.FloorTimer = FloorPeriod * (I % 30) / 30.;
		W.Track = B.Tracks->AllocateTrack();
		if (W.Track == INDEX_NONE || !W.Draw(B, P, 0., true)) return false;
	}
	// 子は同じコマの大人の遅れを使う。
	for (bool Child : {false, true})
		for (int32 I = 0; I < Walkers.Num(); ++I)
			if ((Data.People[I].Guardian != INDEX_NONE) == Child) Order.Add(I);
	for (FBundle& B : Bundles)
	{
		B.Mesh->RegisterComponent();
		if (!B.Mesh->IsRegistered()) return false;
	}
	Fence = World.SpawnActor<AActor>();
	if (!Fence.IsValid()) return false;
	Fence->SetActorEnableCollision(false);
	return true;
}

void UZankaPeople::Remember(UWorld& World)
{
	using namespace ZankaCrowd;
	const FName People(TEXT("Zanka:life_people")), Crowds(TEXT("Zanka:life_crowds")), Soldiers(TEXT("Zanka:troops_soldiers"));
	for (TActorIterator<AActor> It(&World); It; ++It)
	{
		const bool Town = It->ActorHasTag(People) || It->ActorHasTag(Crowds), Army = It->ActorHasTag(Soldiers);
		TInlineComponentArray<UStaticMeshComponent*> Parts;
		It->GetComponents(Parts);
		for (auto* Part : Parts)
		{
			const bool Soldier = (Army || Part->ComponentHasTag(Soldiers)) && Part->GetStaticMesh();
			const bool Stand = Soldier && Part->GetStaticMesh()->GetName().Contains(TEXT("_stand_"));
			if (Town || Stand || Part->ComponentHasTag(People) || Part->ComponentHasTag(Crowds))
				Placed.Add(FPlaced{Part, Part->GetVisibleFlag()});
			if (Stand) Query.AddIgnoredComponent(Part);
			auto* Group = Cast<UInstancedStaticMeshComponent>(Part);
			if (!Soldier || !Group) continue;
			for (int32 J = 0; J < Group->GetInstanceCount(); ++J)
			{
				FTransform Home;
				if (!Group->GetInstanceTransform(J, Home, true)) continue;
				if (Stand && Data.People.ContainsByPredicate([&](const FZankaResident& P)
				{
					return P.Role == R::Patrol && FVector::Dist2D(P.Position, Home.GetLocation()) <= PatrolMatch;
				})) Guards.Add(FGuard{Group, J, Home});
				// 遠景用の形には当たりが無い。近くの形だけを数えれば、一人に一つになる。
				else if (Group->IsCollisionEnabled()) KeepAway(*Fence, Home.GetLocation());
			}
		}
	}
}

void UZankaPeople::Enable(bool bOn)
{
	if (bWalking == bOn) return;
	bWalking = bOn;
	if (auto* Old = GetWorld()->GetSubsystem<UZankaMakeWay>(); bOn && Old) Old->Restore();
	for (const auto& Part : Placed)
		if (auto* Mesh = Part.Mesh.Get()) Mesh->SetVisibility(!bOn && Part.bVisible);
	for (const auto& Guard : Guards)
	{
		if (auto* Mesh = Guard.Mesh.Get())
		{
			FTransform To = Guard.Home;
			if (bOn) To.AddToTranslation(FVector(0., 0., -ZankaCrowd::Below));
			Mesh->UpdateInstanceTransform(Guard.Index, To, true, false, true);
		}
	}
	for (const FBundle& B : Bundles)
		if (auto* Mesh = B.Mesh.Get()) Mesh->SetVisibility(bOn);
	if (AActor* Owner = Fence.Get()) Owner->SetActorEnableCollision(bOn);
}

bool UZankaPeople::FindFloor(const FVector& V, double& Z, bool bRoom) const
{
	const FCollisionObjectQueryParams Static(ECC_WorldStatic);
	const FVector Up(0., 0., FloorReach);
	FHitResult Hit;
	// 足の幅で測る。細い線だと、橋の板のすき間から川底を拾う。
	if (!GetWorld()->SweepSingleByObjectType(Hit, V + Up, V - Up, FQuat::Identity, Static, FCollisionShape::MakeSphere(SoleCm), Query)
		|| Hit.bStartPenetrating) return false;
	Z = Hit.ImpactPoint.Z;
	return !bRoom || !GetWorld()->OverlapAnyTestByObjectType(Hit.ImpactPoint + FVector(0., 0., Chest), FQuat::Identity,
		Static, FCollisionShape::MakeCapsule(Radius, HalfHeight), Query);
}

EZankaTie UZankaPeople::Tie(int32 I, int32 J) const
{
	const auto& Me = Data.People[I];
	const auto& Other = Data.People[J];
	if (Other.Guardian == I) return EZankaTie::Child;
	if (Me.Guardian == J) return EZankaTie::Guardian;
	return Me.Route != INDEX_NONE && Me.Route == Other.Route
		&& Walkers[I].Gait.State.Direction == Walkers[J].Gait.State.Direction ? EZankaTie::SameWay : EZankaTie::None;
}

void UZankaPeople::Advance(int32 I, FZankaPersonInput In, const FVector& Feet, TFunctionRef<bool(const FVector&)> Visible)
{
	const FZankaResident& P = Data.People[I];
	const FZankaPersonRoute* Route = Data.Path(P);
	FWalker& W = Walkers[I];
	auto& G = W.Gait;
	auto& S = G.State;
	const bool Child = P.Guardian != INDEX_NONE;
	const double D2 = FVector::DistSquared2D(W.bNear ? G.Position : S.Position(), Feet);
	const bool Near = D2 <= NearCm * NearCm;
	if (!Near) W.RefreshHidden(Bundles[P.Body], Feet);
	W.Elapsed += In.Dt;
	if (!Near && (Frame + uint32(Child ? P.Guardian : I)) % FarPeriod != 0)
	{
		W.bNear = false;
		return;
	}
	if (P.Role == ZankaCrowd::R::Traveller)
	{
		// 端で消えるか引き返すかは、端に着く手前で大人が決め、子も従う。別々に決めると、その間に画が動いて離ればなれになる。
		const double Passed = S.Direction > 0. ? S.Travel : Route->Length() - S.Travel;
		if (Child) In.GuardianDelay = Walkers[P.Guardian].Gait.State.Delay;
		else if (Passed > EndBehind && Passed < Route->Length() - EndAhead)
			W.bEndsHidden = !Visible(Route->Points[0]) && !Visible(Route->Points.Last());
		In.bEndsHidden = Walkers[Child ? P.Guardian : I].bEndsHidden;
	}
	if (!Near)
	{
		W.bNear = false;
		In.Dt = W.Elapsed;
		W.Elapsed = 0.;
		const double Old = S.Travel;
		S.Step(P, Route, In, [](const FVector&) { return true; });
		Stats.Step(I, W, FMath::Abs(S.Travel - Old), In.Dt, nullptr, false, true);
		return;
	}
	const bool Snap = !W.bNear;
	const FZankaLane Space = Lane(P, S);
	if (Snap)
	{
		In.Dt = W.Elapsed;
		G.Rejoin(P, Route, Space);
	}
	W.bNear = true;
	W.Elapsed = 0.;
	const FVector Before = G.Position;
	Grid.Visit(I, Before, [&](int32 J, double Apart2)
	{
		if (I < J && Apart2 < OverlapCm * OverlapCm && D2 < WatchCm * WatchCm
			&& FVector::DistSquared2D(Walkers[J].Gait.Position, Feet) < WatchCm * WatchCm)
			Stats.Touch(FIntPoint(I, J), Before, Frame, In.Dt);
		return Tie(I, J);
	});
	const bool Close = D2 < HeroRange * HeroRange && FMath::Abs(Before.Z - Feet.Z) < 120. + .7 * FMath::Sqrt(D2);
	if (!Close && D2 < HeroRange * HeroRange) { In.Hero = FVector2D(1.e9); In.Go = FVector2D::ZeroVector; }
	// 道筋の高さは点のあいだをまっすぐ結んだ値で、坂では地面から 30cm ほど離れる。寄る先は、いま立っている地面と比べる。
	G.Advance(P, Route, In, Space, Grid.Neighbours, [&](const FVector& To)
	{
		return FZankaLane::Reaches(Before, To, [this](const FVector& V, double& Z) { return FindFloor(V, Z, true); });
	});
	Stats.Step(I, W, FVector::Dist(Before, G.Position), In.Dt, Close ? &In.Hero : nullptr, D2 < WatchCm * WatchCm, In.bHush);
	if (Close && P.Role == ZankaCrowd::R::Post) Stats.Guard.Least(G.Aside.Room, I, G.Position);
	Foot(I, W, In.Dt, Snap || S.bWrapped, D2 <= CheckFloorCm * CheckFloorCm);
	if (!W.Draw(Bundles[P.Body], P, In.Dt, Snap || S.bWrapped))
	{
		UE_LOG(LogZanka, Warning, TEXT("ZANKA_PEOPLE update failed index=%d"), I);
		Enable(false);
		Order.Reset();
	}
}

void UZankaPeople::Tick(float Dt)
{
	Super::Tick(Dt);
	if (Order.IsEmpty() || Dt <= 0.f) return;
	Dt = FMath::Min(Dt, float(FZankaPersonGait::MostSeconds));
	Enable(ZankaCrowd::Walk.GetValueOnGameThread() != 0);
	if (!bWalking) return;
	UWorld* World = GetWorld();
	const APawn* Hero = UGameplayStatics::GetPlayerPawn(World, 0);
	if (!Hero) return;
	const FVector Feet = Hero->GetActorLocation() - FVector(0., 0., Hero->GetSimpleCollisionHalfHeight());
	FZankaPersonInput In;
	In.Dt = Dt;
	Time += Dt;
	In.Time = Time;
	In.Hero = FVector2D(Feet);
	In.Go = FVector2D(Hero->GetVelocity());
	if (const auto* Player = Cast<AZankaCharacter>(Hero))
	{
		In.bDrawn = Player->Combat && Player->Combat->Drawn();
		In.bHush = Player->IsInputLocked() || In.bDrawn;
	}
	++Frame;
	// 始まりの 1 コマだけは全員の足場を測る。測る前の人は、壁のある側へも寄ってしまう。
	Budget = Frame == 1 ? MAX_int32 : ProbesPerTick;
	Grid.Reset();
	for (int32 I = 0; I < Walkers.Num(); ++I)
	{
		const FWalker& W = Walkers[I];
		FZankaNeighbour Person = W.Gait.Seen(EZankaTie::None, Data.People[I].Role);
		if (!W.bNear) Person.Position = W.Gait.State.Position();
		if (FVector::DistSquared2D(Person.Position, Feet) <= NearCm * NearCm) Grid.Add(I, Person);
	}
	for (TActorIterator<ACharacter> It(World); It; ++It)
	{
		if (*It == Hero) continue;
		const FVector Pos = It->GetActorLocation() - FVector(0., 0., It->GetSimpleCollisionHalfHeight());
		if (FVector::DistSquared2D(Pos, Feet) > NearCm * NearCm) continue;
		if (const auto* Foe = Cast<AZankaFoe>(*It)) In.bHush |= Foe->Combat && !Foe->Combat->Down();
		const FVector2D Going(It->GetVelocity());
		Grid.Add(INDEX_NONE, {Pos, Going, Going.GetSafeNormal(400.)});
	}
	const auto* Camera = UGameplayStatics::GetPlayerCameraManager(World, 0);
	const FVector Eye = Camera ? Camera->GetCameraLocation() : Feet;
	const FVector Forward = Camera ? Camera->GetCameraRotation().Vector() : FVector::ZeroVector;
	const double Edge = Camera ? FMath::Cos(FMath::DegreesToRadians(.5 * Camera->GetFOVAngle() + ViewDegrees)) : -1.;
	auto Visible = [&](const FVector& End)
	{
		const FVector V = End - Eye;
		return V.SizeSquared() <= NearCm * NearCm && (V | Forward) + ViewMargin >= V.Size() * Edge;
	};
	for (int32 J = 0; J < Order.Num(); ++J) Advance(Order[J], In, Feet, Visible);
}

void UZankaPeople::OnWorldBeginPlay(UWorld& World)
{
	Super::OnWorldBeginPlay(World);
	bool Missing = false;
	if (!FZankaPeopleData::Load(UGameplayStatics::GetCurrentLevelName(&World), Data, Missing))
	{
		if (Missing)
		{
			UE_LOG(LogZanka, Display, TEXT("ZANKA_PEOPLE none"));
		}
		else
		{
			UE_LOG(LogZanka, Warning, TEXT("ZANKA_PEOPLE invalid data"));
		}
		return;
	}
	if (!Build(World))
	{
		for (auto& B : Bundles)
			if (auto* Mesh = B.Mesh.Get()) Mesh->GetOwner()->Destroy();
		Bundles.Reset();
		Order.Reset();
		UE_LOG(LogZanka, Warning, TEXT("ZANKA_PEOPLE build failed"));
		return;
	}
	Remember(World);
	Enable(ZankaCrowd::Walk.GetValueOnGameThread() != 0);
	int32 Moving = 0;
	for (const auto& P : Data.People) Moving += P.Route != INDEX_NONE;
	UE_LOG(LogZanka, Display, TEXT("ZANKA_PEOPLE ready people=%d bodies=%d routes=%d moving=%d"),
		Walkers.Num(), Bundles.Num(), Data.Routes.Num(), Moving);
}

void UZankaPeople::Deinitialize()
{
	Bundles.Reset();
	Super::Deinitialize();
}

void UZankaPeople::Report() const
{
	UE_LOG(LogZanka, Display, TEXT("ZANKA_PEOPLE_DONE moved=%d greeted=%d turned=%d blocked=%d overlap=%d shaken=%d stalled=%d jump_cm=%.1f float_cm=%.1f closest_cm=%.0f bow_cm=%.0f guard_cm=%.0f"),
		Stats.Moved, Stats.Greeted, Stats.Turned, Stats.Blocked, Stats.Overlaps.Num(), Stats.Shaken.Num(), Stats.Stalled.Num(), Stats.Jump.Value, Stats.Float.Value, ClosestCm(), Stats.Bow.Or(-1.), Stats.Guard.Or(-1.));
	const TPair<const TCHAR*, const FMark*> Marks[] = {{TEXT("jump"), &Stats.Jump}, {TEXT("float"), &Stats.Float}, {TEXT("closest"), &Stats.Closest}, {TEXT("bow"), &Stats.Bow}, {TEXT("guard"), &Stats.Guard}};
	for (const auto& [Name, Mark] : Marks)
		if (Mark->Who != INDEX_NONE)
			UE_LOG(LogZanka, Display, TEXT("ZANKA_PEOPLE_MARK %s=%.1f who=%s at=(%.0f,%.0f,%.0f)"), Name, Mark->Value, *Data.People[Mark->Who].Id, Mark->At.X, Mark->At.Y, Mark->At.Z);
	for (const auto& [Who, At] : Stats.Shaken)
		UE_LOG(LogZanka, Display, TEXT("ZANKA_PEOPLE_MARK shaken who=%s at=(%.0f,%.0f,%.0f)"), *Data.People[Who].Id, At.X, At.Y, At.Z);
	for (const auto& [Who, At] : Stats.Stalled)
		UE_LOG(LogZanka, Display, TEXT("ZANKA_PEOPLE_MARK stalled who=%s at=(%.0f,%.0f,%.0f)"), *Data.People[Who].Id, At.X, At.Y, At.Z);
	for (const auto& [Pair, At] : Stats.Overlaps)
		UE_LOG(LogZanka, Display, TEXT("ZANKA_PEOPLE_MARK overlap who=%s,%s at=(%.0f,%.0f,%.0f)"), *Data.People[Pair.X].Id, *Data.People[Pair.Y].Id, At.X, At.Y, At.Z);
}
