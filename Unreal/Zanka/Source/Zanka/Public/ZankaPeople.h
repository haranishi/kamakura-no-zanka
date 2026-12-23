#pragma once

#include "CoreMinimal.h"
#include "Animation/AnimSequenceTransformProviderData.h"
#include "CollisionQueryParams.h"
#include "Components/InstancedSkinnedMeshComponent.h"
#include "InstanceDataTypes.h"
#include "Subsystems/WorldSubsystem.h"
#include "UObject/StrongObjectPtr.h"
#include "ZankaPeopleData.h"
#include "ZankaPeople.generated.h"

class UInstancedStaticMeshComponent;
class UStaticMeshComponent;

UCLASS()
class ZANKA_API UZankaPeople : public UTickableWorldSubsystem
{
	GENERATED_BODY()

public:
	virtual void OnWorldBeginPlay(UWorld& World) override;
	virtual void Deinitialize() override;
	virtual void Tick(float Dt) override;
	virtual TStatId GetStatId() const override
	{
		RETURN_QUICK_DECLARE_CYCLE_STAT(UZankaPeople, STATGROUP_Tickables);
	}
	bool IsWalking() const { return bWalking; }
	double ClosestCm() const { return Stats.Closest.Or(-1.); }
	void Report() const;

protected:
	virtual bool DoesSupportWorldType(EWorldType::Type Type) const override
	{
		return Type == EWorldType::Game || Type == EWorldType::PIE;
	}

private:
	static constexpr double NearCm = 11500., GridCm = 500., OverlapCm = 40., WatchCm = 6000., CheckFloorCm = 3000.;
	static constexpr double FloorPeriod = .5, OverlapSeconds = .5, MovedCm = 200., FloorStep = 25., CloseStep = 8., StrideCm = 15.;
	static constexpr double LaneStep = 100., FloorReach = 80., HeroRange = 700.;
	static constexpr double StallSeconds = 10., EndAhead = 30., EndBehind = 150., NodCm = 20.;
	static constexpr double Chest = 95., FloorBlend = 16., HurryCm = 200., ViewMargin = 250., ViewDegrees = 12.;
	static constexpr float Radius = 22.f, HalfHeight = 60.f, SoleCm = 6.f;
	static_assert(Radius > FZankaLane::Sweep, "垣根に触れて立つ人が、向こう側へ抜ける");
	static constexpr int32 ProbesPerTick = 3, FarPeriod = 4;
	static constexpr float Blend = FZankaPersonGait::BlendSeconds;

	struct FMotion
	{
		int32 Index = INDEX_NONE;
		FVector Hips = FVector::ZeroVector;
		double Speed = 0.;
	};
	struct FBundle
	{
		TWeakObjectPtr<UInstancedSkinnedMeshComponent> Mesh;
		TStrongObjectPtr<UAnimSequenceTransformProviderDataInstance> Tracks;
		TMap<EZankaPersonClip, FMotion> Motions;

		bool Build(UWorld& World, const FZankaPeopleBody& Body);
	};
	struct FWalker
	{
		FZankaPersonGait Gait;
		FPrimitiveInstanceId Id;
		int32 Track = INDEX_NONE, Motion = INDEX_NONE;
		float Rate = 0.f;
		FVector Hips = FVector::ZeroVector, PreviousHips = FVector::ZeroVector;
		FTransform Last;
		FVector FloorAt = FVector::ZeroVector;
		double Fade = 0., Z = 0., Floor = 0., FloorTimer = 0., Elapsed = 0., Distance = 0., Still = 0.;
		FZankaShake Shake;
		bool bNear = false, bMoving = false;
		// 道の両端が画に入っていない。入っていなければ、端で消えて反対の端から出る。
		bool bEndsHidden = true;

		bool Draw(FBundle& Bundle, const FZankaResident& P, double Dt, bool bSnap);
		// 休ませていた表示位置だけが先に視界へ戻ると、すでに立ち去った人が残って見える。
		void RefreshHidden(FBundle& Bundle, const FVector& Feet)
		{
			if (FVector::DistSquared2D(Last.GetLocation(), Feet) > NearCm * NearCm) return;
			if (auto* Comp = Bundle.Mesh.Get())
			{
				Last.SetLocation(Gait.State.Position());
				Comp->SetInstanceTransforms(Id, Last, Last, true);
				bMoving = false;
			}
		}
	};

	struct FPlaced
	{
		TWeakObjectPtr<UStaticMeshComponent> Mesh;
		bool bVisible;
	};
	struct FGuard
	{
		TWeakObjectPtr<UInstancedStaticMeshComponent> Mesh;
		int32 Index;
		FTransform Home;
	};

