#pragma once

#include "CoreMinimal.h"
#include "ZankaMakeWay.h"

enum class EZankaPersonRole : uint8
{
	Walker, Chat, Sitter, Farmer, Worshipper, Child, Shore, Traveller, Idle, Post, Patrol
};

enum class EZankaPersonClip : uint8
{
	Walk, Run, Look, Stand, Chat, Talk, Bow, Wave, Pull, Bend, Sit, SitL2, SitL1, SitR1, SitR2
};

struct FZankaRoutePoint
{
	FVector Position;
	FVector2D Forward;
	FVector2D Segment;
	FVector2D Right() const { return FVector2D(-Forward.Y, Forward.X); }
};

struct ZANKA_API FZankaPersonRoute
{
	TArray<FVector> Points;
	TArray<double> Distances;
	bool Build(const TArray<FVector>& Path);
	double Length() const { return Distances.Last(); }
	FZankaRoutePoint At(double S) const;
};

struct ZANKA_API FZankaPerson
{
	EZankaPersonRole Role = EZankaPersonRole::Walker;
	FVector Position = FVector::ZeroVector;
	double Yaw = 0., Scale = 1., Phase = 0.;
	int32 Variant = 0;
	bool bHarbor = false;
	double Speed = 0., Start = 0., Side = 0.;
	double WalkSpeed() const;
};

struct FZankaPersonInput
{
	FVector2D Hero = FVector2D(1.e9), Go = FVector2D::ZeroVector;
	double Time = 0., Dt = 0., Pace = 1., GuardianDelay = -1.;
	bool bDrawn = false, bGreet = true, bEndsHidden = true, bHush = false;
};

struct ZANKA_API FZankaPersonState
{
	FVector Anchor = FVector::ZeroVector;
	FVector2D Retreat = FVector2D::ZeroVector, Goal = FVector2D::ZeroVector;
	double Travel = 0., Direction = 1., Wait = 0., Delay = 0.;
	double Yaw = 0., Head = 0., LastBow = -1.e9, Reacting = 0.;
	EZankaPersonClip Clip = EZankaPersonClip::Look;
	bool bScared = false, bGreeted = false, bTurned = false, bWrapped = false;

	void Reset(const FZankaPerson& P, const FZankaPersonRoute* Route);
	void Step(const FZankaPerson& P, const FZankaPersonRoute* Route, const FZankaPersonInput& In,
		TFunctionRef<bool(const FVector&)> Ground);
	FVector Position() const { return Anchor + FVector(Retreat, 0.); }
	double Rate(double ActualSpeed, double NaturalSpeed, double Scale, EZankaPersonClip Shown) const
	{
		using C = EZankaPersonClip;
		if (Shown == C::Bow) return 3.;
		if (Shown == C::Wave) return 1.5;
		if (Shown != C::Walk && Shown != C::Run) return 1.;
		if (NaturalSpeed <= 0.) return 0.;
		return FMath::Clamp(ActualSpeed / (NaturalSpeed * Scale), .35, 3.) * (bScared ? -1. : 1.);
	}
};

struct FZankaLane
{
	// Gap は、体どうしが当たらない左右の隔たり。SpearGap は、立つ兵の槍の先まで見込んだ隔たり。
	static constexpr double Width = 160., MaxRise = 25., Gap = 65., SpearGap = 90., Sweep = 20.;
	double Left = -Width, Right = Width;
	bool Open() const { return Left <= Right; }
	// 二人が並んで歩けない幅。
	bool Narrow() const { return Right - Left < Gap; }
	double Fit(double Target) const { return Open() ? FMath::Clamp(Target, Left, Right) : 0.; }
	FZankaLane Common(const FZankaLane& Other) const
	{
		return {FMath::Max(Left, Other.Left), FMath::Min(Right, Other.Right)};
	}

	static FZankaLane Measure(TFunctionRef<bool(double, double&)> Probe)
	{
		double Floor = 0., Center = 0.;
		bool Found = false;
		for (double D = 0.; D <= Width && !Found; D += Sweep)
		{
			for (double Side : {-D, D})
			{
				Center = Side;
				Found = Probe(Side, Floor);
				if (Found || D == 0.) break;
			}
		}
		if (!Found) return {1., -1.};
		auto Edge = [&](double Step)
		{
			double Prev = Floor, Next = Floor, Side = Center;
			while (FMath::Abs(Side + Step) <= Width && Probe(Side + Step, Next)
				&& FMath::Abs(Next - Prev) <= MaxRise)
			{
				Side += Step;
				Prev = Next;
			}
			return Side;
		};
		return {Edge(-Sweep), Edge(Sweep)};
	}

	// From に立つ人が、段や壁に当たらずに To まで動けるか。Probe は床の高さを入れ、体が壁に触れない所だけ true を返す。床が無ければ値を変えない。
	static bool Reaches(const FVector& From, const FVector& To, TFunctionRef<bool(const FVector&, double&)> Probe)
	{
		double Floor = MAX_dbl;
		// はじめから壁に触れて立つ人は、1 コマの一歩では壁から離れきれない。Sweep だけ先で離れるなら動ける。
		// 体の半径のほうが Sweep より大きいので、垣根の向こう側へは抜けられない。
		const double Length = FVector::Dist2D(From, To);
		const bool bTouches = !Probe(From, Floor);
		const FVector End = bTouches && Length > 0. && Length < Sweep ? From + (To - From) * (Sweep / Length) : To;
		const int32 Steps = FMath::Max(1, FMath::CeilToInt32(Length / Sweep));
		for (int32 I = 1; I <= Steps; ++I)
		{
			double Next = MAX_dbl;
			if (!Probe(FMath::Lerp(From, End, double(I) / Steps), Next) || FMath::Abs(Next - Floor) > MaxRise) return false;
			Floor = Next;
		}
		return true;
	}
};

