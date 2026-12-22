#pragma once

#include "CoreMinimal.h"
#include "UObject/Object.h"
#include "UObject/SoftObjectPtr.h"
#include "ZankaMotionMath.h"
#include "ZankaSettings.generated.h"

class AZankaCharacter;
class UAnimSequence;
class UMaterialInterface;
class USkeletalMesh;
class UStaticMesh;
class UBlendSpace;

namespace ZankaDefaults
{
	inline constexpr float MouseSensitivityDegPerCount = .10f;
	inline constexpr float PadLookDegS = 150.f;
	inline constexpr float HorizontalFovDeg = 80.f;
	// Web 版の 1200/1600 は 0.1 秒で止まり、姿勢が飛んで見えた。
	inline constexpr float AccelCmS2 = 700.f;
	inline constexpr float BrakeCmS2 = 640.f;
	inline constexpr float TurnBrakeCmS2 = 650.f;
	inline constexpr float RunTurnRateDegS = 240.f;
	// 動きの手触りの既定値を変えるたびに上げる。保存済みの設定のうち、旧い既定値のままの項目だけ新しい既定値へ移す
	// （保存値が優先されるため、そのままでは新しい手触りに切り替わらない）。
	inline constexpr int32 SettingsVersion = 4;
	inline constexpr float TurnRateDegS = 540.f;
	inline constexpr bool bInvertY = false;
	inline constexpr bool bCameraAutoRecenter = false;
	// 画質の段。0=標準・1=高（静止画向け・重い）・2=なめらか（内部の解像度を下げて動きを優先）。既定は 2（版 3 から）。
	inline constexpr int32 QualityTier = 2;
	inline constexpr float RenderBudgetPercent = 125.f;
}

UCLASS(Config=GameUserSettings)
class ZANKA_API UZankaSettings : public UObject
{
	GENERATED_BODY()

public:
	static UZankaSettings* Get();
	bool SelectBody(FName Name);
	// 保存済みの設定が旧い既定値のままなら、新しい既定値へ移す（利用者が変えた値は残す）。何度呼んでも同じ。
	// 移した（版が上がった）ときだけ true。
	bool MigrateSavedValues();
	void Apply(AZankaCharacter* Character);
	void SaveToDisk();

	UPROPERTY(Config) int32 Version = 0;
	// 走り・曲がりで体を傾ける量の倍率（0 で無効）。
	UPROPERTY(Config) float LeanScale = 1.f;
	// 体の組は DefaultGame.ini からまとめて選ぶ。以前の個人設定に残った動きを混ぜない。
	FName Body = NAME_None;
	UPROPERTY(Transient) TSoftObjectPtr<USkeletalMesh> DefaultBodyMesh;
	UPROPERTY(Transient) TSoftObjectPtr<UMaterialInterface> BodyMaterial;
	// 敵に着せる体と材質。体が空なら主人公と同じ形を使う。
	UPROPERTY(Transient) TSoftObjectPtr<USkeletalMesh> FoeBodyMesh;
	UPROPERTY(Transient) TSoftObjectPtr<UMaterialInterface> FoeBodyMaterial;
	UPROPERTY(Transient) float BodyScale = .92f;
	UPROPERTY(Transient) float BodyYawOffsetDeg = -90.f;
	UPROPERTY(Config) float CapsuleHalfHeightCm = 86.f;
	UPROPERTY(Config) float CrouchedHalfHeight = 55.f;
	UPROPERTY(Transient) TSoftObjectPtr<UBlendSpace> LocomotionBlendSpace;
	UPROPERTY(Config) float PlayRateScale = 1.f;
	// 歩き・走りの速さでの再生倍率の補正（足の滑りの実測から決める。1 なら補正なし）。動きの組ごとに違うので、体の設定から読む。
	UPROPERTY(Transient) float WalkStrideScale = 1.f;
	UPROPERTY(Transient) float RunStrideScale = 1.f;
	UPROPERTY(Transient) TSoftObjectPtr<UAnimSequence> CrouchIdle;
	UPROPERTY(Transient) TSoftObjectPtr<UAnimSequence> CrouchWalk;
	UPROPERTY(Transient) float CrouchPlayRate = 0.f;
	UPROPERTY(Transient) TSoftObjectPtr<UAnimSequence> RollDodge;
	UPROPERTY(Config) float RollDistanceCm = 320.f;
	UPROPERTY(Transient) float RollPlayRate = 1.f;
	// 元の動きで前進が止まる時刻。0 なら最後まで進む。
	UPROPERTY(Transient) float RollTravelS = 0.f;

