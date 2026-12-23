#include "ZankaPeopleRules.h"

#include "Algo/BinarySearch.h"
#include "Algo/Sort.h"

namespace ZankaWalking
{
using R = EZankaPersonRole;
using C = EZankaPersonClip;
constexpr double Tangent = 60., WalkerSpeed = 120., ChildSpeed = 280., CatchUp = .15;
constexpr double BowDistance = 500., WaveDistance = 600., Cooldown = 30., RetreatCm = 130.;
constexpr double LeftCm = 70., SideSpeed = 60., SideRatio = .8, TurnSpeed = 240., Ramp = .4;
constexpr double LookAhead = 220., Behind = 30., Gap = FZankaLane::Gap, Follow = 75.;
// 動けないまま待つ秒数。旅人は長めに待ち、相手が引き返すのを見届けてから、人にかまわず Push 秒だけ進む。
constexpr double GiveUp = 2.5, TravellerGiveUp = 4., Push = 1.5, HaltCmS = 5.;
// 向かい合うとみなす向きの差（余弦）。これより浅い角度で交わる相手には、横へよけても間に合わない。
constexpr double Opposite = -.3, Horizon = 1.5, Pinned = 60.;
constexpr double Quiet = 700., HeadStep = 18.6, HeadHold = .3, WalkHold = .25, WalkThreshold = 25.;
constexpr double TurnMin = .15, MaxStride = 1.6, Abreast = 60., Smooth = .3, StandsCmS = 40.;
// 礼を始めるには、体が起き終わるまで、主人公が BowRoom より近くを通らないこと。
// 礼の途中では、この先 RiseSeconds 秒で RiseRoom より近くへ来るなら、体を起こす。
constexpr double BowRoom = 45., RiseSeconds = .5, RiseRoom = 40., BowSlack = 20.;

static bool Stands(const FVector2D& Go)
{
	return Go.SizeSquared() < StandsCmS * StandsCmS;
}

static double Face(FVector2D V)
{
	return FMath::RadiansToDegrees(FMath::Atan2(V.Y, V.X));
}

static double Wrap(double S, double Length)
{
	const double T = FMath::Fmod(S, Length);
	return T < 0. ? T + Length : T;
}

static bool Greets(R Role)
{
	return Role != R::Sitter && Role != R::Farmer && Role != R::Patrol && Role != R::Post && Role != R::Traveller;
}

static double Desired(const FZankaPerson& P, double Direction)
{
	return P.Role == R::Walker ? -LeftCm * Direction : P.Role == R::Traveller ? P.Side : 0.;
}

static C Work(const FZankaPerson& P, double Time)
{
	const double Cycle = FMath::Fmod(Time + P.Phase, 18.);
	switch (P.Role)
	{
	case R::Chat: return Cycle < 13. ? (P.Variant ? C::Chat : C::Talk) : C::Look;
	case R::Sitter: return C::Sit;
	case R::Farmer: return Cycle < 14. ? (P.Variant ? C::Pull : C::Bend) : C::Look;
	case R::Worshipper: return Cycle < 3. ? C::Bow : C::Look;
	case R::Idle: return C::Look;
	case R::Post: return FMath::Fmod(Time + P.Phase, 27.) < 11.2 ? C::Look : C::Stand;
	default: return Cycle < 14. ? (P.bHarbor && P.Variant ? C::Pull : C::Look) : C::Bend;
	}
}

static void TravelWithGroup(FZankaPersonState& S, const FZankaPerson& P, const FZankaPersonRoute& Route,
	const FZankaPersonInput& In)
{
	const double Due = S.Delay + In.Dt;
	const double Budget = In.Dt + FMath::Min(S.Delay, In.Dt * CatchUp);
	const double Moved = FMath::Min(In.GuardianDelay >= 0. ? FMath::Max(0., Due - In.GuardianDelay) : Budget, Budget * In.Pace);
	S.Delay = Due - Moved;
	S.Travel += Moved * P.Speed * S.Direction;
	if ((S.Travel >= Route.Length() && S.Direction > 0.) || (S.Travel <= 0. && S.Direction < 0.))
	{
		if (In.bEndsHidden)
		{
			S.Travel = Wrap(S.Travel, Route.Length());
			if (S.Travel == 0. && S.Direction < 0.) S.Travel = Route.Length();
			S.bWrapped = true;
		}
		else
		{
			S.Direction *= -1.;
			S.Travel = FMath::Clamp(S.Travel, 0., Route.Length());
			S.bTurned = true;
		}
	}
	const auto At = Route.At(S.Travel);
	// 手本の定位置は線分から求め、描くときだけ角を丸める。
	S.Anchor = At.Position + FVector(-At.Segment.Y, At.Segment.X, 0.) * P.Side;
	S.Yaw = Face(At.Segment * S.Direction);
	S.Clip = C::Walk;
}
}