/** 震えの目安。速さの増減が 1 コマごとに入れ替わり続けると、前後でも左右でも、震えて見える。 */
struct FZankaShake
{
	// これを超えたら震えとみなす。一度押されて戻るだけなら 2〜3 で止まる。
	static constexpr double Limit = 6.;
	double Value = 0.;

	void Add(const FVector2D& Now)
	{
		const FVector2D Change = Now - Velocity;
		const bool bBack = (Change | Last) < 0. && FMath::Min(Change.Size(), Last.Size()) > 30.;
		Value = bBack ? Value + 1. : FMath::Max(0., Value - .2);
		Velocity = Now;
		Last = Change;
	}

private:
	FVector2D Velocity = FVector2D::ZeroVector, Last = FVector2D::ZeroVector;
};

// 近くの人との間柄。None の人とは、道筋の上で左右に分かれる。
enum class EZankaTie : uint8
{
	None,
	// 親子は、いま居る左右を保って道幅を分け合い、狭い所では子が後ろに付く。
	// 待つのは子だけにする。親も待つと、二人とも相手を待って動けなくなる。
	Child,
	Guardian,
	// 同じ道を同じ向きに歩く人。止まっていても追い越さず、後ろに並ぶ。
	SameWay
};

struct FZankaNeighbour
{
	FVector Position;
	FVector2D Velocity;
	// 進もうとしている向き。道をゆずって足を止めている間も変わらない。立っている人は 0。
	FVector2D Heading = FVector2D::ZeroVector;
	EZankaTie Tie = EZankaTie::None;
	// わきを通るときにあける、左右の隔たり。
	double Berth = FZankaLane::Gap;
	// まったく同じ所に重なったときは、相手が先に行く。
	bool bFirst = false;
	// これより近いと、体に入っている。
	double Body() const { return Berth - 10.; }
};

/** おじぎで前へ出る頭。長さと時刻は、礼の速さで流した動きを測った値。 */
struct ZANKA_API FZankaBow
{
	// 足元の中心から頭の先までの、いちばん長いとき（体の縮尺 1）。
	static constexpr double ReachCm = 60.;
	// 頭が前へ出始める秒数と、体が起き終わる秒数。Cycle 秒を過ぎると、動きは始めへ戻る。
	static constexpr double Starts = .35, Ends = 1.65, Cycle = 2.56;
	// 礼を始めて T 秒たったときの、頭の先までの長さ。
	static double Out(double T);
	// 足元の中心から Yaw の向きへ Length だけ伸びた体と、To にいる主人公との隔たり。
	static double Apart(const FVector2D& To, double Yaw, double Length);
	// 礼を始めて T 秒たった人の体と、Go で進む主人公との、この先 Seconds 秒で一番近い隔たり。
	static double Room(const FVector2D& Here, double Yaw, double Scale, double T, double Seconds, const FVector2D& Hero, const FVector2D& Go);
};

struct ZANKA_API FZankaPersonGait
{
	// 1 度に進める秒数の上限。これより長いと、走る子どうしが、互いに気づく前にすれ違う。
	static constexpr double MostSeconds = .1;
	// 動きを切り替えるときに、前の姿勢から移る秒数。
	static constexpr float BlendSeconds = .25f;
	FZankaPersonState State;
	FZankaStepAside Aside;
	FVector Position = FVector::ZeroVector;
	FVector2D Velocity = FVector2D::ZeroVector, Heading = FVector2D::ZeroVector;
	double Yaw = 0., Offset = 0., Pace = 1., AsideTime = 0., HeadTime = 0.;
	// 人にふさがれて動けないままの秒数。旅人が待つのをやめて進む間は、残りの秒数を負の値で持つ。
	double BlockedTime = 0.;
	// 道筋を進む速さを均した値。
	double Flow = 0.;
	// 頭を下げる向き、礼を始めてからの秒数、いま頭が前へ出ている長さ。
	double BowYaw = 0., Bowed = 0., Nod = 0.;
	EZankaPersonClip Clip = EZankaPersonClip::Look, Pending = EZankaPersonClip::Sit;
	bool bBlocked = false, bTurning = false;
	// いま流れている礼は、見せない。途中でやめたとき、ひと回りしたとき、お参りの礼が途中から始まるとき。
	bool bRose = false;
	void Reset(const FZankaPerson& P, const FZankaPersonRoute* Route, FZankaLane Lane = {});
	void Advance(const FZankaPerson& P, const FZankaPersonRoute* Route, FZankaPersonInput In,
		FZankaLane Lane, TConstArrayView<FZankaNeighbour> Others, TFunctionRef<bool(const FVector&)> CanStand);
	// 画面の外から戻るときは、休ませていた歩き方だけを合わせる。
	void Rejoin(const FZankaPerson& P, const FZankaPersonRoute* Route, FZankaLane Lane);
	FZankaNeighbour Seen(EZankaTie Tie = EZankaTie::None, EZankaPersonRole Role = EZankaPersonRole::Walker) const
	{
		return {Position, Velocity, Heading, Tie, Role == EZankaPersonRole::Post ? FZankaLane::SpearGap : FZankaLane::Gap};
	}
	// 前へ出ている頭も含めた体と、主人公との隔たり。
	double NodRoom(const FVector2D& Hero) const { return FZankaBow::Apart(Hero - FVector2D(Position), Yaw, Nod); }
};
