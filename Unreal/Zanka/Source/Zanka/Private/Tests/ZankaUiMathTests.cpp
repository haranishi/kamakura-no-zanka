#include "Ui/ZankaUiMath.h"
#include "CoreMinimal.h"
#include <cmath>
#include <limits>

#if WITH_DEV_AUTOMATION_TESTS
#include "Layout/ArrangedChildren.h"
#include "Misc/AutomationTest.h"
#include "Ui/ZankaWidgets.h"
#include "ZankaSettings.h"

static bool ZankaFindWidget(const TSharedRef<SWidget>& Widget, const FGeometry& Geometry, const TSharedRef<SWidget>& Target, FGeometry& Out)
{
	if (Widget == Target) { Out = Geometry; return true; }
	FArrangedChildren Children(EVisibility::All);
	Widget->ArrangeChildren(Geometry, Children);
	for (int32 I = 0; I < Children.Num(); ++I)
		if (ZankaFindWidget(Children[I].Widget, Children[I].Geometry, Target, Out)) return true;
	return false;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaModalFits, "Zanka.Ui.ModalFits",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaModalFits::RunTest(const FString& Parameters)
{
	// 行が増えて枠より高くなっても、下が画面の外へ切れない。入りきる物は縮めない。
	for (const float Height : {300.f, 900.f})
	{
		const TSharedRef<SWidget> Content = SNew(SBox).WidthOverride(700.f).HeightOverride(Height);
		const TSharedRef<SWidget> Modal = SNew(ZankaWidgets::SZankaModal)[Content];
		Modal->SlatePrepass(1.f);
		FGeometry Placed;
		if (!TestTrue(TEXT("中身が並ぶ"), ZankaFindWidget(Modal, FGeometry::MakeRoot(FVector2D(1280., 720.), FSlateLayoutTransform()), Content, Placed)))
			return false;
		const FVector2D Top(Placed.LocalToAbsolute(FVector2D::ZeroVector)), Bottom(Placed.LocalToAbsolute(Placed.GetLocalSize()));
		TestTrue(TEXT("上下とも画面の内側"), Top.Y >= 31. && Bottom.Y <= 689.);
		TestEqual(TEXT("見える高さ"), float(Bottom.Y - Top.Y), FMath::Min(Height, 656.f), 1.f);
	}
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaSettingsMigration, "Zanka.Ui.SettingsMigration",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaSettingsMigration::RunTest(const FString& Parameters)
{
	// 旧い既定値のまま保存されていた項目は新しい既定値へ移り、利用者が変えた値は残る。2 回目以降は何も動かない。
	UZankaSettings* Saved = NewObject<UZankaSettings>(GetTransientPackage());
	Saved->Version = 0;
	Saved->AccelCmS2 = 1200.f;
	Saved->BrakeCmS2 = 1500.f;
	Saved->TurnBrakeCmS2 = 900.f;
	Saved->RunTurnRateDegS = 300.f;
	Saved->MigrateSavedValues();
	TestEqual(TEXT("加速は新しい既定値"), Saved->AccelCmS2, ZankaDefaults::AccelCmS2);
	TestEqual(TEXT("減速は利用者の値を残す"), Saved->BrakeCmS2, 1500.f);
	TestEqual(TEXT("曲がりの減速は新しい既定値"), Saved->TurnBrakeCmS2, ZankaDefaults::TurnBrakeCmS2);
	TestEqual(TEXT("走りの回る速さは新しい既定値"), Saved->RunTurnRateDegS, ZankaDefaults::RunTurnRateDegS);
	TestEqual(TEXT("版が上がる"), Saved->Version, ZankaDefaults::SettingsVersion);
	Saved->AccelCmS2 = 1200.f;
	Saved->MigrateSavedValues();
	TestEqual(TEXT("版が最新なら動かさない"), Saved->AccelCmS2, 1200.f);
	// 版 3: 保存されていた画質「標準」だけが新しい既定（なめらか）へ移り、「高」と「なめらか」はそのまま。
	Saved->Version = 2;
	Saved->QualityTier = 0;
	Saved->MigrateSavedValues();
	TestEqual(TEXT("保存の「標準」は既定へ移る"), Saved->QualityTier, ZankaDefaults::QualityTier);
	Saved->Version = 2;
	Saved->QualityTier = 1;
	Saved->MigrateSavedValues();
	TestEqual(TEXT("保存の「高」は残す"), Saved->QualityTier, 1);
	Saved->Version = ZankaDefaults::SettingsVersion;
	Saved->QualityTier = 0;
	Saved->MigrateSavedValues();
	TestEqual(TEXT("版 3 以降に選んだ「標準」は残す"), Saved->QualityTier, 0);
	return true;
}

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

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaUiDefaults, "Zanka.Ui.Defaults",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaUiDefaults::RunTest(const FString& Parameters)
{
	TestEqual(TEXT("マウス感度"), ZankaDefaults::MouseSensitivityDegPerCount, .10f);
	TestEqual(TEXT("パッドの視点速さ"), ZankaDefaults::PadLookDegS, 150.f);
	TestEqual(TEXT("視野角"), ZankaDefaults::HorizontalFovDeg, 80.f);
	TestEqual(TEXT("加速"), ZankaDefaults::AccelCmS2, 700.f);
	TestEqual(TEXT("減速"), ZankaDefaults::BrakeCmS2, 640.f);
	TestEqual(TEXT("旋回"), ZankaDefaults::TurnRateDegS, 540.f);
	TestFalse(TEXT("上下反転なし"), ZankaDefaults::bInvertY);
	TestFalse(TEXT("自動戻しなし"), ZankaDefaults::bCameraAutoRecenter);
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaUiPadStep, "Zanka.Ui.PadStep",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaUiPadStep::RunTest(const FString& Parameters)
{
	for (const auto Range : {FZankaUiMath::Mouse, FZankaUiMath::Pad, FZankaUiMath::Fov,
		FZankaUiMath::Accel, FZankaUiMath::Brake, FZankaUiMath::Turn})
	{
		const float Step = Range.PadStep();
		TestTrue(TEXT("一押しで範囲のおよそ二十分の一"), Step >= .04f && Step <= .061f);
		const float Middle = Range.FromSlider(.5f);
		const float Right = Range.FromSlider(Range.ToSlider(Middle) + Step);
		TestTrue(TEXT("一押しで増える"), Right > Middle);
		TestEqual(TEXT("逆方向の一押しで戻る"), Range.FromSlider(Range.ToSlider(Right) - Step), Middle);
	}
	const auto Brake = FZankaUiMath::Brake;
	TestEqual(TEXT("減速は一押しで180増える"), Brake.FromSlider(Brake.PadStep()), Brake.Low + 180.f);
	TestEqual(TEXT("マウスは最小単位を保つ"), Brake.FromSlider(1.f / 3600.f), Brake.Low + 1.f);
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaUiStickStep, "Zanka.Ui.StickStep",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaUiStickStep::RunTest(const FString& Parameters)
{
	FZankaUiMath::FStickAxis Stick;
	TestEqual(TEXT("しきい値未満は動かない"), Stick.Step(.59f), 0);
	TestEqual(TEXT("負のしきい値未満も動かない"), Stick.Step(-.59f), 0);
	TestEqual(TEXT("上に倒すと一度だけ動く"), Stick.Step(.6f), 1);
	TestEqual(TEXT("倒しっぱなしでは進まない"), Stick.Step(.95f), 0);
	TestEqual(TEXT("戻りしきい値の外では解除されない"), Stick.Step(.31f), 0);
	TestEqual(TEXT("未解除のまま再度倒しても動かない"), Stick.Step(.8f), 0);
	TestEqual(TEXT("中央へ戻すと解除される"), Stick.Step(.3f), 0);
	TestEqual(TEXT("解除後は再び上へ動く"), Stick.Step(.6f), 1);
	TestEqual(TEXT("中央へ戻す"), Stick.Step(0.f), 0);
	TestEqual(TEXT("下に倒すと一度だけ動く"), Stick.Step(-.6f), -1);
	TestEqual(TEXT("下へ倒しっぱなしでは進まない"), Stick.Step(-1.f), 0);
	TestEqual(TEXT("負側も戻りしきい値の外では解除されない"), Stick.Step(-.31f), 0);
	TestEqual(TEXT("未解除のまま再度下へ倒しても動かない"), Stick.Step(-.9f), 0);
	TestEqual(TEXT("負側も中央へ戻すと解除される"), Stick.Step(-.3f), 0);
	TestEqual(TEXT("解除後は再び下へ動く"), Stick.Step(-.7f), -1);
	TestEqual(TEXT("中央へ戻す"), Stick.Step(0.f), 0);
	TestEqual(TEXT("非数では動かない"), Stick.Step(std::numeric_limits<float>::quiet_NaN()), 0);
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaUiConversationFrame, "Zanka.Ui.ConversationFrame",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaUiConversationFrame::RunTest(const FString& Parameters)
{
	constexpr float Pi = 3.14159265358979323846f;
	TestEqual(TEXT("16:9 は論理割合そのまま"), FZankaUiMath::ScreenBottomRatio(.32f, 16.f / 9.f), .32f);
	TestTrue(TEXT("16:10 は下余白分だけ上がる"), FZankaUiMath::ScreenBottomRatio(.32f, 16.f / 10.f) > .32f);
	for (const float Aspect : {16.f / 9.f, 16.f / 10.f})
	{
		const float BoxTop = FZankaUiMath::ScreenBottomRatio(FZankaUiMath::DefaultDialogueBottomRatio, Aspect);
		for (const float Fov : {60.f, 80.f, 110.f})
		{
			const float HalfH = 90.f;
			const auto Cam = FZankaUiMath::ConversationFrame(
				FZankaUiMath::DefaultDialogueBottomRatio, Fov, Aspect, HalfH, 320.f);
			const float PitchRad = Cam.PitchDeg * (Pi / 180.f);
			const float CosP = std::cos(PitchRad);
			const float SinP = std::sin(PitchRad);
			const float TanHalfV = std::tan(Fov * .5f * (Pi / 180.f)) / Aspect;
			const float FootRatio = .5f * (1.f + (-HalfH * CosP - Cam.SocketOffsetZCm) / ((Cam.DistanceCm - HalfH * SinP) * TanHalfV));
			const float HeadRatio = .5f * (1.f + (HalfH * CosP - Cam.SocketOffsetZCm) / ((Cam.DistanceCm + HalfH * SinP) * TanHalfV));
			const float CamHeight = HalfH - Cam.DistanceCm * SinP + Cam.SocketOffsetZCm * CosP;
			TestTrue(TEXT("足元が会話枠の上端より上"), FootRatio > BoxTop + .02f);
			TestTrue(TEXT("頭頂が画面の上端より下"), HeadRatio < .92f);
			TestTrue(TEXT("カメラが地面より上に保たれる"), CamHeight > 100.f);
		}
	}
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaUiStickReverse, "Zanka.Ui.StickReverse",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaUiStickReverse::RunTest(const FString& Parameters)
{
	FZankaUiMath::FStickAxis Stick;
	TestEqual(TEXT("上へ倒すと 1 回動く"), Stick.Step(.8f), 1);
	TestEqual(TEXT("中央を通らず下へ一気に反転するとそのコマで 1 回だけ下へ動く"), Stick.Step(-.8f), -1);
	TestEqual(TEXT("反転後に下へ倒しっぱなしなら連続しない"), Stick.Step(-.8f), 0);
	TestEqual(TEXT("中央を通らず上へ一気に反転するとそのコマで 1 回だけ上へ動く"), Stick.Step(.8f), 1);
	TestEqual(TEXT("再反転後に上へ倒しっぱなしなら連続しない"), Stick.Step(.8f), 0);
	TestEqual(TEXT("反対側のしきい値未満まで戻すと保持を解除する"), Stick.Step(-.4f), 0);
	TestEqual(TEXT("解除後に下しきい値で 1 回動く"), Stick.Step(-.6f), -1);
	TestEqual(TEXT("保持中の非数では動かず解除もしない"), Stick.Step(std::numeric_limits<float>::quiet_NaN()), 0);
	TestEqual(TEXT("非数の直後も同じ側の倒しっぱなしは抑える"), Stick.Step(-.8f), 0);
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaUiConversationPartnerHeight, "Zanka.Ui.ConversationPartnerHeight",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaUiConversationPartnerHeight::RunTest(const FString& Parameters)
{
	const float Aspect = 16.f / 9.f;
	const float FovDeg = 80.f;
	const float BoxTop = FZankaUiMath::ScreenBottomRatio(FZankaUiMath::DefaultDialogueBottomRatio, Aspect);
	for (const float HalfH : {86.f, 90.f})
	{
		for (const float DeltaZ : {-200.f, -100.f, 100.f, 200.f})
		{
			for (const float Forward : {164.f, 200.f})
			{
				const FZankaUiMath::FConversationSubject Partner{Forward, DeltaZ, HalfH};
				const auto Cam = FZankaUiMath::ConversationFrame(
					FZankaUiMath::DefaultDialogueBottomRatio, FovDeg, Aspect, HalfH, 320.f, &Partner, 1);
				const float HeroFoot = FZankaUiMath::ProjectConversationRatio(Cam, FovDeg, Aspect, 0.f, -HalfH);
				const float HeroHead = FZankaUiMath::ProjectConversationRatio(Cam, FovDeg, Aspect, 0.f, HalfH);
				const float PartnerFoot = FZankaUiMath::ProjectConversationRatio(Cam, FovDeg, Aspect, Forward, DeltaZ - HalfH);
				const float PartnerHead = FZankaUiMath::ProjectConversationRatio(Cam, FovDeg, Aspect, Forward, DeltaZ + HalfH);
				TestTrue(TEXT("主人公の足元が会話枠の上端より上"), HeroFoot > BoxTop);
				TestTrue(TEXT("相手の足元が会話枠の上端より上"), PartnerFoot > BoxTop);
				TestTrue(TEXT("主人公の頭頂が画面内に収まる"), HeroHead > 0.f && HeroHead < 1.f);
				TestTrue(TEXT("相手の頭頂が画面内に収まる"), PartnerHead > 0.f && PartnerHead < 1.f);
			}
		}
	}
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaUiConversationUltraWide, "Zanka.Ui.ConversationUltraWide",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaUiConversationUltraWide::RunTest(const FString& Parameters)
{
	for (const float Aspect : {4.f / 3.f, 16.f / 9.f, 21.f / 9.f, 32.f / 9.f})
	{
		const float BoxTop = FZankaUiMath::ScreenBottomRatio(FZankaUiMath::DefaultDialogueBottomRatio, Aspect);
		for (const float FovDeg : {60.f, 80.f, 100.f})
		{
			for (const float HalfH : {86.f, 90.f})
			{
				const auto Cam = FZankaUiMath::ConversationFrame(
					FZankaUiMath::DefaultDialogueBottomRatio, FovDeg, Aspect, HalfH, 320.f);
				const float HeadRatio = FZankaUiMath::ProjectConversationRatio(Cam, FovDeg, Aspect, 0.f, HalfH);
				const float FootRatio = FZankaUiMath::ProjectConversationRatio(Cam, FovDeg, Aspect, 0.f, -HalfH);
				TestTrue(TEXT("頭頂が画面内（0〜100%）に収まる"), HeadRatio > 0.f && HeadRatio < 1.f);
				TestTrue(TEXT("距離が上限以内"), Cam.DistanceCm <= FZankaUiMath::MaxConversationDistanceCm);
				if (Cam.DistanceCm < FZankaUiMath::MaxConversationDistanceCm - .1f)
				{
					TestTrue(TEXT("距離上限未満なら足元も枠の上"), FootRatio > BoxTop);
				}
			}
		}
	}
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaUiConversationBounds, "Zanka.Ui.ConversationBounds",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaUiConversationBounds::RunTest(const FString& Parameters)
{
	const float Nan = std::numeric_limits<float>::quiet_NaN();
	const float Inf = std::numeric_limits<float>::infinity();
	const float Cases[] = {0.f, -1.f, -1e6f, Nan, Inf, -Inf, 1e30f, -1e30f};
	auto CheckFinite = [this](const FZankaUiMath::FConversationCamera& Cam)
	{
		TestTrue(TEXT("ピッチが有限"), std::isfinite(Cam.PitchDeg));
		TestTrue(TEXT("距離が有限かつ正で上限以内"),
			std::isfinite(Cam.DistanceCm) && Cam.DistanceCm > 0.f
			&& Cam.DistanceCm <= FZankaUiMath::MaxConversationDistanceCm);
		TestTrue(TEXT("縦ずらしが有限"), std::isfinite(Cam.SocketOffsetZCm));
	};
	for (const float Bad : Cases)
	{
		CheckFinite(FZankaUiMath::ConversationFrame(Bad, 80.f, 16.f / 9.f, 90.f, 320.f));
		CheckFinite(FZankaUiMath::ConversationFrame(.32f, Bad, 16.f / 9.f, 90.f, 320.f));
		CheckFinite(FZankaUiMath::ConversationFrame(.32f, 80.f, Bad, 90.f, 320.f));
		CheckFinite(FZankaUiMath::ConversationFrame(.32f, 80.f, 16.f / 9.f, Bad, 320.f));
		CheckFinite(FZankaUiMath::ConversationFrame(.32f, 80.f, 16.f / 9.f, 90.f, Bad));
		CheckFinite(FZankaUiMath::ConversationFrame(Bad, Bad, Bad, Bad, Bad));
		const FZankaUiMath::FConversationSubject BadPartner{Bad, Bad, Bad};
		CheckFinite(FZankaUiMath::ConversationFrame(.32f, 80.f, 16.f / 9.f, 90.f, 320.f, &BadPartner, 1));
	}
	const FZankaUiMath::FConversationSubject ValidPartner{200.f, 0.f, 90.f};
	CheckFinite(FZankaUiMath::ConversationFrame(.32f, 80.f, 16.f / 9.f, 90.f, 320.f, nullptr, 5));
	CheckFinite(FZankaUiMath::ConversationFrame(.32f, 80.f, 16.f / 9.f, 90.f, 320.f, &ValidPartner, -1));
	return true;
}
#endif
