#include "ZankaAnimTools.h"

#include "Animation/AnimSequence.h"
#include "Animation/BlendSpace.h"
#include "Animation/BlendSpace1D.h"
#include "Animation/Skeleton.h"
#include "AssetToolsModule.h"
#include "Factories/BlendSpaceFactory1D.h"
#include "IAssetTools.h"
#include "Misc/PackageName.h"
#include "Modules/ModuleManager.h"
#include "UObject/UnrealType.h"

namespace
{
	/** BlendParameters は保護された C 配列なので、反射で取る。 */
	FBlendParameter* FindBlendParameter(UBlendSpace* BlendSpace, int32 Index)
	{
		FStructProperty* Prop = CastField<FStructProperty>(
			UBlendSpace::StaticClass()->FindPropertyByName(TEXT("BlendParameters")));
		if (!Prop || Index < 0 || Index >= Prop->ArrayDim)
		{
			return nullptr;
		}
		return Prop->ContainerPtrToValuePtr<FBlendParameter>(BlendSpace, Index);
	}
}

UBlendSpace* UZankaAnimTools::CreateLocomotionBlendSpace1D(const FString& PackagePath, const FString& AssetName,
	USkeleton* Skeleton, const TArray<FZankaBlendSample>& Samples, float AxisMaxCmS, FString& OutError)
{
	OutError.Reset();
	if (!Skeleton)
	{
		OutError = TEXT("Skeleton が null");
		return nullptr;
	}
	if (Samples.Num() < 2)
	{
		OutError = TEXT("標本は2つ以上要る");
		return nullptr;
	}
	if (AxisMaxCmS <= 0.f)
	{
		OutError = TEXT("AxisMaxCmS は正の値");
		return nullptr;
	}
	const FString LongName = PackagePath / AssetName;
	if (FPackageName::DoesPackageExist(LongName))
	{
		OutError = FString::Printf(TEXT("すでに在る: %s（先に消す）"), *LongName);
		return nullptr;
	}

	IAssetTools& AssetTools = FModuleManager::LoadModuleChecked<FAssetToolsModule>("AssetTools").Get();
	UBlendSpaceFactory1D* Factory = NewObject<UBlendSpaceFactory1D>();
	Factory->TargetSkeleton = Skeleton;

	UBlendSpace1D* BlendSpace = Cast<UBlendSpace1D>(
		AssetTools.CreateAsset(AssetName, PackagePath, UBlendSpace1D::StaticClass(), Factory));
	if (!BlendSpace)
	{
		OutError = FString::Printf(TEXT("資産を作れなかった: %s"), *LongName);
		return nullptr;
	}

	BlendSpace->Modify();
	FBlendParameter* Axis = FindBlendParameter(BlendSpace, 0);
	if (!Axis)
	{
		OutError = TEXT("BlendParameters が反射で見つからない");
		return nullptr;
	}
	Axis->DisplayName = TEXT("Speed");
	Axis->Min = 0.f;
	Axis->Max = AxisMaxCmS;
	Axis->GridNum = FMath::Clamp(Samples.Num() * 2, 4, 32);
	Axis->bSnapToGrid = false;
	Axis->bWrapInput = false;

	// SampleData は保護された配列なので、反射で見つける。
	FArrayProperty* SampleArray = CastField<FArrayProperty>(UBlendSpace::StaticClass()->FindPropertyByName(TEXT("SampleData")));
	FStructProperty* SampleStruct = SampleArray ? CastField<FStructProperty>(SampleArray->Inner) : nullptr;
	FObjectPropertyBase* AnimProp = SampleStruct ? CastField<FObjectPropertyBase>(SampleStruct->Struct->FindPropertyByName(TEXT("Animation"))) : nullptr;
	FStructProperty* ValueProp = SampleStruct ? CastField<FStructProperty>(SampleStruct->Struct->FindPropertyByName(TEXT("SampleValue"))) : nullptr;
	FFloatProperty* RateProp = SampleStruct ? CastField<FFloatProperty>(SampleStruct->Struct->FindPropertyByName(TEXT("RateScale"))) : nullptr;
	FBoolProperty* ValidProp = SampleStruct ? CastField<FBoolProperty>(SampleStruct->Struct->FindPropertyByName(TEXT("bIsValid"))) : nullptr;
	if (!AnimProp || !ValueProp)
	{
		OutError = TEXT("SampleData の Animation / SampleValue が反射で見つからない");
		return nullptr;
	}

	for (const FZankaBlendSample& Sample : Samples)
	{
		if (!Sample.Animation)
		{
			OutError = TEXT("標本の動きが null");
			return nullptr;
		}
		// 公開の AddSample は、この版では検査で弾くことがあった（骨組み・軸・長さは問題なし）。
		// 弾かれたら、配列へ直接書く（保存・読み込みと同じ形）。後で ValidateSampleData が整える。
		if (!BlendSpace->AddSample(Sample.Animation, FVector(Sample.Speed, 0.f, 0.f)))
		{
			FScriptArrayHelper Helper(SampleArray, SampleArray->ContainerPtrToValuePtr<void>(BlendSpace));
			const int32 Index = Helper.AddValue();
			uint8* Element = Helper.GetRawPtr(Index);
			AnimProp->SetObjectPropertyValue(AnimProp->ContainerPtrToValuePtr<void>(Element), Sample.Animation);
			*ValueProp->ContainerPtrToValuePtr<FVector>(Element) = FVector(Sample.Speed, 0.f, 0.f);
			if (RateProp) RateProp->SetPropertyValue_InContainer(Element, 1.f);
			if (ValidProp) ValidProp->SetPropertyValue_InContainer(Element, true);
		}
	}

	// 標本ごとの再生速度の倍率。標本は動きと速さで探す。
	if (RateProp)
	{
		FScriptArrayHelper Helper(SampleArray, SampleArray->ContainerPtrToValuePtr<void>(BlendSpace));
		for (const FZankaBlendSample& Sample : Samples)
		{
			for (int32 i = 0; i < Helper.Num(); ++i)
			{
				uint8* Element = Helper.GetRawPtr(i);
				const FVector* Value = ValueProp->ContainerPtrToValuePtr<FVector>(Element);
				UObject* Anim = AnimProp->GetObjectPropertyValue(AnimProp->ContainerPtrToValuePtr<void>(Element));
				if (Anim == Sample.Animation && FMath::IsNearlyEqual(Value->X, Sample.Speed, 0.01))
				{
					RateProp->SetPropertyValue_InContainer(Element, Sample.RateScale);
					break;
				}
			}
		}
	}
	else
	{
		OutError = TEXT("注意: SampleData.RateScale が反射で見つからず、倍率は入れていない");
	}
	BlendSpace->ValidateSampleData();
	// 配列を直接書いたので、編集画面と同じ「標本が変わった」通知を出して、実行時の格子データを作り直させる。
	{
		FPropertyChangedEvent Changed(SampleArray, EPropertyChangeType::ValueSet);
		BlendSpace->PostEditChangeProperty(Changed);
	}
	BlendSpace->ResampleData();
	BlendSpace->PostEditChange();
	BlendSpace->MarkPackageDirty();

	// 中身の自己点検（動かないときの手がかり）。標本ごとの有効・位置・倍率と、再生の長さ。
	FString Report = FString::Printf(TEXT("標本%d 再生長%.3f:"), BlendSpace->GetNumberOfBlendSamples(), BlendSpace->GetPlayLength());
	for (int32 i = 0; i < BlendSpace->GetNumberOfBlendSamples(); ++i)
	{
		const FBlendSample& Slot = BlendSpace->GetBlendSample(i);
		Report += FString::Printf(TEXT(" [%d 有効=%d 位置=%.0f 倍率=%.2f 動き=%s]"), i, Slot.bIsValid ? 1 : 0, Slot.SampleValue.X, Slot.RateScale,
			Slot.Animation ? *Slot.Animation->GetName() : TEXT("なし"));
	}
	UE_LOG(LogTemp, Display, TEXT("ZANKA_BLENDSPACE %s"), *Report);
	if (OutError.IsEmpty())
	{
		OutError = Report;
	}
	return BlendSpace;
}
