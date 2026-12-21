#include "ZankaSettings.h"

#include "Zanka.h"
#include "ZankaCharacter.h"
#include "ZankaPlayerController.h"
#include "Animation/AnimSequence.h"
#include "Animation/BlendSpace.h"
#include "Engine/SkeletalMesh.h"
#include "Engine/StaticMesh.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "HAL/IConsoleManager.h"
#include "Materials/MaterialInterface.h"
#include "Misc/ConfigCacheIni.h"
#include "Misc/PackageName.h"
#include "UObject/UnrealType.h"

UZankaSettings* UZankaSettings::Get()
{
	UZankaSettings* Settings = GetMutableDefault<UZankaSettings>();
	if (Settings->Body.IsNone())
	{
		FString Name;
		GConfig->GetString(TEXT("Zanka.Body"), TEXT("Body"), Name, GGameIni);
		if (!Settings->SelectBody(FName(*Name))) Settings->SelectBody(TEXT("manny"));
	}
	return Settings;
}

bool UZankaSettings::SelectBody(FName Name)
{
	if (Name != TEXT("manny") && Name != TEXT("hero")) return false;
	const TCHAR* Section = Name == TEXT("manny") ? TEXT("Zanka.Body.manny") : TEXT("Zanka.Body.hero");
	const auto Path = [Section](const TCHAR* Key)
	{
		FString Value;
		GConfig->GetString(Section, Key, Value, GGameIni);
		return Value.IsEmpty() ? FSoftObjectPath() : FSoftObjectPath(Value);
	};
	const auto Number = [Section](const TCHAR* Key, float Fallback, bool bAllowZero = false)
	{
		FString Text;
		if (!GConfig->GetString(Section, Key, Text, GGameIni)) return Fallback;
		float Value = 0.f;
		if (LexTryParseString(Value, *Text) && FMath::IsFinite(Value) && (Value > 0.f || (bAllowZero && Value == 0.f)))
			return Value;
		UE_LOG(LogZanka, Error, TEXT("[%s] %s が不正なため、既定値 %g に戻します"), Section, Key, Fallback);
		return Fallback;
	};
	const auto OptionalNumber = [Section](const TCHAR* Key, float Fallback)
	{
		float Value;
		return GConfig->GetFloat(Section, Key, Value, GGameIni) && FMath::IsFinite(Value) ? Value : Fallback;
	};
	Body = Name;
	DefaultBodyMesh = TSoftObjectPtr<USkeletalMesh>(Path(TEXT("DefaultBodyMesh")));
	BodyMaterial = TSoftObjectPtr<UMaterialInterface>(Path(TEXT("BodyMaterial")));
	BodyScale = OptionalNumber(TEXT("BodyScale"), 1.f);
	BodyYawOffsetDeg = OptionalNumber(TEXT("BodyYawOffsetDeg"), 0.f);
	LocomotionBlendSpace = TSoftObjectPtr<UBlendSpace>(Path(TEXT("LocomotionBlendSpace")));
	CrouchIdle = TSoftObjectPtr<UAnimSequence>(Path(TEXT("CrouchIdle")));
	CrouchWalk = TSoftObjectPtr<UAnimSequence>(Path(TEXT("CrouchWalk")));
	CrouchPlayRate = Number(TEXT("CrouchPlayRate"), 0.f, true);
	WalkStrideScale = Number(TEXT("WalkStrideScale"), 1.f);
	RunStrideScale = Number(TEXT("RunStrideScale"), 1.f);
	FootPlantSpeedCmS = Number(TEXT("FootPlantSpeedCmS"), 25.f);
	RollDodge = TSoftObjectPtr<UAnimSequence>(Path(TEXT("RollDodge")));
	RollPlayRate = OptionalNumber(TEXT("RollPlayRate"), 1.f);
	RollTravelS = OptionalNumber(TEXT("RollTravelS"), 0.f);
	SwordGuard = TSoftObjectPtr<UAnimSequence>(Path(TEXT("SwordGuard")));
	SwordCutA = TSoftObjectPtr<UAnimSequence>(Path(TEXT("SwordCutA")));
	SwordCutB = TSoftObjectPtr<UAnimSequence>(Path(TEXT("SwordCutB")));
	bKatanaRightHand = false;
	KatanaHandOffsetCm = FVector::ZeroVector;
	KatanaHandRotation = FRotator::ZeroRotator;
	SayaMouthCm = FVector(12, -17, 100);
	GConfig->GetBool(Section, TEXT("bKatanaRightHand"), bKatanaRightHand, GGameIni);
	GConfig->GetVector(Section, TEXT("KatanaHandOffsetCm"), KatanaHandOffsetCm, GGameIni);
	GConfig->GetRotator(Section, TEXT("KatanaHandRotation"), KatanaHandRotation, GGameIni);
	GConfig->GetVector(Section, TEXT("SayaMouthCm"), SayaMouthCm, GGameIni);
	return true;
}

