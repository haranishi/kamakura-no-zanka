#include "ZankaWorlds.h"

#include "ZankaSafeReturnComponent.h"

#include "Misc/AutomationTest.h"

#if WITH_DEV_AUTOMATION_TESTS

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaWorldsListTest, "Zanka.Worlds.List",
	EAutomationTestFlags::EditorContext | EAutomationTestFlags::EngineFilter)
bool FZankaWorldsListTest::RunTest(const FString&)
{
	const auto Places = ZankaWorlds::All();
	TestEqual(TEXT("序幕と、ほかの 8 枚"), Places.Num(), 9);
	TestEqual(TEXT("序幕の次は隠れ谷"), ZankaWorlds::Find(TEXT("Valley")), 1);
	TSet<FString> Levels, Names;
	for (int32 I = 0; I < Places.Num(); ++I)
	{
		Levels.Add(Places[I].Level);
		Names.Add(Places[I].Name);
		TestEqual(Places[I].Level, ZankaWorlds::Find(Places[I].Level), I);
		TestEqual(TEXT("エディタ内の実行でも見分ける"), ZankaWorlds::Find(FString(TEXT("UEDPIE_0_")) + Places[I].Level), I);
	}
	TestTrue(TEXT("名前が重ならない"), Levels.Num() == Places.Num() && Names.Num() == Places.Num());
	TestEqual(TEXT("先頭は序幕"), ZankaWorlds::Find(TEXT("Kamakura_Escape")), 0);
	TestEqual(TEXT("稽古場は入れない"), ZankaWorlds::Find(TEXT("Combat_Arena")), int32(INDEX_NONE));
	TestEqual(TEXT("名前の一部では当てない"), ZankaWorlds::Find(TEXT("Escape")), int32(INDEX_NONE));
	for (const int32 I : ZankaWorlds::Installed()) TestTrue(TEXT("手元の地図は一覧の中"), Places.IsValidIndex(I));
	TestTrue(TEXT("序幕は手元にある"), ZankaWorlds::Installed().Contains(0));
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaWorldsLimitsTest, "Zanka.Worlds.Limits",
	EAutomationTestFlags::EditorContext | EAutomationTestFlags::EngineFilter)
bool FZankaWorldsLimitsTest::RunTest(const FString&)
{
	const FBox2D Flat = UZankaSafeReturnComponent::LimitsFor(FBox(ForceInit), 50000.f);
	TestTrue(TEXT("地形の無い場所は、原点からの設定の広さ"), Flat.IsInsideOrOn(FVector2D(50000., -50000.)) && !Flat.IsInsideOrOn(FVector2D(50001., 0.)));
	const FBox2D Land = UZankaSafeReturnComponent::LimitsFor(FBox(FVector(-120000., -70000., 0.), FVector(120000., 70000., 9000.)), 50000.f);
	TestTrue(TEXT("広い地図の端は地図の中"), Land.IsInsideOrOn(FVector2D(-100000., -40000.)) && Land.IsInsideOrOn(FVector2D(120000., 70000.)));
	TestTrue(TEXT("長方形の短いほうは短いまま"), !Land.IsInsideOrOn(FVector2D(0., 80000.)));
	TestTrue(TEXT("地形のずっと外は地図の外"), !Land.IsInsideOrOn(FVector2D(130000., 0.)));
	return true;
}

#endif
