#pragma once

namespace ZankaSword
{
struct FPoint
{
	double Phase;
	double Meters;
};

struct FClip
{
	const char* Name;
	double Seconds;
	double BlendIn;
	double BlendOut;
	double ContactPhase;
	double TravelTotalM;
	const FPoint* Curve;
	int Count;

	double ContactTime() const { return Seconds * ContactPhase; }
	double Recovery() const { return Seconds - BlendOut; }
	double DistanceCm(double Time) const;
	double SpeedCmS(double Time, double Dt) const;
};

const FClip& Clip(int Index);
bool CanAttack(bool bLocked, bool bGrounded, bool bRolling, bool bCanStand);

enum class EPress { Ignore, Buffer, Start };
struct FState
{
	int Cut = -1;
	double Time = 0.;
	double SinceEnd = 1.;
	double GuardLeft = 0.;
	bool bBuffered = false;
	bool bContact = false;
	bool bMovingOut = false;
	bool bFromGuard = false;

	bool Cutting() const { return Cut >= 0; }
	bool Guarding() const { return GuardLeft > 0.; }
	bool Recovering() const { return Cutting() && Time + 1.e-6 >= Clip(Cut).Recovery(); }
	bool UseGuardPose() const
	{
		return Guarding() || (Cutting() && !bMovingOut && (bFromGuard || Time >= Clip(Cut).BlendIn));
	}
	bool CanRoll() const { return !Cutting() || bContact; }
	bool MustCancel(bool bLocked, bool bGrounded) const { return bLocked || !bGrounded; }
	EPress Press();
	int Next() const;
	void Start(int Index);
	// 移動後に一度だけ呼ぶ。当たりをまたいだコマだけ true。
	bool Advance(double Dt, double Linger);
	void Cancel() { *this = FState{}; }

private:
	int Previous = -1;
};
}
