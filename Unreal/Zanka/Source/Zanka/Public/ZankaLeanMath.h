#pragma once

#include "CoreMinimal.h"
#include "ZankaMotionMath.h"

// 走り・加減速・曲がりで体を傾ける量の計算。骨や評価の仕組みには依存しない数式だけ。
// 角度の符号: Pitch は前へ倒す向きが正、Roll は右へ倒す向きが正、Twist/Lead は右を向く向きが正（UE の Yaw と同じ）。
struct ZANKA_API FZankaLeanTuning
{
	float RunSpeedCm = ZankaDefaults::RunSpeedCm;
	// 全速で前へ傾ける量。動きの素材がもともと持つ傾きに足す分。
	float SpeedLeanDeg = 11.f;
	// この加速（cm/s²）で、加速なら前へ・減速なら後ろへ傾ける量が最大になる。
	float AccelRefCmS2 = 650.f;
	float AccelLeanDeg = 7.f;
	// 曲がりの内側へ傾ける最大量。横向きの加速（速さ×角速度）がこの値のとき約 76% に達する。
	float BankDeg = 13.f;
	float BankRefCmS2 = 1000.f;
	// 向きを変える最中、上半身は腰より遅れて回る（遅れの秒数×角速度）。頭は逆に先行する。
	float TwistLagS = .040f;
	float TwistMaxDeg = 12.f;
	float HeadLeadS = .045f;
	float HeadLeadMaxDeg = 16.f;
};

struct ZANKA_API FZankaLean
{
	float PitchDeg = 0.f;
	float RollDeg = 0.f;
	float TwistDeg = 0.f;
	float LeadDeg = 0.f;
};

struct ZANKA_API FZankaLeanMath
{
	// SpeedCm: 水平の速さ。ForwardAccelCmS2: 進行方向の加速（減速は負）。YawRateDegS: 体の向きの角速度（右回りが正）。
	static FZankaLean Target(float SpeedCm, float ForwardAccelCmS2, float YawRateDegS, const FZankaLeanTuning& T);
	// 臨界減衰のなめらかな追従。目標を行き過ぎず、速度も連続する。SmoothTimeS が 0 以下なら目標へ即座に。
	static float SmoothDamp(float Current, float Target, float& Velocity, float SmoothTimeS, float Dt);
	// 体の前への折れ（腰から頭への向きと真上のなす角・度）が膝（KneeDeg）を越えたぶんのうち、背骨で戻す量（度）。
	// 越えた分の (1 - Compress) を戻す。膝のまわり（±8 度）はなめらかにつなぐ。KneeDeg が 0 以下なら 0。
	static float BendLimit(float BendDeg, float KneeDeg, float Compress);
	// 走りで広げる画角の分（度）。歩き程度（走りの 35%）以下は 0、走りの速さで最大、その間は滑らかに増える。
	static float FovKick(float SpeedCm, float RunSpeedCm, float MaxKickDeg);
};