bool FZankaPersonRoute::Build(const TArray<FVector>& Path)
{
	Points.Reset();
	Distances.Reset();
	double S = 0.;
	for (const FVector& V : Path)
	{
		if (V.ContainsNaN()) return false;
		if (!Points.IsEmpty())
		{
			const double D = FVector::Dist2D(V, Points.Last());
			if (D <= 1.e-6) continue;
			S += D;
		}
		Points.Add(V);
		Distances.Add(S);
	}
	return S > 0. && FMath::IsFinite(S);
}

FZankaRoutePoint FZankaPersonRoute::At(double S) const
{
	using namespace ZankaWalking;
	const auto Point = [&](double At, FVector2D* Segment = nullptr)
	{
		At = FMath::Clamp(At, 0., Length());
		const int32 I = FMath::Max(1, Algo::LowerBound(Distances, At));
		const double D = Distances[I] - Distances[I - 1];
		const FVector Span = Points[I] - Points[I - 1];
		if (Segment) *Segment = FVector2D(Span) / D;
		return Points[I - 1] + Span * ((At - Distances[I - 1]) / D);
	};
	FZankaRoutePoint Out;
	Out.Position = Point(S, &Out.Segment);
	Out.Forward = FVector2D(Point(S + Tangent) - Point(S - Tangent)).GetSafeNormal();
	if (Out.Forward.IsZero()) Out.Forward = Out.Segment;
	return Out;
}

double FZankaPerson::WalkSpeed() const
{
	using namespace ZankaWalking;
	return Role == R::Child ? ChildSpeed : Role == R::Walker ? WalkerSpeed : Speed;
}

void FZankaPersonState::Reset(const FZankaPerson& P, const FZankaPersonRoute* Route)
{
	using namespace ZankaWalking;
	*this = FZankaPersonState{};
	Anchor = P.Position;
	Yaw = P.Yaw;
	if (!Route) return;
	if (P.Role == R::Traveller) Travel = Wrap(P.Start, Route->Length());
	else if (P.Role != R::Child) Travel = Route->Length() * .5;
}

void FZankaPersonState::Step(const FZankaPerson& P, const FZankaPersonRoute* Route, const FZankaPersonInput& In,
	TFunctionRef<bool(const FVector&)> Ground)
{
	using namespace ZankaWalking;
	bGreeted = bTurned = bWrapped = false;
	if (P.Role == R::Traveller) return TravelWithGroup(*this, P, *Route, In);
	const bool Child = P.Role == R::Child, Patrol = P.Role == R::Patrol;
	const bool Seated = P.Role == R::Sitter || P.Role == R::Farmer;
	const FVector2D ToHero = In.Hero - FVector2D(Position());
	const double D = ToHero.Size();
	const bool Near = D < (Child ? WaveDistance : BowDistance);
	Reacting = FMath::Max(0., Reacting - In.Dt);
	Head = 0.;
	bScared = In.bDrawn && D < WaveDistance && !Patrol && P.Role != R::Post;
	if (bScared)
	{
		Reacting = 0.;
		if (D > .1) Goal = ToHero * (-RetreatCm / D);
		Yaw = Face(ToHero);
		Clip = (Goal - Retreat).Size() > 4. ? C::Walk : C::Look;
	}
	else
	{
		if (Near && Greets(P.Role) && In.bGreet && In.Time - LastBow >= Cooldown)
		{
			LastBow = In.Time;
			Reacting = Child ? 3. : 2.7;
			bGreeted = true;
		}
		if (Near && Seated) Head = FMath::Clamp(FMath::UnwindDegrees(Yaw - Face(ToHero)),
			-FMath::RadiansToDegrees(.65), FMath::RadiansToDegrees(.65));
		if (Reacting > 0.)
		{
			Yaw = Face(ToHero);
			Clip = Child ? C::Wave : C::Bow;
		}
		else
		{
			Goal = FVector2D::ZeroVector;
			if (!Route) Clip = Work(P, In.Time);
			else if (Wait > 0.)
			{
				Wait -= In.Dt;
				Clip = Child ? C::Wave : C::Look;
			}
			else
			{
				const double Next = Travel + Direction * In.Dt * P.WalkSpeed() * In.Pace;
				const auto At = Route->At(Next);
				if (!Ground(At.Position))
				{
					Direction *= -1.;
					Wait = GiveUp;
					bTurned = true;
				}
				else
				{
					Travel = FMath::Clamp(Next, 0., Route->Length());
					if ((Next >= Route->Length() && Direction > 0.) || (Next <= 0. && Direction < 0.))
					{
						Direction *= -1.;
						Wait = Patrol ? 4. + FMath::Fmod(P.Phase, 2.) : 2.5 + FMath::Fmod(P.Phase, 3.);
						bTurned = true;
					}
					Anchor = At.Position;
					Yaw = Face(At.Segment * Direction);
				}
				Clip = Child ? C::Run : C::Walk;
			}
		}
	}
	const FVector2D Next = Retreat + (Goal - Retreat).GetClampedToMaxSize(In.Dt * WalkerSpeed);
	if (Next == Retreat || Ground(Anchor + FVector(Next, 0.))) Retreat = Next;
}

