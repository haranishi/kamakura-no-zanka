#include "ZankaSwordMath.h"

namespace ZankaSword
{
#include "ZankaSwordTable.inl"

const FClip& Clip(int Index)
{
	return Cuts[Index];
}

double FClip::DistanceCm(double Time) const
{
	if (Time <= 0.) return 0.;
	const double Phase = Time / Seconds;
	for (int I = 1; I < Count; ++I)
	{
		const FPoint& A = Curve[I - 1];
		const FPoint& B = Curve[I];
		if (Phase > B.Phase) continue;
		const double T = (Phase - A.Phase) / (B.Phase - A.Phase);
		return 100. * (A.Meters + T * (B.Meters - A.Meters));
	}
	return 100. * TravelTotalM;
}

double FClip::SpeedCmS(double Time, double Dt) const
{
	// 低いフレームレートで複数の標本をまたいでも、進む距離は同じ。
	return Dt > 0. ? (DistanceCm(Time + Dt) - DistanceCm(Time)) / Dt : 0.;
}

bool CanAttack(bool bLocked, bool bGrounded, bool bRolling, bool bCanStand)
{
	return !bLocked && bGrounded && !bRolling && bCanStand;
}

EPress FState::Press()
{
	if (!Cutting()) return EPress::Start;
	if (!bContact || bBuffered) return EPress::Ignore;
	if (Recovering()) return EPress::Start;
	bBuffered = true;
	return EPress::Buffer;
}

int FState::Next() const
{
	if (Cutting()) return 1 - Cut;
	return SinceEnd <= .4 + 1.e-6 && Previous == 0 ? 1 : 0;
}

void FState::Start(int Index)
{
	// 構えや前の斬りからつなぐときは、混ぜ始めに通常の立ち姿を挟まない。
	const bool bReady = UseGuardPose();
	Cancel();
	Cut = Index;
	bFromGuard = bReady;
}

bool FState::Advance(double Dt, double Linger)
{
	if (!(Dt > 0.)) return false;
	if (!Cutting())
	{
		SinceEnd += Dt;
		GuardLeft = GuardLeft > Dt ? GuardLeft - Dt : 0.;
		return false;
	}
	Time += Dt;
	const FClip& Current = Clip(Cut);
	const bool bHit = !bContact && Time >= Current.ContactTime();
	bContact |= bHit;
	if (!bBuffered && Time + 1.e-6 >= Current.Seconds)
	{
		SinceEnd = Time > Current.Seconds ? Time - Current.Seconds : 0.;
		GuardLeft = !bMovingOut && Linger > SinceEnd ? Linger - SinceEnd : 0.;
		Previous = Cut;
		Cut = -1;
	}
	return bHit;
}
}
