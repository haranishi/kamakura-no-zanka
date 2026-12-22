#include "ZankaQuality.h"
#include "ZankaSettings.h"
#include <limits>

#if WITH_DEV_AUTOMATION_TESTS
#include "HAL/IConsoleManager.h"
#include "Misc/App.h"
#include "Misc/AutomationTest.h"

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaQualityRenderScale, "Zanka.Quality.RenderScale",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaQualityRenderScale::RunTest(const FString& Parameters)
{
	// 標準（既定の予算 125%）は 1080p で約 75%。測定の記録（r.ScreenPercentage=74.87）と同じ。
	TestEqual(TEXT("標準の 1080p"), ZankaQuality::ScreenPercentageFor(1920, 1080, 125.f), 74.87f, 0.1f);
	// なめらかは約 50%（約 52 万画素）。
	const float Smooth = ZankaQuality::ScreenPercentageFor(1920, 1080, ZankaQuality::BudgetPercentFor(2, 125.f));
	TestEqual(TEXT("なめらかの 1080p"), Smooth, 49.7f, 0.3f);
	TestTrue(TEXT("なめらかは標準より小さく描く"), Smooth < ZankaQuality::ScreenPercentageFor(1920, 1080, ZankaQuality::BudgetPercentFor(0, 125.f)));
	TestEqual(TEXT("標準の予算は変えない"), ZankaQuality::BudgetPercentFor(0, 125.f), 125.f);
	TestEqual(TEXT("高の予算は変えない"), ZankaQuality::BudgetPercentFor(1, 125.f), 125.f);

	// 画面が大きいほど縮小率は下がり、描く画素数は予算で一定になる。
	const double Pixels1080 = 1920.0 * 1080.0 * FMath::Square(ZankaQuality::ScreenPercentageFor(1920, 1080, 125.f) / 100.0);
	const double Pixels4k = 3840.0 * 2160.0 * FMath::Square(ZankaQuality::ScreenPercentageFor(3840, 2160, 125.f) / 100.0);
	TestTrue(TEXT("画面が大きくても描く画素数は近い"), FMath::IsNearlyEqual(Pixels1080, Pixels4k, Pixels1080 * .05));

	// 小さな窓は縮小しない・極端な予算でも下限（35%）で止める・数でない値でも落ちない。
	TestEqual(TEXT("小さな窓は 100%"), ZankaQuality::ScreenPercentageFor(640, 360, 125.f), 100.f);
	TestEqual(TEXT("下限"), ZankaQuality::ScreenPercentageFor(7680, 4320, 25.f), 35.f);
	TestEqual(TEXT("窓が無いときは 100%"), ZankaQuality::ScreenPercentageFor(0, 0, 125.f), 100.f);
	// 負どうしの積が正になっても通り抜けない・数でない予算でも落ちない。
	TestEqual(TEXT("負の大きさは 100%"), ZankaQuality::ScreenPercentageFor(-1920, -1080, 125.f), 100.f);
	TestEqual(TEXT("数でない予算は 100%"), ZankaQuality::ScreenPercentageFor(1920, 1080, std::numeric_limits<float>::quiet_NaN()), 100.f);
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaQualityHoldsFrameRate, "Zanka.Quality.HoldsFrameRate",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaQualityHoldsFrameRate::RunTest(const FString& Parameters)
{
	const IConsoleVariable* Mode = IConsoleManager::Get().FindConsoleVariable(TEXT("r.DynamicRes.OperationMode"));
	if (!TestNotNull(TEXT("描く画素を自動で変える設定がある"), Mode)) return false;
	UZankaSettings& Settings = *UZankaSettings::Get();
	const int32 Tier = Settings.QualityTier;
	const bool bBenchmarking = FApp::IsBenchmarking();
	const auto ModeFor = [&](int32 NewTier, bool bCapture)
	{
		FApp::SetBenchmarking(bCapture);
		Settings.QualityTier = NewTier;
		ZankaQuality::Apply(nullptr);
		return Mode->GetInt();
	};
	TestEqual(TEXT("標準は、重い所で描く画素を減らす"), ModeFor(0, false), 2);
	TestEqual(TEXT("高は変えない"), ModeFor(1, false), 0);
	TestEqual(TEXT("高は縮小しない"), ZankaQuality::DrawnPercent(), 100.f);
	TestEqual(TEXT("標準へ戻すと、また減らす"), ModeFor(0, false), 2);
	TestEqual(TEXT("なめらかは変えない"), ModeFor(2, false), 0);
	TestEqual(TEXT("一定の刻みの撮影では、標準でも変えない"), ModeFor(0, true), 0);
	ModeFor(Tier, bBenchmarking);
	return true;
}
#endif