namespace ZankaWalking
{
using FSides = TArray<double, TInlineAllocator<16>>;

// 立ち止まった人たちの間で、体が通る所。どこも狭ければ、いちばん広い所の真ん中。
static FZankaLane Between(const FZankaLane& Lane, FSides& Standing, double Here)
{
	const double First = Lane.Left - Gap, Last = Lane.Right + Gap;
	// 道の外に立つ人との間は、隙間と数えない。
	Standing.RemoveAll([&](double Side) { return Side <= First || Side >= Last; });
	Standing.Add(First);
	Standing.Add(Last);
	Algo::Sort(Standing);
	FZankaLane Best = Lane;
	double Least = MAX_dbl;
	for (int32 I = 1; I < Standing.Num(); ++I)
	{
		FZankaLane Slot{Standing[I - 1] + Gap, Standing[I] - Gap};
		const double Short = FMath::Max(0., Slot.Left - Slot.Right);
		if (Short > 0.) Slot.Left = Slot.Right = Lane.Fit(.5 * (Slot.Left + Slot.Right));
		// 回り道よりも、幅が足りないほうを重く見る。
		const double Cost = 20. * Short + FMath::Abs(Here - Slot.Fit(Here));
		if (Cost >= Least) continue;
		Least = Cost;
		Best = Slot;
	}
	return Best;
}

static void ChooseLane(const FZankaPersonGait& G, const FZankaRoutePoint& At, FZankaLane Lane,
	TConstArrayView<FZankaNeighbour> Others, double Speed, double& Target, double& Pace, bool& bAround, bool& bQueue)
{
	const double Sign = G.State.Direction;
	const FVector2D Ahead = At.Forward * Sign;
	const double Here = FVector2D(G.Position - At.Position) | At.Right();
	// 待ちくたびれた旅人は、列のほかは待たずに進む。
	const bool bPush = G.BlockedTime < 0.;
	// 動かない人は、こちらだけがよける（Lane をせばめる）。すれ違う人と親子とは、二人で道幅を分ける（Share）。
	FZankaLane Share{-MAX_dbl, MAX_dbl};
	FSides Standing;
	// 立ち止まった人をよけた残りの幅で、すれ違えるかを決める。親子が並べるかどうかは、そのあとで決める。
	enum { Still, Meet, Family, Passes };
	for (int32 Pass = Still; Pass < Passes; ++Pass)
	{
		for (const auto& Other : Others)
		{
			const bool bKin = Other.Tie == EZankaTie::Child || Other.Tie == EZankaTie::Guardian;
			const bool bFacing = (Other.Heading | Ahead) < Opposite;
			if (Pass != (bKin ? Family : bFacing ? Meet : Still) || FMath::Abs(Other.Position.Z - At.Position.Z) > 120.) continue;
			// 前後と左右は、二人の向きの中間で測る。めいめいの向きで測ると、二人とも「相手が前にいる」と待ち続けたり、
			// 曲がり道で二人とも同じ側へ寄り続けたりする。
			const FVector2D D(Other.Position - G.Position);
			const FVector2D Axis = (bFacing ? Ahead - Other.Heading : Ahead + Other.Heading).GetSafeNormal();
			const double Along = D | Axis, Beside = (Axis ^ D) * Sign;
			if (Along < (bKin ? -Follow : -Behind) || Along > LookAhead) continue;
			const auto Trail = [&] { Pace = FMath::Min(Pace, ((Other.Velocity | Ahead) + (Along - Follow) / Ramp) / Speed); };
			if (bKin && Lane.Narrow())
			{
				if (Other.Tie == EZankaTie::Guardian) Trail();
				bQueue |= Other.Tie == EZankaTie::Guardian;
				continue;
			}
			if (Pass == Still && (Other.Tie == EZankaTie::SameWay || !Other.Heading.IsZero()))
			{
				// 同じ向きの人や、横から来る人。このまま歩くと体が当たるなら、後ろにいるほうが待つ。
				const FVector2D V = Other.Velocity - Ahead * Speed;
				const double Meets = V.IsNearlyZero() ? 0. : FMath::Clamp(-(D | V) / V.SizeSquared(), 0., Horizon);
				const bool bBehind = Along < 0. || (Along == 0. && ((Axis ^ D) < 0. || (D.IsZero() && !Other.bFirst)));
				if ((D + V * Meets).SizeSquared() >= Gap * Gap || bBehind) continue;
				if (!bPush || Other.Tie == EZankaTie::SameWay) Trail();
				bQueue |= Other.Tie == EZankaTie::SameWay;
				continue;
			}
			const double Side = Here + Beside;
			const bool bLeft = Beside > 0. || (Beside == 0. && (bKin ? Other.Tie == EZankaTie::Guardian : Sign > 0.));
			// 主人公に押し戻されるなどで横が空いていないうちは、手前で足を止め、横へ回ってから進む。
			if (!bKin && Along > 0. && FMath::Abs(Beside) < FZankaStepAside::BodyCm)
			{
				if (!bPush) Trail();
				bAround = true;
			}
			if (Pass == Still && Along >= Pinned)
			{
				Standing.Add(Side - Other.Berth + Gap);
				Standing.Add(Side + Other.Berth - Gap);
			}
			else if (Pass == Still || Lane.Narrow())
			{
				// すぐ横の人は、いま居る側のまま通り過ぎる。
				if (bLeft) Lane.Right = FMath::Max(Lane.Left, FMath::Min(Lane.Right, Side - Other.Berth));
				else Lane.Left = FMath::Min(Lane.Right, FMath::Max(Lane.Left, Side + Other.Berth));
			}
			else
			{
				// 隔たりの過不足は、半分ずつ受け持つ。足りたとたんに決まりを外すと、1 コマごとに寄り直して震える。
				const double Edge = .5 * (Here + Side + (bLeft ? -Gap : Gap));
				if (bLeft) Share.Right = FMath::Min(Share.Right, Edge);
				else Share.Left = FMath::Max(Share.Left, Edge);
			}
		}
		if (Pass == Still) Lane = Between(Lane, Standing, Here);
	}
	Share = Share.Common(Lane);
	// 両側から挟まれたら、真ん中に寄る。
	Target = Share.Open() ? Share.Fit(Target) : Lane.Fit(.5 * (Share.Left + Share.Right));
}

// 並んだ二人が同じ側へよけるときは、外側の人が、内側の人のぶんだけ先へ寄る。
static double Berth(const FVector2D& Here, const FVector2D& Hero, const FVector2D& Go, TConstArrayView<FZankaNeighbour> Others)
{
	const FVector2D From = Here - Hero;
	// 立ち止まった主人公からは、まっすぐ遠ざかる。
	const FVector2D Way = Stands(Go) ? FVector2D(From.Y, -From.X).GetSafeNormal() : Go.GetSafeNormal();
	const double Mine = From ^ Way;
	double Wide = FZankaStepAside::GapCm;
	for (const auto& Other : Others)
	{
		const FVector2D There(Other.Position);
		const double Theirs = (There - Hero) ^ Way;
		if (FMath::Abs((There - Here) | Way) < Abreast && Theirs * Mine > 0.
			&& FMath::Abs(Theirs) < FMath::Min(FMath::Abs(Mine), FZankaStepAside::GapCm + 10.)) Wide += Abreast;
	}
	return FMath::Min(Wide, FZankaStepAside::GapCm + 2. * Abreast);
}

// Now から Next へ動くと、だれかの体に入る。
static bool Bumps(const FVector2D& Now, const FVector2D& Next, TConstArrayView<FZankaNeighbour> Others)
{
	return Others.ContainsByPredicate([&](const FZankaNeighbour& Other)
	{
		const FVector2D There(Other.Position);
		const double After = FVector2D::DistSquared(Next, There);
		return After < FMath::Square(Other.Body()) && After < FVector2D::DistSquared(Now, There);
	});
}

static C SeatedClip(FZankaPersonGait& G, double Dt)
{
	const C Looks[] = {C::SitR2, C::SitR1, C::Sit, C::SitL1, C::SitL2};
	const C Next = Looks[FMath::Clamp(FMath::RoundToInt(G.State.Head / HeadStep), -2, 2) + 2];
	if (G.Pending != Next) G.HeadTime = 0.;
	G.Pending = Next;
	G.HeadTime += Dt;
	if (G.HeadTime >= HeadHold) return Next;
	return G.Clip >= C::Sit ? G.Clip : C::Sit;
}
}