	UPROPERTY(Transient) TSoftObjectPtr<UAnimSequence> SwordGuard;
	UPROPERTY(Transient) TSoftObjectPtr<UAnimSequence> SwordCutA;
	UPROPERTY(Transient) TSoftObjectPtr<UAnimSequence> SwordCutB;
	UPROPERTY(Transient) bool bKatanaRightHand = true;
	UPROPERTY(Transient) FVector KatanaHandOffsetCm = FVector::ZeroVector;
	UPROPERTY(Transient) FRotator KatanaHandRotation = FRotator::ZeroRotator;
	UPROPERTY(Config) TSoftObjectPtr<UStaticMesh> KatanaMesh;
	UPROPERTY(Config) float KatanaPalmForwardCm = 5.f;
	UPROPERTY(Config) float KatanaKashiraBackCm = 3.f;
	// 斬り終えてから構えを保つ秒数。長いと固まって見える。
	UPROPERTY(Config) float CombatLingerS = 1.6f;
	// 背骨の前への折れ（腰から頭の向きと真上の角度）がこの角を越えたぶんを戻す。斬りのあとのお辞儀のような折れを抑える。0 で無効。
	UPROPERTY(Config, meta=(ClampMin="0", ClampMax="90")) float BendLimitKneeDeg = 32.f;
	// 越えた分のうち、戻さずに残す割合。
	UPROPERTY(Config, meta=(ClampMin="0", ClampMax="1")) float BendLimitCompress = .3f;
	// 腰に差す鞘。口の中心（体の座標系・安静時・cm。前 X・右 Y・上 Z）と、水平から下へ傾ける角・体の外（左）へ振る角。
	UPROPERTY(Config) TSoftObjectPtr<UStaticMesh> SayaMesh;
	UPROPERTY(Transient) FVector SayaMouthCm = FVector(12.f, -17.f, 100.f);
	UPROPERTY(Config) float SayaDownDeg = 27.f;
	UPROPERTY(Config) float SayaOutDeg = 6.f;
	// 刀を鞘に納めたとき、刀の原点（柄頭）を口の面から手前へずらす距離（cm）。
	UPROPERTY(Config) float KatanaInSayaCm = 26.f;
	// 抜く・納める秒数。
	UPROPERTY(Config) float DrawS = .14f;
	UPROPERTY(Config) float SheatheS = .4f;

	UPROPERTY(Config) bool FootIk = true;
	UPROPERTY(Config) bool FootLock = true;
	UPROPERTY(Transient) float FootPlantSpeedCmS = 25.f;
	UPROPERTY(Config) float FootIkMaxPelvisDropCm = 35.f;
	UPROPERTY(Config) float FootIkMaxTiltDeg = 35.f;
	UPROPERTY(Config) float FootIkPelvisInterpSpeed = 12.f;

