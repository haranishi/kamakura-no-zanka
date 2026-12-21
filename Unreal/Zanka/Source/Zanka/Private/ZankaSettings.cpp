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
#include "Misc/PackageName.h"
#include "UObject/UnrealType.h"

UZankaSettings* UZankaSettings::Get()
{
	return GetMutableDefault<UZankaSettings>();
}

void UZankaSettings::Apply(AZankaCharacter* Character)
{
	HorizontalFovDeg = FMath::Clamp(HorizontalFovDeg, 60.f, 110.f);
	PitchMinDeg = FMath::Clamp(PitchMinDeg, -89.f, 89.f);
	PitchMaxDeg = FMath::Clamp(PitchMaxDeg, PitchMinDeg, 89.f);
	RunStickThreshold = FMath::Clamp(RunStickThreshold, 0.f, 1.f);
	PadDeadZone = FMath::Clamp(PadDeadZone, 0.f, .99f);
	PadExpo = FMath::Max(PadExpo, .01f);
	WalkableFloorAngle = FMath::Clamp(WalkableFloorAngle, 0.f, 89.f);
	// 固定を始める速さが解除の速さを超えると、同じ速さで固定と解除を繰り返す。
	FootPlantSpeedCmS = FMath::Clamp(FootPlantSpeedCmS, 0.f, 60.f);
	FootIkMaxPelvisDropCm = FMath::Clamp(FootIkMaxPelvisDropCm, 0.f, 60.f);
	FootIkMaxTiltDeg = FMath::Clamp(FootIkMaxTiltDeg, 0.f, 60.f);
	FootIkPelvisInterpSpeed = FMath::Clamp(FootIkPelvisInterpSpeed, 0.f, 100.f);
	CapsuleHalfHeightCm = FMath::Max(CapsuleHalfHeightCm, 34.f);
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
		if (!Property || !Property->HasAnyPropertyFlags(CPF_Config)) return false;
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
		if (Property->GetFName() == TEXT("KatanaMesh"))
		{
			Settings->KatanaMesh = TSoftObjectPtr<UStaticMesh>(Path);
			return true;
		}
		const FName Key = Property->GetFName();
		if (Key == TEXT("CrouchWalk") || Key == TEXT("RollDodge") || Key == TEXT("SwordGuard")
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
		for (TFieldIterator<FProperty> It(Settings->GetClass()); It; ++It)
		{
			if (!It->HasAnyPropertyFlags(CPF_Config)) continue;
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