	// 全員が同じコマの位置を見る。格子の中は配列の添字でつなぎ、毎コマの確保を避ける。
	struct FGrid
	{
		struct FEntry
		{
			FZankaNeighbour Person;
			int32 Index, Next;
		};
		TMap<FIntPoint, int32> Heads;
		TArray<FEntry> Entries;
		TArray<FZankaNeighbour> Neighbours;

		static FIntPoint Cell(const FVector& V)
		{
			return FIntPoint(FMath::FloorToInt32(V.X / GridCm), FMath::FloorToInt32(V.Y / GridCm));
		}

		void Reset()
		{
			Heads.Reset();
			Entries.Reset();
		}

		void Add(int32 Index, const FZankaNeighbour& Person)
		{
			int32& Head = Heads.FindOrAdd(Cell(Person.Position), INDEX_NONE);
			Head = Entries.Add(FEntry{Person, Index, Head});
		}

		template <typename F>
		void Visit(int32 Index, const FVector& Here, F Meet)
		{
			Neighbours.Reset();
			const FIntPoint Center = Cell(Here);
			for (int32 X = Center.X - 1; X <= Center.X + 1; ++X)
			for (int32 Y = Center.Y - 1; Y <= Center.Y + 1; ++Y)
			{
				const int32* Head = Heads.Find(FIntPoint(X, Y));
				if (!Head) continue;
				for (int32 J = *Head; J != INDEX_NONE; J = Entries[J].Next)
				{
					const FEntry& Other = Entries[J];
					if (Other.Index == Index || FMath::Abs(Other.Person.Position.Z - Here.Z) > 120.) continue;
					const double D2 = FVector::DistSquared2D(Here, Other.Person.Position);
					if (D2 > GridCm * GridCm) continue;
					FZankaNeighbour& Near = Neighbours.Add_GetRef(Other.Person);
					Near.bFirst = Other.Index < Index;
					if (Other.Index != INDEX_NONE) Near.Tie = Meet(Other.Index, D2);
				}
			}
		}
	};

	// 試験で悪い値が出たときに、だれが・どこでかを追えるようにする。Who は一覧の番号。
	struct FMark
	{
		double Value = 0.;
		int32 Who = INDEX_NONE;
		FVector At = FVector::ZeroVector;
		void Take(double V, int32 I, const FVector& Where) { Value = V; Who = I; At = Where; }
		void Most(double V, int32 I, const FVector& Where) { if (V > Value) Take(V, I, Where); }
		void Least(double V, int32 I, const FVector& Where) { if (Who == INDEX_NONE || V < Value) Take(V, I, Where); }
		double Or(double None) const { return Who == INDEX_NONE ? None : Value; }
	};

	struct FStats
	{
		struct FTouch { uint32 At = 0; double Seconds = 0.; };
		TMap<FIntPoint, FTouch> Touches;
		TMap<FIntPoint, FVector> Overlaps;
		TMap<int32, FVector> Shaken, Stalled;
		// Closest は人の足元、Bow は会釈で下げた頭、Guard は立つ兵の足元と、主人公との一番近い隔たり。
		FMark Jump, Float, Closest, Bow, Guard;
		int32 Moved = 0, Greeted = 0, Turned = 0, Blocked = 0;

		void Touch(FIntPoint Pair, const FVector& Where, uint32 At, double Dt)
		{
			FTouch& T = Touches.FindOrAdd(Pair);
			T.Seconds = (T.At + 1 == At ? T.Seconds : 0.) + Dt;
			T.At = At;
			if (T.Seconds >= OverlapSeconds) Overlaps.FindOrAdd(Pair, Where);
		}

		// Hero は、近くにいる主人公。
		void Step(int32 I, FWalker& W, double Distance, double Dt, const FVector2D* Hero, bool bSeen, bool bMayStop)
		{
			const auto& S = W.Gait.State;
			const FVector& Here = W.Gait.Position;
			Greeted += S.bGreeted;
			Turned += S.bTurned;
			Blocked += W.bNear && W.Gait.bBlocked;
			if (Hero) Closest.Least(W.Gait.Aside.Room, I, Here);
			if (Hero && W.Gait.Nod > NodCm) Bow.Least(W.Gait.NodRoom(*Hero), I, Here);
			if (S.bWrapped) return;
			if (W.bNear) Jump.Most(Distance / (60. * Dt), I, Here);
			W.Shake.Add(W.Gait.Velocity);
			if (bSeen && W.Shake.Value > FZankaShake::Limit) Shaken.FindOrAdd(I, Here);
			// 礼も待ち合わせもしていないのに、長く立ち止まったまま。
			const bool bGoing = S.Clip == EZankaPersonClip::Walk || S.Clip == EZankaPersonClip::Run;
			W.Still = bMayStop || !bGoing || S.bScared || Distance > 5. * Dt ? 0. : W.Still + Dt;
			if (W.bNear && W.Still > StallSeconds) Stalled.FindOrAdd(I, Here);
			if (W.Distance < MovedCm && (W.Distance += Distance) >= MovedCm) ++Moved;
		}
	};