double FZankaBow::Out(double T)
{
	return ReachCm * FMath::Clamp(FMath::Min((T - Starts) / .35, (Ends - T) / .3), 0., 1.);
}

double FZankaBow::Apart(const FVector2D& To, double Yaw, double Length)
{
	const FVector2D Way = FVector2D(1., 0.).GetRotated(Yaw);
	return (To - Way * FMath::Clamp(To | Way, 0., Length)).Size();
}

double FZankaBow::Room(const FVector2D& Here, double Yaw, double Scale, double T, double Seconds, const FVector2D& Hero, const FVector2D& Go)
{
	double Least = MAX_dbl;
	for (double S = 0.; S <= Seconds; S += .05)
		Least = FMath::Min(Least, Apart(Hero + Go * S - Here, Yaw, Out(T + S) * Scale));
	return Least;
}

void FZankaPersonGait::Reset(const FZankaPerson& P, const FZankaPersonRoute* Route, FZankaLane Lane)
{
	State.Reset(P, Route);
	State.Step(P, Route, {}, [](const FVector&) { return true; });
	Rejoin(P, Route, Lane);
}

void FZankaPersonGait::Rejoin(const FZankaPerson& P, const FZankaPersonRoute* Route, FZankaLane Lane)
{
	using namespace ZankaWalking;
	Aside = FZankaStepAside{};
	AsideTime = BlockedTime = HeadTime = Flow = Bowed = Nod = 0.;
	bBlocked = bTurning = false;
	Pace = 1.;
	Velocity = FVector2D::ZeroVector;
	Position = State.Position();
	Yaw = State.Yaw;
	Clip = State.Clip;
	bRose = Clip == C::Bow;
	Offset = Lane.Fit(Desired(P, State.Direction));
	if (Route)
	{
		const auto At = Route->At(State.Travel);
		Position = At.Position + FVector(At.Right() * Offset + State.Retreat, 0.);
		Yaw = Face(At.Forward * State.Direction);
		if (State.Wait <= 0.) Velocity = At.Forward * (P.WalkSpeed() * State.Direction);
	}
}

