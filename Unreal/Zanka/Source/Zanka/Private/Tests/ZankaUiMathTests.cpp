#include "Ui/ZankaUiMath.h"
#include "CoreMinimal.h"

#if WITH_DEV_AUTOMATION_TESTS
#include "Misc/AutomationTest.h"

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaUiBounds, "Zanka.Ui.Bounds",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaUiBounds::RunTest(const FString& Parameters)
{
	TestEqual(TEXT("Mouse minimum"), FZankaUiMath::Mouse.FromSlider(-1.f), .02f);
	TestEqual(TEXT("Mouse maximum"), FZankaUiMath::Mouse.FromSlider(2.f), .40f);
	TestEqual(TEXT("Pad maximum"), FZankaUiMath::Pad.Round(500.f), 360.f);
	TestEqual(TEXT("FoV minimum"), FZankaUiMath::Fov.Round(50.f), 60.f);
	TestEqual(TEXT("Acceleration maximum"), FZankaUiMath::Accel.Round(3500.f), 3000.f);
	TestEqual(TEXT("Braking maximum"), FZankaUiMath::Brake.Round(4500.f), 4000.f);
	TestEqual(TEXT("Turn minimum"), FZankaUiMath::Turn.Round(90.f), 180.f);
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaUiRounding, "Zanka.Ui.Rounding",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaUiRounding::RunTest(const FString& Parameters)
{
	TestEqual(TEXT("Sensitivity down"), FZankaUiMath::Mouse.Round(.104f), .10f);
	TestEqual(TEXT("Sensitivity up"), FZankaUiMath::Mouse.Round(.106f), .11f);
	TestEqual(TEXT("Half degree up"), FZankaUiMath::Fov.Round(72.5f), 73.f);
	TestEqual(TEXT("Half travel"), FZankaUiMath::Turn.FromSlider(.5f), 630.f);
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaUiRoundTrip, "Zanka.Ui.RoundTrip",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaUiRoundTrip::RunTest(const FString& Parameters)
{
	for (int32 Hundredths = 2; Hundredths <= 40; ++Hundredths)
	{
		const float Value = Hundredths / 100.f;
		const auto Range = FZankaUiMath::Mouse;
		TestEqual(TEXT("Stable slider position"), Range.FromSlider(Range.ToSlider(Value)), Value);
	}
	TestEqual(TEXT("Clamped left"), FZankaUiMath::Pad.ToSlider(0.f), 0.f);
	TestEqual(TEXT("Clamped right"), FZankaUiMath::Fov.ToSlider(120.f), 1.f);
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaUiFade, "Zanka.Ui.CaptionFade",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaUiFade::RunTest(const FString& Parameters)
{
	TestEqual(TEXT("Before fade"), FZankaUiMath::CaptionOpacity(2.f), 1.f);
	TestEqual(TEXT("Half visible"), FZankaUiMath::CaptionOpacity(.15f), .5f);
	TestEqual(TEXT("Expired"), FZankaUiMath::CaptionOpacity(-.01f), 0.f);
	return true;
}
#endif