	FZankaPeopleData Data;
	TArray<FBundle> Bundles;
	TArray<FWalker> Walkers;
	TArray<int32> Order;
	TArray<FPlaced> Placed;
	TArray<FGuard> Guards;
	// 動かない兵のまわりの筒の持ち主。
	TWeakObjectPtr<AActor> Fence;
	// 立つ兵の当たりは主人公のために残してある。歩く人は兵を人としてよけるので、壁と数えない。
	FCollisionQueryParams Query;
	TMap<FIntPoint, FZankaLane> Lanes;
	FStats Stats;
	FGrid Grid;
	uint32 Frame = 0;
	int32 Budget = 0;
	double Time = 0.;
	bool bWalking = false;
	bool Build(UWorld& World);
	void Remember(UWorld& World);
	void Enable(bool bOn);
	bool FindFloor(const FVector& V, double& Z, bool bRoom) const;
	EZankaTie Tie(int32 I, int32 J) const;
	void Advance(int32 I, FZankaPersonInput In, const FVector& Feet, TFunctionRef<bool(const FVector&)> Visible);

	FZankaLane Lane(const FZankaResident& P, const FZankaPersonState& S)
	{
		const auto* Route = Data.Path(P);
		if (!Route) return {};
		auto Sample = [&](double Distance) -> FZankaLane
		{
			const int32 N = FMath::Clamp(FMath::RoundToInt32(Distance / LaneStep), 0, FMath::CeilToInt32(Route->Length() / LaneStep));
			const FIntPoint Key(P.Route, N);
			if (const auto* Saved = Lanes.Find(Key)) return *Saved;
			if (Budget <= 0) return {};
			--Budget;
			const FZankaRoutePoint At = Route->At(FMath::Min(N * LaneStep, Route->Length()));
			return Lanes.Add(Key, FZankaLane::Measure([&](double Side, double& Z)
			{
				return FindFloor(At.Position + FVector(At.Right() * Side, 0.), Z, true);
			}));
		};
		const FZankaLane Now = Sample(S.Travel);
		// 遠くにいる間は幅を調べずに歩く。物でふさがれた所に入り込んでいたら、道筋の真ん中を歩いて出る。
		return Now.Open() ? Now.Common(Sample(S.Travel + S.Direction * LaneStep)) : FZankaLane{0., 0.};
	}

	void Foot(int32 I, FWalker& W, double Dt, bool bSnap, bool bCheck)
	{
		const FVector& Here = W.Gait.Position;
		const bool Probe = bCheck && (W.FloorTimer -= Dt) <= 0.;
		if (Probe) W.FloorTimer += FloorPeriod;
		const double D2 = FVector::DistSquared2D(W.FloorAt, Here), Speed = W.Gait.Velocity.Size();
		// 急いでよける間は毎コマ測る。土手では、測る合間に足が地面から離れる。
		if (bSnap || D2 >= FMath::Square(bCheck ? CloseStep : FloorStep) || (D2 > .01 && (Speed < 1. || Speed > HurryCm)))
		{
			W.FloorAt = Here;
			if (!FindFloor(Here, W.Floor, false)) W.Floor = Here.Z;
		}
		// 測る合間は、道筋の傾きで補う。
		const double Now = W.Floor + Here.Z - W.FloorAt.Z;
		W.Z = bSnap ? Now : W.Z + (Now - W.Z) * FMath::Min(1., Dt * FMath::Max(FloorBlend, Speed / 10.));
		if (!Probe) return;
		// 段をまたぐ間は、前後の足が着く高さのあいだにあればよい。
		double Low = MAX_dbl, High = -MAX_dbl, Actual;
		const FVector Ahead = FRotator(0., W.Gait.Yaw, 0.).Vector() * StrideCm;
		for (double Side : {-1., 0., 1.})
			if (FindFloor(Here + Ahead * Side, Actual, false))
			{
				Low = FMath::Min(Low, Actual);
				High = FMath::Max(High, Actual);
			}
		if (Low <= High) Stats.Float.Most(FMath::Max(Low - W.Z, W.Z - High), I, FVector(Here.X, Here.Y, W.Z));
	}
};