void FZankaPersonGait::Advance(const FZankaPerson& P, const FZankaPersonRoute* Route, FZankaPersonInput In,
	FZankaLane Lane, TConstArrayView<FZankaNeighbour> Others, TFunctionRef<bool(const FVector&)> CanStand)
{
	using namespace ZankaWalking;
	const double Dt = In.Dt;
	if (Dt <= 0.) return;
	const FVector2D Before(Position), From = Before - In.Hero, Go = In.Go.GetSafeNormal();
	const FVector2D OldHome = Before - Aside.Shift;
	const double D = From.Size(), Speed = P.WalkSpeed(), OldS = State.Travel;
	const bool InWay = D < WaveDistance && (From | Go) >= 0. && !Go.IsZero() && FMath::Abs(From ^ Go) < FZankaStepAside::GapCm - 5.;
	const bool bBows = Greets(P.Role) && P.Role != R::Child;
	// 礼をする人は、礼を始めるより手前で道をあける。遅れると、主人公が真横を通るときに頭を下げることになる。
	// 外側に並んだ人も、礼の途中であっても一緒に動く。動かないと、内側の人が体へ入ってくる。
	const bool bGreets = bBows && In.bGreet && !In.bDrawn && In.Time - State.LastBow >= Cooldown;
	Aside.Lead = bGreets || Aside.Gap > FZankaStepAside::GapCm ? WaveDistance : 0.;
	// 道をあけ終えてから、頭を下げても主人公に当たらないときに、その場で礼をする。
	In.bGreet &= !InWay && AsideTime <= 0. && Clip != C::Bow;
	if (In.bGreet && bBows && D < BowDistance)
		In.bGreet = FZankaBow::Room(Before, Face(-From), P.Scale, 0., FZankaBow::Ends, In.Hero, In.Go) >= BowRoom;
	// 立ち止まった主人公は、道に立つ人と同じに扱い、手前から空いている側を選ぶ。間際に押しのけられると、そばに立つ人の体へ入る。
	const bool bStands = Route && D < LookAhead + Follow && Stands(In.Go);
	TArray<FZankaNeighbour, TInlineAllocator<32>> Everyone;
	if (bStands)
	{
		Everyone.Append(Others.GetData(), Others.Num());
		Everyone.Add({FVector(In.Hero, Position.Z), FVector2D::ZeroVector, FVector2D::ZeroVector, EZankaTie::None, FZankaStepAside::GapCm});
		Others = Everyone;
	}
	double Target = Lane.Fit(Desired(P, State.Direction));
	bool bQuiet = false, bAround = false, bQueue = false;
	bBlocked = BlockedTime >= (P.Role == R::Traveller ? TravellerGiveUp : GiveUp);
	if (Route && State.Wait <= 0.)
	{
		const auto At = Route->At(OldS);
		const FVector2D Ahead = At.Forward * State.Direction;
		double GoalPace = 1.;
		if (Lane.Open()) ChooseLane(*this, At, Lane, Others, Speed, Target, GoalPace, bAround, bQueue);
		if (bBlocked)
		{
			BlockedTime = P.Role == R::Traveller ? -Push : 0.;
			if (P.Role != R::Traveller) State.Direction *= -1.;
		}
		bQuiet = In.bHush && D <= Quiet + (Ramp + Dt) * Speed * MaxStride && (From | Ahead) < 0.;
		if (bQuiet) GoalPace = FMath::Min(GoalPace, (D - Quiet) / (Ramp * Speed));
		// 後ろからほぼ同じ速さで来た主人公にも追い越せるだけの差を作る。
		if (InWay && (In.Go | Ahead) > Speed && (In.Go | Ahead) < Speed + 60.) GoalPace = FMath::Min(GoalPace, .4);
		Pace += FMath::Clamp(FMath::Max(0., GoalPace) - Pace, -Dt / Ramp, Dt / Ramp);
		In.Pace *= Pace;
		if (bTurning)
		{
			const double Turn = FMath::Cos(FMath::DegreesToRadians(Yaw - Face(Ahead)));
			In.Pace *= FMath::Max(TurnMin, Turn);
			bTurning = Turn < .999;
		}
		if (bQuiet && D >= Quiet && D - Quiet <= 1. + Speed * Dt * MaxStride) In.Pace = 0.;
	}
	// 規則の座標に合わせ、横へ寄ったぶんだけ主人公と足場も移す。
	const FVector2D Lateral = OldHome - FVector2D(State.Position());
	FZankaPersonInput Rules = In;
	Rules.Hero = FVector2D(State.Position()) - From;
	State.Step(P, Route, Rules, [&](const FVector& Spot)
	{
		return (!Route || Lane.Open()) && (State.Goal == State.Retreat || CanStand(Spot + FVector(Lateral, 0.)));
	});
	State.bTurned |= bBlocked && P.Role != R::Traveller;
	bTurning |= State.bTurned;
	const bool bGoing = Route && !State.bScared && (State.Clip == C::Walk || State.Clip == C::Run);
	FVector Home = State.Position();
	if (Route)
	{
		const auto At = Route->At(State.Travel);
		const double Step = State.bWrapped ? Speed * Dt : FMath::Abs(State.Travel - OldS);
		const bool bFree = bAround && !bQuiet && bGoing;
		const double Limit = FMath::Min(SideSpeed * Dt, bFree ? SideSpeed * Dt : Step * SideRatio);
		Offset += FMath::Clamp(Target - Offset, -Limit, Limit);
		Home = At.Position + FVector(At.Right() * Offset + State.Retreat, 0.);
		// 急な外角では、横ずれを回すだけで歩幅を超える。次の歩幅で残りを詰める。
		if (!State.bWrapped)
			Home = FVector(OldHome + (FVector2D(Home) - OldHome).GetClampedToMaxSize(MaxStride * Speed * Dt), Home.Z);
		if (In.bHush && D >= Quiet && FVector2D::Distance(FVector2D(Home) + Aside.Shift, In.Hero) < Quiet)
		{
			bQuiet = true;
			Home = FVector(OldHome, Home.Z);
		}
	}
	const FVector2D Own = State.bWrapped ? FVector2D::ZeroVector : (FVector2D(Home) - OldHome) / Dt;
	const FVector2D Was = Aside.Shift;
	if (P.Role != R::Post && (D < 700. || !Was.IsZero()))
	{
		// 道筋を進む速さだけを、均してから引く。左右へ寄る動きや、前の人に合わせた細かな加減まで引くと、主人公の通り道の見積もりが 1 コマごとに大きく振れる。
		const FVector2D Way = Route ? Route->At(State.Travel).Forward : FVector2D::ZeroVector;
		Flow += ((Own | Way) - Flow) * FMath::Min(1., Dt / Smooth);
		const FVector2D Pass = bStands ? FVector2D::ZeroVector : In.Go - Way * Flow;
		Aside.Gap = bStands ? FZankaStepAside::GapCm : Berth(Before, In.Hero, Pass, Others);
		// 礼の間は、主人公の道が少し曲がったくらいでは動かない。内側に人が入って来るなら動く。
		const bool bDown = bBows && (State.Reacting > 0. || Clip == C::Bow);
		Aside.Slack = bDown && Aside.Gap <= FZankaStepAside::GapCm ? BowSlack : 0.;
		Aside.Advance(FVector2D(Home), In.Hero, Pass, Dt, [&](const FVector2D& Shift)
		{
			const FVector Spot = Home + FVector(Shift, 0.);
			for (const auto& Other : Others)
				if (FVector::DistSquared2D(Spot, Other.Position) < FMath::Square(Other.Body())) return false;
			return CanStand(Spot);
		});
	}
	else
	{
		Aside.Room = FVector2D::Distance(FVector2D(Home), In.Hero);
		Aside.bReturning = false;
		Flow = Route ? Own | Route->At(State.Travel).Forward : 0.;
	}
	// 礼の途中と、戻る先に人がいる間は、戻らない。
	const FVector2D Stay = FVector2D(Home) + Was;
	if (Aside.bReturning && FVector2D::Distance(Stay, In.Hero) >= FZankaStepAside::BodyCm
		&& (State.Reacting > 0. || Bumps(Stay, FVector2D(Home) + Aside.Shift, Others)))
	{
		Aside.Shift = Was;
		Aside.bReturning = false;
	}
	// 寄る先が崖や壁や人の体なら、手前で留まる。主人公が体に触れる所まで来たときだけ、かまわず押されて動く。
	const auto Shut = [&](const FVector2D& Shift)
	{
		return !CanStand(Home + FVector(Shift, 0.)) || Bumps(Stay, FVector2D(Home) + Shift, Others);
	};
	const auto Touches = [&](const FVector2D& Shift)
	{
		return FVector2D::Distance(FVector2D(Home) + Shift, In.Hero) < FZankaStepAside::BodyCm;
	};
	if (Aside.Shift.SizeSquared() > Was.SizeSquared() && !Touches(Was) && Shut(Aside.Shift))
	{
		// 進むか止まるかの二つにすると、1 コマごとに入れ替わって震える。行ける所までは寄る。
		FVector2D Far = Aside.Shift;
		Aside.Shift = Was;
		for (int32 I = 0; I < 3; ++I)
		{
			const FVector2D Half = .5 * (Aside.Shift + Far);
			(Shut(Half) || Touches(Half) ? Far : Aside.Shift) = Half;
		}
		Aside.Haste = 0.;
	}
	if (Route && Aside.bReturning)
	{
		// 主人公が過ぎたあとの横のずれは、道筋の上の寄り方として戻す。そのまま戻すと、横すべりし、あいだに居る人の体も通り抜ける。
		const FVector2D Right = Route->At(State.Travel).Right(), Rest = Aside.Shift - Right * (Aside.Shift | Right);
		const FVector2D Kept = Right * (Was | Right);
		if (FVector2D::Distance(FVector2D(Home) + Kept + Rest, In.Hero) >= FZankaStepAside::BodyCm)
		{
			Offset += Was | Right;
			Home += FVector(Kept, 0.);
			Aside.Shift = Rest;
		}
	}
	Position = Home + FVector(Aside.Shift, 0.);
	if (In.bHush && D >= Quiet && FVector2D::Distance(FVector2D(Position), In.Hero) < Quiet)
	{
		Position = FVector(Before, Home.Z);
		Aside.Shift = Before - FVector2D(Home);
		bQuiet = true;
	}
	Velocity = State.bWrapped ? FVector2D::ZeroVector : (FVector2D(Position) - Before) / Dt;
	Heading = bGoing ? Route->At(State.Travel).Forward * State.Direction : FVector2D::ZeroVector;
	const bool bStill = Velocity.SizeSquared() < HaltCmS * HaltCmS;
	// 列に並ぶ間と、会話が済むのを待つ間は、待ちくたびれない。
	if (BlockedTime < 0.) BlockedTime = FMath::Min(0., BlockedTime + Dt);
	else BlockedTime = bGoing && bStill && !bQuiet && !bQueue ? BlockedTime + Dt : 0.;
	AsideTime = (Aside.Shift - Was).Size() > WalkThreshold * Dt ? WalkHold : FMath::Max(0., AsideTime - Dt);
	Clip = State.Clip == C::Sit ? SeatedClip(*this, Dt) : bGoing && bStill ? C::Look : State.Clip;
	// 途中でやめた礼は、まだ頭を下げていなければ、あとでやり直す。
	auto Quit = [&]
	{
		if (State.Reacting > 0. && Bowed < FZankaBow::Starts) State.LastBow = In.Time - Cooldown;
		State.Reacting = 0.;
	};
	// よけ直したら、礼はそこでやめる。続けると、頭を二度下げる。
	if (bBows && AsideTime > 0.) Quit();
	// 頭を下げている間は、横を通る主人公を追って振り向かない。
	if (State.bGreeted) BowYaw = State.Yaw;
	const bool bBowing = bBows && State.Reacting > 0.;
	bRose = State.Clip == C::Bow && !State.bGreeted && (bRose || Bowed >= FZankaBow::Cycle || (!bBowing && AsideTime > 0.));
	double Aim = bBowing ? BowYaw : State.Wait > 0. && !State.bScared && State.Reacting <= 0. ? Yaw : State.Yaw;
	if (!Own.IsNearlyZero() && !State.bScared) Aim = Face(Own);
	if (AsideTime > 0.)
	{
		Clip = C::Walk;
		if (!Velocity.IsNearlyZero()) Aim += .5 * FMath::UnwindDegrees(Face(Velocity) - Aim);
	}
	Yaw = FMath::UnwindDegrees(Yaw + FMath::Clamp(FMath::UnwindDegrees(Aim - Yaw), -TurnSpeed * Dt, TurnSpeed * Dt));
	// 頭を下げた先へ主人公が来るなら、体を起こす。
	if (Clip == C::Bow && !bRose && D < BowDistance
		&& FZankaBow::Room(FVector2D(Position), bBowing ? BowYaw : Yaw, P.Scale, Bowed, RiseSeconds, In.Hero, In.Go) < RiseRoom)
	{
		Quit();
		bRose = true;
	}
	if (Clip == C::Bow && bRose) Clip = C::Look;
	// 体を起こす間は、前の姿勢から移るぶん、頭が前に残る。
	Bowed = Clip == C::Bow ? Bowed + Dt : 0.;
	Nod = Clip == C::Bow ? FZankaBow::Out(Bowed) * P.Scale : FMath::Max(0., Nod - FZankaBow::ReachCm * Dt / BlendSeconds);
}