bool UZankaSettings::MigrateSavedValues()
{
	if (Version >= ZankaDefaults::SettingsVersion) return false;
	const auto Move = [](float& Value, float OldDefault, float NewDefault)
	{
		if (FMath::IsNearlyEqual(Value, OldDefault)) Value = NewDefault;
	};
	if (Version < 2)
	{
		// 版 2: 歩き出し・止まり・曲がりをゆるやかにした（旧: 1200 / 1600 / 900 / 300）。
		Move(AccelCmS2, 1200.f, ZankaDefaults::AccelCmS2);
		Move(BrakeCmS2, 1600.f, ZankaDefaults::BrakeCmS2);
		Move(TurnBrakeCmS2, 900.f, ZankaDefaults::TurnBrakeCmS2);
		Move(RunTurnRateDegS, 300.f, ZankaDefaults::RunTurnRateDegS);
	}
	if (Version < 3)
	{
		// 版 3: 既定の画質を「標準」から「なめらか」へ。保存されていた「標準」だけ移す（「高」を選んでいた場合はそのまま）。
		if (QualityTier == 0) QualityTier = ZankaDefaults::QualityTier;
	}
	if (Version < 4) Move(RunSpeedCm, 380.f, ZankaDefaults::RunSpeedCm);
	Version = ZankaDefaults::SettingsVersion;
	return true;
}

