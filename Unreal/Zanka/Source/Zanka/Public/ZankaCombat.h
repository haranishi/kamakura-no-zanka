#pragma once

#include "CoreMinimal.h"
#include "Math/RandomStream.h"
#include "UObject/Object.h"
#include "ZankaCombat.generated.h"

class UZankaCombatSettings;

namespace ZankaCombat
{
enum class EState : uint8 { Idle, Windup, Attack, Recovery, Block, Stagger, Down, Pose };

struct FMove
{
	FName Name, Hit, Next, Return;
	float Rate = 1.f;
	int32 Damage = 0;
	float ChainFromS = 0.f, ChainToS = 0.f;
	// 構えから振りかぶる間も切先は速く動く。この時刻より前は当たりを取らない。
	float HitFromS = 0.f;
};

struct FChain
{
	bool bQueued = false;
	bool Queue(const FMove& Move, float ClipTime);
	FName Follow(const FMove& Move, float Before, float Now, bool bEnded) const;
	void Clear() { bQueued = false; }
};

struct FBlade
{
	FVector Root, Tip;
	static FBlade FromGrip(const FTransform& Grip);
	FBlade Interpolate(const FBlade& Other, double Alpha) const;
};

struct FSweep
{
	FBlade From, To;
	bool Touches(const FVector& Center, double HalfHeight, double Radius) const;
};

struct FSwing
{
	bool bLive = false;
	bool Speed(double CmS, double On, double Off);
	bool Mark(uint32 Id);
	void Sample(const FBlade& Blade, double Dt, double On, double Off, bool bArmed, TFunctionRef<void(const FSweep&)> Sweep);

private:
	TSet<uint32> Touched;
	FBlade LastFrame{}, LastSample{};
	TArray<FSweep, TInlineAllocator<4>> Pending;
	bool bPrimed = false;
	double Remainder = 0.;
	double UnarmedS = 0.;
};

bool InGuard(const FVector& Forward, const FVector& ToSource, float Arc);
bool Invulnerable(bool bRolling, float Seconds, float From, float To);
int32 Hurt(int32 Health, int32 Damage, bool bBlocked);

struct FToken
{
	bool Take(int32 Id);
	void Release(int32 Id) { if (Holder == Id) Holder = INDEX_NONE; }
	bool Owns(int32 Id) const { return Holder == Id; }
private:
	int32 Holder = INDEX_NONE;
};

enum class EPlan : uint8 { Wait, Approach, Circle, Ready, Windup, Strike, Retreat };

struct FBrain
{
	void Start(int32 Seed);
	void Rest();
	EPlan Decide(float Dt, float Distance, EState Body, FToken& Token, int32 Slot, const UZankaCombatSettings& S);
	EPlan Plan = EPlan::Wait;
	float Remaining = 0.f;
	float Side = 1.f;
	bool bDash = false;
	FRandomStream Random;
	float Reach(const UZankaCombatSettings& S) const;
	static FName ChooseMove(float Distance, const UZankaCombatSettings& S);
};
}

// 保存済みの操作設定が、技の追加や調整を隠さないようにする。
UCLASS(Config=Game)
class ZANKA_API UZankaCombatSettings : public UObject
{
	GENERATED_BODY()

public:
	static const UZankaCombatSettings& Get();
	TMap<FName, ZankaCombat::FMove> Moves;
	TMap<FName, FString> Clips;
	FString FoeMaterial;
	int32 PlayerHP = 150, FoeHP = 75, Seed = 1333;
	float BladeOn = 1500.f, BladeOff = 900.f, BladeRadiusCm = 6.f;
	float BlockArcDeg = 120.f, BlockPushCm = 18.f, BlockPoseS = .45f;
	float RollSafeFromS = .1f, RollSafeToS = .58f;
	float HitStopS = .06f, FlashS = .12f, RespawnS = 2.f, DisappearS = 4.f;
	float LockRangeCm = 1800.f, StandCm = 220.f, DashStandCm = 365.f, ThrustFromCm = 245.f;
	float ReadyS = .18f, WindupS = .35f;
	float FoeWalkCmS = 150.f, FoeRunCmS = 390.f, OrbitCmS = 115.f;
	float OrbitMinCm = 350.f, OrbitMaxCm = 450.f;

private:
	void Read();
	bool bLoaded = false;
};