	UPROPERTY(Config) float WalkSpeedCm = 150.f;
	UPROPERTY(Config) float RunSpeedCm = ZankaDefaults::RunSpeedCm;
	UPROPERTY(Config) float CrouchSpeedCm = 90.f;
	UPROPERTY(Config) float RunStickThreshold = .9f;
	UPROPERTY(Config) float AccelCmS2 = ZankaDefaults::AccelCmS2;
	UPROPERTY(Config) float BrakeCmS2 = ZankaDefaults::BrakeCmS2;
	UPROPERTY(Config) float TurnBrakeCmS2 = ZankaDefaults::TurnBrakeCmS2;
	// 速いほど加速を弱める割合（0〜0.9）。最高速に近いほど、最後の伸びがゆるやかになる。
	UPROPERTY(Config) float AccelFalloff = .55f;
	// 向きを変える速さの立ち上がり（度/秒²）と、目標に近づくときのなだらかさ（秒。大きいほど手前から減速）。
	UPROPERTY(Config) float TurnAccelDegS2 = 4000.f;
	UPROPERTY(Config) float TurnEaseS = .06f;
	// 体の向きと進みたい向きが逆に近いとき、加速をここまで弱める（0〜1）。向きを変えきる前に走り出して、横滑りして見えるのを防ぐ。
	UPROPERTY(Config) float TurnAlignAccelMin = .15f;
	// この速さ（cm/s）以上で動いているあいだは、体を入力の向きでなく実際の進行方向へ向ける（逆向きの進みのまま後ろ向きに走るのを防ぐ）。
	UPROPERTY(Config) float FaceVelocityMinCmS = 40.f;
	UPROPERTY(Config) float GroundFriction = 8.f;
	UPROPERTY(Config) float BrakingFriction = 0.f;
	UPROPERTY(Config) float TurnRateDegS = ZankaDefaults::TurnRateDegS;
	UPROPERTY(Config) float RunTurnRateDegS = ZankaDefaults::RunTurnRateDegS;
	UPROPERTY(Config) float WalkableFloorAngle = 50.f;
	UPROPERTY(Config) float MaxStepHeight = 40.f;
	UPROPERTY(Config) float InteractRangeCm = 250.f;

	UPROPERTY(Config) float MouseSensitivityDegPerCount = ZankaDefaults::MouseSensitivityDegPerCount;
	UPROPERTY(Config) float PadLookDegS = ZankaDefaults::PadLookDegS;
	UPROPERTY(Config) float PadDeadZone = .15f;
	UPROPERTY(Config) float PadExpo = 1.6f;
	UPROPERTY(Config) bool bInvertY = ZankaDefaults::bInvertY;
	UPROPERTY(Config) float PitchMinDeg = -65.f;
	UPROPERTY(Config) float PitchMaxDeg = 50.f;
	UPROPERTY(Config) bool bCameraAutoRecenter = ZankaDefaults::bCameraAutoRecenter;
	UPROPERTY(Config) float RecenterDelayS = 1.5f;
	UPROPERTY(Config) float RecenterRateDegS = 45.f;
	UPROPERTY(Config, meta=(ClampMin="60", ClampMax="110")) float HorizontalFovDeg = ZankaDefaults::HorizontalFovDeg;
	UPROPERTY(Config) float CameraDistanceCm = 320.f;
	UPROPERTY(Config) FVector CameraShoulderOffsetCm = FVector(0, 35, 55);
	UPROPERTY(Config) float CameraLagSpeed = 14.f;
	// 走るほど画角を広げる量（度）。0 で無効。歩きでは小さく、走りで最大。速さの手応えを出す。
	UPROPERTY(Config, meta=(ClampMin="0", ClampMax="15")) float RunFovKickDeg = 5.f;
	UPROPERTY(Config) float CameraProbeRadiusCm = 14.f;
	// 動きのぼかし（映画のシャッターのぼかし）。毎秒 30 コマ前後でも動きがつながって見える。量 0 で無効、1 でシャッター全開。
	// 目標コマ率 30 は、実際の速さによらず同じぼけ幅にする（60fps でも同じ見え方）。上限は画面の幅に対する割合（％）。
	UPROPERTY(Config, meta=(ClampMin="0", ClampMax="1")) float MotionBlurAmount = 0.5f;
	UPROPERTY(Config, meta=(ClampMin="0", ClampMax="20")) float MotionBlurMaxPercent = 5.f;

	UPROPERTY(Config) FVector FallbackStartCm = FVector(0, 0, 200);
	UPROPERTY(Config) float FallLimitCm = 1500.f;
	UPROPERTY(Config) float WorldHalfExtentCm = 50000.f;

	// 画質。段 0=標準（歩いて遊ぶ）、1=高（静止画の撮影用・重い）。予算は標準の段の描画の画素数（％、100 で約 93 万画素＝1080p の 67%。既定の 125 は 1080p で約 75%）。
	UPROPERTY(Config) int32 QualityTier = ZankaDefaults::QualityTier;
	UPROPERTY(Config) float RenderBudgetPercent = ZankaDefaults::RenderBudgetPercent;
};