void UZankaSettings::Apply(AZankaCharacter* Character)
{
	// 版が上がったら保存し、次の起動で同じ移しを繰り返さない。
	if (MigrateSavedValues()) SaveToDisk();
	HorizontalFovDeg = FMath::Clamp(HorizontalFovDeg, 60.f, 110.f);
	RunFovKickDeg = FMath::Clamp(RunFovKickDeg, 0.f, 15.f);
	MotionBlurAmount = FMath::Clamp(MotionBlurAmount, 0.f, 1.f);
	MotionBlurMaxPercent = FMath::Clamp(MotionBlurMaxPercent, 0.f, 20.f);
	// 折れの上限は、やわらげの幅（8°）より小さい値では直立でも反ってしまうので、0（無効）か 10° 以上にする。
	BendLimitKneeDeg = BendLimitKneeDeg < 10.f ? 0.f : FMath::Min(BendLimitKneeDeg, 90.f);
	QualityTier = FMath::Clamp(QualityTier, 0, 2);
	SayaDownDeg = FMath::Clamp(SayaDownDeg, -80.f, 80.f);
	SayaOutDeg = FMath::Clamp(SayaOutDeg, -80.f, 80.f);
	BendLimitCompress = FMath::Clamp(BendLimitCompress, 0.f, 1.f);
	DrawS = FMath::Max(DrawS, .04f);
	SheatheS = FMath::Max(SheatheS, .04f);
	PitchMinDeg = FMath::Clamp(PitchMinDeg, -89.f, 89.f);
	PitchMaxDeg = FMath::Clamp(PitchMaxDeg, PitchMinDeg, 89.f);
	RunStickThreshold = FMath::Clamp(RunStickThreshold, 0.f, 1.f);
	AccelFalloff = FMath::Clamp(AccelFalloff, 0.f, .9f);
	TurnAccelDegS2 = FMath::Max(TurnAccelDegS2, 60.f);
	TurnEaseS = FMath::Max(TurnEaseS, .01f);
	TurnAlignAccelMin = FMath::Clamp(TurnAlignAccelMin, 0.f, 1.f);
	FaceVelocityMinCmS = FMath::Max(FaceVelocityMinCmS, 1.f);
	PadDeadZone = FMath::Clamp(PadDeadZone, 0.f, .99f);
	PadExpo = FMath::Max(PadExpo, .01f);
	WalkableFloorAngle = FMath::Clamp(WalkableFloorAngle, 0.f, 89.f);
	// 固定を始める速さが解除の速さを超えると、同じ速さで固定と解除を繰り返す。
	FootPlantSpeedCmS = FMath::Clamp(FootPlantSpeedCmS, 0.f, 60.f);
	FootIkMaxPelvisDropCm = FMath::Clamp(FootIkMaxPelvisDropCm, 0.f, 60.f);
	FootIkMaxTiltDeg = FMath::Clamp(FootIkMaxTiltDeg, 0.f, 60.f);
	FootIkPelvisInterpSpeed = FMath::Clamp(FootIkPelvisInterpSpeed, 0.f, 100.f);
	CapsuleHalfHeightCm = FMath::Max(CapsuleHalfHeightCm, 34.f);
	BodyScale = FMath::Max(BodyScale, .01f);
	FallLimitCm = FMath::Max(FallLimitCm, 1.f);
	WorldHalfExtentCm = FMath::Max(WorldHalfExtentCm, 1.f);
	CameraProbeRadiusCm = FMath::Max(CameraProbeRadiusCm, 1.f);
	if (Character)
	{
		Character->ApplyTuning();
		if (auto* PC = Cast<AZankaPlayerController>(Character->GetController()))
		{
			PC->ApplyPitchLimits();
		}
	}
}

void UZankaSettings::SaveToDisk()
{
	SaveConfig();
}

