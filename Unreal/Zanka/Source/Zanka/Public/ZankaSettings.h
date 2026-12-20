#pragma once

#include "CoreMinimal.h"
#include "UObject/Object.h"
#include "UObject/SoftObjectPtr.h"
#include "ZankaSettings.generated.h"

class AZankaCharacter;
class USkeletalMesh;
class UBlendSpace;

UCLASS(Config=GameUserSettings)
class ZANKA_API UZankaSettings : public UObject
{
	GENERATED_BODY()

public:
	static UZankaSettings* Get();
	void Apply(AZankaCharacter* Character);
	void SaveToDisk();

	UPROPERTY(Config) TSoftObjectPtr<USkeletalMesh> DefaultBodyMesh;
	UPROPERTY(Config) float BodyYawOffsetDeg = -90.f;
	UPROPERTY(Config) float CapsuleHalfHeightCm = 90.f;
	UPROPERTY(Config) float CrouchedHalfHeight = 55.f;
	UPROPERTY(Config) TSoftObjectPtr<UBlendSpace> LocomotionBlendSpace;
	UPROPERTY(Config) float PlayRateScale = 1.f;

	UPROPERTY(Config) float WalkSpeedCm = 150.f;
	UPROPERTY(Config) float RunSpeedCm = 380.f;
	UPROPERTY(Config) float CrouchSpeedCm = 90.f;
	UPROPERTY(Config) float RunStickThreshold = .9f;
	UPROPERTY(Config) float AccelCmS2 = 1200.f;
	UPROPERTY(Config) float BrakeCmS2 = 1600.f;
	UPROPERTY(Config) float TurnBrakeCmS2 = 900.f;
	UPROPERTY(Config) float GroundFriction = 8.f;
	UPROPERTY(Config) float BrakingFriction = 0.f;
	UPROPERTY(Config) float TurnRateDegS = 540.f;
	UPROPERTY(Config) float RunTurnRateDegS = 300.f;
	UPROPERTY(Config) float WalkableFloorAngle = 50.f;
	UPROPERTY(Config) float MaxStepHeight = 40.f;
	UPROPERTY(Config) float InteractRangeCm = 250.f;

	UPROPERTY(Config) float MouseSensitivityDegPerCount = .10f;
	UPROPERTY(Config) float PadLookDegS = 150.f;
	UPROPERTY(Config) float PadDeadZone = .15f;
	UPROPERTY(Config) float PadExpo = 1.6f;
	UPROPERTY(Config) bool bInvertY = false;
	UPROPERTY(Config) float PitchMinDeg = -65.f;
	UPROPERTY(Config) float PitchMaxDeg = 50.f;
	UPROPERTY(Config) bool bCameraAutoRecenter = false;
	UPROPERTY(Config) float RecenterDelayS = 1.5f;
	UPROPERTY(Config) float RecenterRateDegS = 45.f;
	UPROPERTY(Config, meta=(ClampMin="60", ClampMax="110")) float HorizontalFovDeg = 80.f;
	UPROPERTY(Config) float CameraDistanceCm = 320.f;
	UPROPERTY(Config) FVector CameraShoulderOffsetCm = FVector(0, 35, 55);
	UPROPERTY(Config) float CameraLagSpeed = 14.f;
	UPROPERTY(Config) float CameraProbeRadiusCm = 14.f;

	UPROPERTY(Config) FVector FallbackStartCm = FVector(0, 0, 200);
	UPROPERTY(Config) float FallLimitCm = 1500.f;
	UPROPERTY(Config) float WorldHalfExtentCm = 50000.f;
};
