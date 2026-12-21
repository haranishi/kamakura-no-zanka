// 検証用: 家・寺・木の当たり判定が効いているかを、歩く人と同じ形のカプセルを滑らせて確かめる。
// 使い方: zanka.collide.test <probes.json>
//   probes.json = {"probes":[{"name":"tree_12","x":北cm,"y":東cm,"z":地面cm,"tag":"Zanka:collision"}, ...]}
//   各点の 600cm 南から、点の中心へカプセルを滑らせる。名前つきの当たり（タグが合う物）が返れば 1 つ「効いている」と数える。
// 結果: ログの ZANKA_COLLIDE（1 点ごと）と ZANKA_COLLIDE_RESULT（効いた数/全体）。
#include "Zanka.h"
#include "Dom/JsonObject.h"
#include "Engine/Engine.h"
#include "Engine/World.h"
#include "GameFramework/Actor.h"
#include "GameFramework/PlayerController.h"
#include "HAL/IConsoleManager.h"
#include "Misc/FileHelper.h"
#include "Serialization/JsonReader.h"
#include "Serialization/JsonSerializer.h"

static void RunCollideProbe(const FString& File, UWorld* World)
{
	FString Text;
	TSharedPtr<FJsonObject> Root;
	if (!FFileHelper::LoadFileToString(Text, *File) || !FJsonSerializer::Deserialize(TJsonReaderFactory<>::Create(Text), Root) || !Root.IsValid())
	{
		UE_LOG(LogZanka, Warning, TEXT("ZANKA_COLLIDE_RESULT error=cannot read %s"), *File);
		return;
	}
	const TArray<TSharedPtr<FJsonValue>>* Probes = nullptr;
	if (!Root->TryGetArrayField(TEXT("probes"), Probes))
	{
		UE_LOG(LogZanka, Warning, TEXT("ZANKA_COLLIDE_RESULT error=no probes"));
		return;
	}
	const FCollisionShape Capsule = FCollisionShape::MakeCapsule(34.f, 90.f);
	constexpr double ApproachCm = 600.0;
	int32 Blocked = 0;
	int32 Total = 0;
	for (const TSharedPtr<FJsonValue>& Value : *Probes)
	{
		const TSharedPtr<FJsonObject> P = Value->AsObject();
		if (!P.IsValid()) continue;
		const FString Name = P->GetStringField(TEXT("name"));
		const FString Tag = P->GetStringField(TEXT("tag"));
		const FVector Target(P->GetNumberField(TEXT("x")), P->GetNumberField(TEXT("y")), P->GetNumberField(TEXT("z")) + 160.0);
		const FVector Start = Target - FVector(ApproachCm, 0.0, 0.0);
		FHitResult Hit;
		const bool bHit = World->SweepSingleByChannel(Hit, Start, Target, FQuat::Identity, ECC_Pawn, Capsule);
		const AActor* Who = bHit ? Hit.GetActor() : nullptr;
		const bool bMatch = bHit && Who && Who->Tags.Contains(FName(*Tag));
		++Total;
		if (bMatch) ++Blocked;
		UE_LOG(LogZanka, Display, TEXT("ZANKA_COLLIDE %s hit=%d match=%d dist=%.0f who=%s"), *Name, bHit ? 1 : 0, bMatch ? 1 : 0,
			bHit ? Hit.Distance : -1.0, Who ? *Who->GetActorNameOrLabel() : TEXT("-"));
	}
	UE_LOG(LogZanka, Display, TEXT("ZANKA_COLLIDE_RESULT blocked=%d total=%d"), Blocked, Total);
}

static FAutoConsoleCommandWithWorldAndArgs ZankaCollideTest(TEXT("zanka.collide.test"),
	TEXT("probes.json - sweeps a walker capsule at listed trees/houses and logs whether each blocks (ZANKA_COLLIDE_RESULT)"),
	FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World)
	{
		if (!World || Args.Num() < 1)
		{
			UE_LOG(LogZanka, Warning, TEXT("zanka.collide.test <probes.json>"));
			return;
		}
		RunCollideProbe(Args[0], World);
	}));
