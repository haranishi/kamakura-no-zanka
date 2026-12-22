#include "ZankaWorlds.h"

#include "Zanka.h"
#include "ZankaUi.h"
#include "Engine/GameInstance.h"
#include "Engine/World.h"
#include "Kismet/GameplayStatics.h"
#include "Materials/MaterialParameterCollection.h"
#include "Materials/MaterialParameterCollectionInstance.h"
#include "Misc/PackageName.h"

namespace ZankaWorlds
{
	static int32 LastPlace = 0;

	static FString Path(int32 Index)
	{
		return FString(TEXT("/Game/Zanka/Maps/")) + All()[Index].Level;
	}

	TConstArrayView<FZankaPlace> All()
	{
		// 名前は Web 版の通しの章と地名。
		static const FZankaPlace Places[] = {
			{TEXT("Kamakura_Escape"), TEXT("序幕　鎌倉")},
			{TEXT("Valley"), TEXT("第一章　隠れ谷")},
			{TEXT("Suwa"), TEXT("第二章　諏訪")},
			{TEXT("Toge"), TEXT("峠の宿営")},
			{TEXT("Onakage"), TEXT("第三章　女影原")},
			{TEXT("Kotesashi"), TEXT("第三章　小手指原")},
			{TEXT("Fuchu"), TEXT("第四章　府中")},
			{TEXT("Idesawa"), TEXT("第四章　井出沢")},
			{TEXT("Kamakura_Return"), TEXT("第五章　鎌倉")}};
		return Places;
	}

	int32 Find(const FString& MapName)
	{
		const FString Level = UWorld::RemovePIEPrefix(MapName);
		return All().IndexOfByPredicate([&Level](const FZankaPlace& Place) { return Level == Place.Level; });
	}

	TArray<int32> Installed()
	{
		TArray<int32> Out;
		for (int32 I = 0; I < All().Num(); ++I)
			if (FPackageName::DoesPackageExist(Path(I))) Out.Add(I);
		return Out;
	}

	void Travel(UWorld* World, int32 Index)
	{
		if (World && All().IsValidIndex(Index)) UGameplayStatics::OpenLevel(World, FName(*Path(Index)));
	}

	int32 Last()
	{
		return LastPlace;
	}

	void Enter(UWorld* World)
	{
		const int32 Index = Find(World->GetMapName());
		if (Index == INDEX_NONE) return;
		LastPlace = Index;
		// 草と壁の材質は、序幕の地形の画像を親に焼いてある。切らないと、ほかの地図に序幕の道の形が浮く。
		auto* Values = LoadObject<UMaterialParameterCollection>(nullptr, TEXT("/Game/Zanka/Materials/MPC_ZankaMap.MPC_ZankaMap"),
			nullptr, LOAD_NoWarn | LOAD_Quiet);
		auto* Instance = Values ? World->GetParameterCollectionInstance(Values) : nullptr;
		const bool bSet = Instance && Instance->SetScalarParameterValue(TEXT("Prologue"), Index ? 0.f : 1.f);
		if (Index && !bSet) UE_LOG(LogZanka, Warning, TEXT("地図に合わせて材質を切り替えられません"));
		UE_LOG(LogZanka, Display, TEXT("ZANKA_WORLD level=%s prologue=%d set=%d"), All()[Index].Level, Index == 0, bSet);
		if (!Index) return;
		// 物語の無い地図では、目的の場所に地名を出しておく。
		if (auto* Ui = World->GetGameInstance() ? World->GetGameInstance()->GetSubsystem<UZankaUi>() : nullptr)
			Ui->SetObjective(FText::FromString(All()[Index].Name));
	}
}