namespace ZankaConfig
{
	static bool SetValue(UZankaSettings* Settings, FProperty* Property, const FString& Value)
	{
		if (!Property || !Property->HasAnyPropertyFlags(CPF_Config | CPF_Transient)) return false;
		if (auto* Number = CastField<FFloatProperty>(Property))
		{
			float Parsed = 0.f;
			if (!Value.IsNumeric() || !LexTryParseString(Parsed, *Value) || !FMath::IsFinite(Parsed)) return false;
			const FName Key = Property->GetFName();
			if (Parsed < 0.f && Key != TEXT("BodyYawOffsetDeg") && Key != TEXT("PitchMinDeg") && Key != TEXT("PitchMaxDeg"))
			{
				return false;
			}
			Number->SetPropertyValue_InContainer(Settings, Parsed);
			return true;
		}
		if (auto* Flag = CastField<FBoolProperty>(Property))
		{
			const bool bTrue = Value == TEXT("1") || Value.Equals(TEXT("true"), ESearchCase::IgnoreCase);
			if (!bTrue && Value != TEXT("0") && !Value.Equals(TEXT("false"), ESearchCase::IgnoreCase)) return false;
			Flag->SetPropertyValue_InContainer(Settings, bTrue);
			return true;
		}
		if (auto* Struct = CastField<FStructProperty>(Property))
		{
			if (Struct->Struct != TBaseStructure<FVector>::Get()) return false;
			FVector Point;
			if (!Point.InitFromString(Value))
			{
				TArray<FString> Parts;
				Value.ParseIntoArray(Parts, TEXT(","), false);
				if (Parts.Num() != 3 || !Parts[0].IsNumeric() || !Parts[1].IsNumeric() || !Parts[2].IsNumeric()) return false;
				Point = FVector(FCString::Atod(*Parts[0]), FCString::Atod(*Parts[1]), FCString::Atod(*Parts[2]));
			}
			if (Point.ContainsNaN()) return false;
			*Struct->ContainerPtrToValuePtr<FVector>(Settings) = Point;
			return true;
		}
		if (!Value.Equals(TEXT("None"), ESearchCase::IgnoreCase) && !FPackageName::IsValidObjectPath(Value, nullptr)) return false;
		const FSoftObjectPath Path = Value.Equals(TEXT("None"), ESearchCase::IgnoreCase) ? FSoftObjectPath() : FSoftObjectPath(Value);
		if (Property->GetFName() == TEXT("DefaultBodyMesh"))
		{
			Settings->DefaultBodyMesh = TSoftObjectPtr<USkeletalMesh>(Path);
			return true;
		}
		if (Property->GetFName() == TEXT("LocomotionBlendSpace"))
		{
			Settings->LocomotionBlendSpace = TSoftObjectPtr<UBlendSpace>(Path);
			return true;
		}
		if (Property->GetFName() == TEXT("BodyMaterial"))
		{
			Settings->BodyMaterial = TSoftObjectPtr<UMaterialInterface>(Path);
			return true;
		}
		if (Property->GetFName() == TEXT("KatanaMesh"))
		{
			Settings->KatanaMesh = TSoftObjectPtr<UStaticMesh>(Path);
			return true;
		}
		const FName Key = Property->GetFName();
		if (Key == TEXT("CrouchIdle") || Key == TEXT("CrouchWalk") || Key == TEXT("RollDodge") || Key == TEXT("SwordGuard")
			|| Key == TEXT("SwordCutA") || Key == TEXT("SwordCutB"))
		{
			*Property->ContainerPtrToValuePtr<TSoftObjectPtr<UAnimSequence>>(Settings) = TSoftObjectPtr<UAnimSequence>(Path);
			return true;
		}
		return false;
	}

	static void Set(const TArray<FString>& Args, UWorld* World)
	{
		UZankaSettings* Settings = UZankaSettings::Get();
		if (Args.Num() < 2 || !SetValue(Settings, FindFProperty<FProperty>(Settings->GetClass(), FName(*Args[0])),
			FString::Join(Args, TEXT(" ")).RightChop(Args[0].Len() + 1)))
		{
			UE_LOG(LogZanka, Warning, TEXT("zanka.set <name> <number|true|false|x,y,z|asset|None>"));
			return;
		}
		Settings->Apply(nullptr);
		if (!World) return;
		for (TActorIterator<AZankaCharacter> It(World); It; ++It) Settings->Apply(*It);
	}

	static void Dump()
	{
		UZankaSettings* Settings = UZankaSettings::Get();
		UE_LOG(LogZanka, Display, TEXT("Body = %s"), *Settings->Body.ToString());
		for (TFieldIterator<FProperty> It(Settings->GetClass()); It; ++It)
		{
			if (!It->HasAnyPropertyFlags(CPF_Config | CPF_Transient)) continue;
			FString Value;
			It->ExportTextItem_Direct(Value, It->ContainerPtrToValuePtr<void>(Settings), nullptr, Settings, PPF_None, nullptr);
			UE_LOG(LogZanka, Display, TEXT("%s = %s"), *It->GetName(), *Value);
		}
	}

	static FAutoConsoleCommandWithWorldAndArgs SetCommand(TEXT("zanka.set"), TEXT("Set a session value"),
		FConsoleCommandWithWorldAndArgsDelegate::CreateStatic(&Set));
	static FAutoConsoleCommand SaveCommand(TEXT("zanka.save"), TEXT("Save current settings"),
		FConsoleCommandDelegate::CreateLambda([] { UZankaSettings::Get()->SaveToDisk(); }));
	static FAutoConsoleCommand DumpCommand(TEXT("zanka.settings.dump"), TEXT("List current settings"),
		FConsoleCommandDelegate::CreateStatic(&Dump));
}
