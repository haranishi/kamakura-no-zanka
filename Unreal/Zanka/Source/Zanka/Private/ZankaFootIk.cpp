#include "ZankaFootIk.h"

namespace ZankaFootIk
{
static constexpr double BlendSeconds = .1;
static constexpr double ReachMarginCm = 2.;

static FVector Perpendicular(const FVector& V, const FVector& Axis)
{
	return V - Axis * FVector::DotProduct(V, Axis);
}

bool SolveTwoBone(const FVector& Hip, const FVector& Knee, const FVector& Ankle,
	const FVector& Target, const FVector& Pole, FSolution& Out, const FVector& Fallback)
{
	if (Hip.ContainsNaN() || Knee.ContainsNaN() || Ankle.ContainsNaN() ||
		Target.ContainsNaN() || Pole.ContainsNaN()) return false;
	const double Upper = FVector::Distance(Hip, Knee);
	const double Lower = FVector::Distance(Knee, Ankle);
	const FVector Aim = Target - Hip;
	const double Distance = Aim.Size();
	if (!FMath::IsFinite(Upper) || !FMath::IsFinite(Lower) || !FMath::IsFinite(Distance)
		|| Upper <= UE_DOUBLE_SMALL_NUMBER || Lower <= UE_DOUBLE_SMALL_NUMBER) return false;

	// 近すぎる目標でも、長い骨と短い骨の長さの差までは残す。
	const double Reach = FMath::Clamp(Distance, FMath::Abs(Upper - Lower), Upper + Lower);
	FVector Axis = Distance > UE_DOUBLE_SMALL_NUMBER ? Aim / Distance : (Ankle - Hip).GetSafeNormal();
	if (Axis.IsNearlyZero()) Axis = -FVector::UpVector;
	FVector Bend = Perpendicular(Pole, Axis);
	if (Bend.IsNearlyZero()) Bend = Perpendicular(Knee - Hip, Axis);
	if (Bend.IsNearlyZero())
	{
		// 真っすぐな脚でも、目標と平行でない方向から膝を曲げる。まず人物の前方、それも平行なら世界の軸。
		Bend = Perpendicular(Fallback.ContainsNaN() ? FVector::ForwardVector : Fallback, Axis);
		if (Bend.IsNearlyZero())
		{
			Bend = Perpendicular(FMath::Abs(Axis.X) < .9 ? FVector::ForwardVector : FVector::RightVector, Axis);
		}
	}
	const double Along = Reach > UE_DOUBLE_SMALL_NUMBER
		? (Upper * Upper - Lower * Lower + Reach * Reach) / (2. * Reach) : 0.;
	const double Across = FMath::Sqrt(FMath::Max(0., Upper * Upper - Along * Along));
	const FVector NewKnee = Hip + Axis * Along + Bend.GetSafeNormal() * Across;
	const FVector NewAnkle = Hip + Axis * Reach;
	if (NewKnee.ContainsNaN() || NewAnkle.ContainsNaN()) return false;
	Out = {NewKnee, NewAnkle};
	return true;
}

double PelvisDrop(double LeftDeltaCm, double RightDeltaCm, double MaxDropCm)
{
	if (!FMath::IsFinite(LeftDeltaCm) || !FMath::IsFinite(RightDeltaCm)
		|| !FMath::IsFinite(MaxDropCm) || MaxDropCm <= 0.) return 0.;
	return FMath::Clamp(-FMath::Min(LeftDeltaCm, RightDeltaCm), 0., MaxDropCm);
}

FQuat GroundTilt(const FVector& Normal, double MaxDegrees)
{
	if (Normal.ContainsNaN() || !FMath::IsFinite(MaxDegrees) || MaxDegrees <= 0.) return FQuat::Identity;
	const FVector Unit = Normal.GetSafeNormal();
	const FVector Axis = FVector::CrossProduct(FVector::UpVector, Unit).GetSafeNormal();
	if (Unit.Z < .3 || Axis.IsNearlyZero()) return FQuat::Identity;
	const double Angle = FMath::Acos(FMath::Clamp(Unit.Z, 0., 1.));
	return FQuat(Axis, FMath::Min(Angle, FMath::DegreesToRadians(MaxDegrees)));
}

void FLowWindow::Push(double HeightCm, double Dt)
{
	if (!FMath::IsFinite(HeightCm) || !FMath::IsFinite(Dt) || Dt <= 0.) return;
	constexpr double BinSeconds = .1;
	if (Current == INDEX_NONE || Dt >= Count * BinSeconds)
	{
		for (double& Low : Lows) Low = TNumericLimits<double>::Max();
		Current = 0;
		Elapsed = 0.;
	}
	else
	{
		Elapsed += Dt;
		// 30 Hz と 120 Hz で端数の丸めが違っても、同じ時刻に次の升へ進める。
		while (Elapsed + 1.e-9 >= BinSeconds)
		{
			Elapsed -= BinSeconds;
			Current = (Current + 1) % Count;
			Lows[Current] = TNumericLimits<double>::Max();
		}
	}
	Lows[Current] = FMath::Min(Lows[Current], HeightCm);
}

double FLowWindow::Min() const
{
	if (Current == INDEX_NONE) return 0.;
	double Lowest = Lows[Current];
	for (double Low : Lows) Lowest = FMath::Min(Lowest, Low);
	return Lowest;
}

void FPlant::Step(const FSupport& Foot, double PlantSpeedCmS, double Dt, bool bCanLock)
{
	if (!FMath::IsFinite(Dt) || Dt <= 0. || !FMath::IsFinite(PlantSpeedCmS) || PlantSpeedCmS < 0.
		|| Foot.Ankle.ContainsNaN() || Foot.Ball.ContainsNaN()
		|| !FMath::IsFinite(Foot.AnkleSpeedCmS) || Foot.AnkleSpeedCmS < 0.
		|| !FMath::IsFinite(Foot.BallSpeedCmS) || Foot.BallSpeedCmS < 0.
		|| !FMath::IsFinite(Foot.AnkleLiftCm) || !FMath::IsFinite(Foot.BallLiftCm)) return;

	const bool bBall = Foot.AnkleLiftCm > 2.;
	const FVector& Support = bBall ? Foot.Ball : Foot.Ankle;
	const FVector2D Point(Support.X, Support.Y);
	if (bLocked)
	{
		// かかととつま先が交代する瞬間に足が跳ねないよう、直前のずれを引き継ぐ。
		if (bOnBall != bBall)
		{
			Anchor = Point + ReleaseOffset;
			bOnBall = bBall;
		}
		else ReleaseOffset = Anchor - Point;
	}
	// つま先で支える足は、踏み込みで軸足が回ると 3〜5 cm 浮いて見える。離すのは速さで決まるので、高さの上限は広く取る。
	const bool bGone = bBall ? Foot.BallLiftCm > 6. || Foot.BallSpeedCmS > 140. : Foot.AnkleSpeedCmS > 60.;
	const bool bNear = (Foot.AnkleSpeedCmS < PlantSpeedCmS && Foot.AnkleLiftCm <= 3.)
		|| (Foot.BallSpeedCmS < 60. && Foot.BallLiftCm <= 1.5);
	if (!bCanLock || bGone) bLocked = false;
	else if (!bLocked && Weight <= 0. && bNear)
	{
		Anchor = Point;
		ReleaseOffset = FVector2D::ZeroVector;
		bOnBall = bBall;
		bLocked = true;
	}
	Weight = bLocked ? 1. : FMath::Max(0., Weight - Dt / BlendSeconds);
}

FVector2D FPlant::Offset() const
{
	if (bLocked) return ReleaseOffset;
	// 解除時点のずれだけを戻す。走り出す足を古い着地点へ引き戻さない。
	return ReleaseOffset * (Weight * Weight * (3. - 2. * Weight));
}

struct FPreparedLeg
{
	FLeg World;
	FVector Target = FVector::ZeroVector;
	double FloorDeltaCm = 0.;
	double LengthCm = 0.;
};

static bool ValidTransform(const FTransform& Transform)
{
	return !Transform.ContainsNaN() && Transform.GetRotation().IsNormalized();
}

static bool PrepareLeg(const FInput& Input, const FGround& Floor, const FTransform& HipsWorld,
	const FLeg& Local, FFootState& Foot, FPreparedLeg& Leg, bool& bJumped)
{
	if (!ValidTransform(Local.Upper) || !ValidTransform(Local.Lower) || !ValidTransform(Local.Foot)
		|| (Local.bBall && !ValidTransform(Local.Ball))) return false;
	Leg.World.Upper = Local.Upper * HipsWorld;
	Leg.World.Lower = Local.Lower * Leg.World.Upper;
	Leg.World.Foot = Local.Foot * Leg.World.Lower;
	const FVector Raw = Leg.World.Foot.GetLocation();
	const FVector Ball = Local.bBall ? (Local.Ball * Leg.World.Foot).GetLocation() : Raw;
	const FVector Knee = Leg.World.Lower.GetLocation();
	Leg.LengthCm = FVector::Distance(Leg.World.Upper.GetLocation(), Knee) + FVector::Distance(Knee, Raw);
	if (!FMath::IsFinite(Leg.LengthCm) || Leg.LengthCm <= ReachMarginCm) return false;

	// 復帰や瞬間移動の前の足場へ引き戻さない。
	if (Foot.bSampled && FVector::Distance(Raw, Foot.PreviousRawWorld) > Leg.LengthCm)
	{
		Foot = FFootState{};
		bJumped = true;
	}
	const double Dt = Input.DeltaSeconds;
	const double Speed = Foot.bSampled ? FVector::Dist2D(Raw, Foot.PreviousRawWorld) / Dt : 0.;
	const double BallSpeed = Foot.bSampled && Local.bBall ? FVector::Dist2D(Ball, Foot.PreviousBallWorld) / Dt : Speed;
	const double Scale = Input.ComponentToWorld.GetScale3D().Z;
	const double Height = Input.ComponentToWorld.InverseTransformPosition(Raw).Z * Scale;
	const double BallHeight = Local.bBall ? Input.ComponentToWorld.InverseTransformPosition(Ball).Z * Scale : Height;
	if (!FMath::IsFinite(Speed) || !FMath::IsFinite(BallSpeed)
		|| !FMath::IsFinite(Height) || !FMath::IsFinite(BallHeight)) return false;
	if (Input.bPoseBlend)
	{
		Foot.AnkleLow.Reset();
		Foot.BallLow.Reset();
	}
	Foot.AnkleLow.Push(Height, Dt);
	Foot.BallLow.Push(BallHeight, Dt);

	if (Floor.bHit && (Floor.Point.ContainsNaN() || Floor.Normal.ContainsNaN())) return false;
	const FVector Normal = Floor.bHit ? Floor.Normal.GetSafeNormal() : FVector::UpVector;
	const bool bGround = Floor.bHit && Normal.Z >= .3;
	if (bGround)
	{
		// トレースは前の足の位置。今の足の真下まで同じ面を延ばす。
		const FVector Base(Raw.X, Raw.Y, Input.ComponentToWorld.GetLocation().Z);
		Foot.FloorDeltaCm = FVector::DotProduct(Floor.Point - Base, Normal) / Normal.Z;
		Foot.FloorNormal = Normal;
	}
	const double Fade = Dt / BlendSeconds;
	Foot.FloorWeight = bGround ? (Foot.bSampled ? FMath::Min(1., Foot.FloorWeight + Fade) : 1.)
		: FMath::Max(0., Foot.FloorWeight - Fade);
	Foot.Strength = Input.Alpha * Foot.FloorWeight;

	// 同じ鉛直距離でも坂では足裏が沈む。足首の元の高さを面に垂直な距離として保つ。
	FVector Grounded = Raw;
	Grounded.Z += Foot.FloorDeltaCm + Height * (1. / Foot.FloorNormal.Z - 1.);
	const double Lift = (Height - Foot.AnkleLow.Min()) * Foot.FloorNormal.Z;
	const double BallLift = Local.bBall ? (BallHeight - Foot.BallLow.Min()) * Foot.FloorNormal.Z : Lift;
	if (!FMath::IsFinite(Lift) || !FMath::IsFinite(BallLift)) return false;
	Foot.RawSpeedCmS = Speed;
	Foot.LiftCm = Lift;
	Foot.BallLiftCm = BallLift;
	const FSupport Support{Raw, Ball, Speed, BallSpeed, Lift, BallLift};
	Foot.Plant.Step(Support, Input.PlantSpeedCmS, Dt, Foot.bSampled && bGround && Input.bLock);
	const FVector2D Offset = Foot.Plant.Offset();
	const FVector Shift(-Offset.X, -Offset.Y, 0.);
	const double Dz = FVector::DotProduct(Shift, Foot.FloorNormal) / Foot.FloorNormal.Z;
	Leg.Target = Grounded + FVector(Offset.X, Offset.Y, Dz);
	Leg.FloorDeltaCm = (Foot.FloorDeltaCm + Dz) * Foot.FloorWeight;
	Foot.PreviousRawWorld = Raw;
	Foot.PreviousBallWorld = Ball;
	Foot.bSampled = true;

	// 接地と振り出しの境目や地面の継ぎ目で足首の角度が跳ねないようにする。
	const bool bLow = Lift <= 3. && Speed < Input.PlantSpeedCmS;
	const double Amount = Foot.Plant.bLocked || bLow ? 1. : .3;
	const FQuat Tilt = FQuat::Slerp(FQuat::Identity, GroundTilt(Foot.FloorNormal, Input.MaxTiltDeg), Amount);
	Foot.Tilt = FQuat::Slerp(Foot.Tilt, Tilt, FMath::Min(1., 20. * Dt));
	return !Leg.Target.ContainsNaN() && FMath::IsFinite(Leg.FloorDeltaCm);
}

static double DropToReach(const FPreparedLeg& Leg, const FFootState& Foot, double Desired)
{
	// 下りで補間が遅れたときは、脚が届く分だけ先に下げる。固定中の膝には最大 2 cm の余裕を残す。
	const double Margin = Foot.Plant.bLocked ? ReachMarginCm : 0.;
	const double Radius = Leg.LengthCm - Margin;
	const FVector ToHip = Leg.World.Upper.GetLocation() - Leg.Target;
	const double VerticalSquared = Radius * Radius - ToHip.SizeSquared2D();
	if (VerticalSquared <= 0. || ToHip.Z <= 0.) return 0.;
	const double Needed = ToHip.Z - FMath::Sqrt(VerticalSquared);
	return FMath::Clamp(Needed * Foot.FloorWeight, 0., Desired + Margin);
}

static bool SolveLeg(const FPreparedLeg& Leg, const FQuat& HipsRotation, const FVector& Drop,
	const FVector& Forward, FFootState& Foot, FLeg& Local)
{
	Foot.MovedCm = Drop.Size();
	if (Foot.Strength <= 0.) return true;
	const FVector Hip = Leg.World.Upper.GetLocation() - Drop;
	const FVector Knee = Leg.World.Lower.GetLocation() - Drop;
	const FVector Raw = Leg.World.Foot.GetLocation();
	const FVector Ankle = Raw - Drop;
	if (Foot.Plant.bLocked && FVector::Distance(Hip, Leg.Target) > Leg.LengthCm - ReachMarginCm + UE_DOUBLE_SMALL_NUMBER)
	{
		Foot.Plant.bLocked = false;
	}
	const FVector Target = Raw + (Leg.Target - Raw) * Foot.Strength - Drop * (1. - Foot.FloorWeight);
	// 目標の移動で膝の向きが反転しないよう、元の脚の軸からの曲がりを使う。
	const FVector Pole = Perpendicular(Knee - Hip, (Ankle - Hip).GetSafeNormal());
	FSolution Solved;
	if (!SolveTwoBone(Hip, Knee, Ankle, Target, Pole, Solved, Forward)) return false;
	Foot.MovedCm = FVector::Distance(Solved.Ankle, Raw);

	// 親の回転を取り除いてから書き戻す。骨の長さとつま先の相対姿勢は変えない。
	const FQuat UpperSwing = FQuat::FindBetweenVectors(Knee - Hip, Solved.Knee - Hip);
	const FQuat LowerSwing = FQuat::FindBetweenVectors(UpperSwing.RotateVector(Ankle - Knee), Solved.Ankle - Solved.Knee);
	const FQuat Upper = UpperSwing * Leg.World.Upper.GetRotation();
	const FQuat Lower = LowerSwing * UpperSwing * Leg.World.Lower.GetRotation();
	const FQuat AnkleRotation = FQuat::Slerp(FQuat::Identity, Foot.Tilt, Foot.Strength) * Leg.World.Foot.GetRotation();
	Local.Upper.SetRotation((HipsRotation.Inverse() * Upper).GetNormalized());
	Local.Lower.SetRotation((Upper.Inverse() * Lower).GetNormalized());
	Local.Foot.SetRotation((Lower.Inverse() * AnkleRotation).GetNormalized());
	return ValidTransform(Local.Upper) && ValidTransform(Local.Lower) && ValidTransform(Local.Foot);
}

bool Apply(const FInput& Input, FState& State, FLocalPose& Pose)
{
	if (!FMath::IsFinite(Input.Alpha) || Input.Alpha <= 0. || Input.Alpha > 1.
		|| !FMath::IsFinite(Input.DeltaSeconds) || Input.DeltaSeconds <= 0.
		|| !FMath::IsFinite(Input.PlantSpeedCmS) || Input.PlantSpeedCmS < 0.
		|| !FMath::IsFinite(Input.MaxPelvisDropCm) || Input.MaxPelvisDropCm < 0.
		|| !FMath::IsFinite(Input.MaxTiltDeg) || Input.MaxTiltDeg < 0.
		|| !FMath::IsFinite(Input.PelvisInterpSpeed) || Input.PelvisInterpSpeed < 0.
		|| !ValidTransform(Input.ComponentToWorld) || !ValidTransform(Pose.Hips)) return false;

	FState Next = State;
	const FTransform HipsWorld = Pose.Hips * Input.ComponentToWorld;
	FPreparedLeg Legs[2];
	bool bJumped = false;
	for (int32 I = 0; I < 2; ++I)
	{
		if (!PrepareLeg(Input, Input.Ground[I], HipsWorld, Pose.Legs[I], Next.Feet[I], Legs[I], bJumped)) return false;
	}

	const double Desired = PelvisDrop(Legs[0].FloorDeltaCm, Legs[1].FloorDeltaCm, Input.MaxPelvisDropCm);
	const double Follow = Input.PelvisInterpSpeed > 0. ? FMath::Min(1., Input.PelvisInterpSpeed * Input.DeltaSeconds) : 1.;
	const double Minimum = FMath::Max(DropToReach(Legs[0], Next.Feet[0], Desired), DropToReach(Legs[1], Next.Feet[1], Desired));
	// 復帰や瞬間移動のあとは、前の場所の下げ量を引きずらず、いまの足場の値から始める。
	if (bJumped) Next.DropCm = Desired;
	const double Smoothed = Next.DropCm + (Desired - Next.DropCm) * Follow;
	Next.DropCm = FMath::Min(Input.MaxPelvisDropCm, FMath::Max(Minimum, Smoothed));
	const FVector Drop(0., 0., Next.DropCm * Input.Alpha);
	FLocalPose Result = Pose;
	Result.Hips.SetTranslation(Pose.Hips.GetTranslation() - Input.ComponentToWorld.InverseTransformVector(Drop));
	if (!ValidTransform(Result.Hips)) return false;
	for (int32 I = 0; I < 2; ++I)
	{
		if (!SolveLeg(Legs[I], HipsWorld.GetRotation(), Drop, Input.Forward, Next.Feet[I], Result.Legs[I])) return false;
	}
	Pose = Result;
	State = Next;
	return true;
}
}
