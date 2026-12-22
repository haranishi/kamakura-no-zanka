#include "Ui/ZankaPause.h"

#include "Ui/ZankaUiMath.h"
#include "Ui/ZankaWidgets.h"
#include "ZankaCharacter.h"
#include "ZankaArena.h"
#include "ZankaCombatComponent.h"
#include "ZankaPlayerController.h"
#include "ZankaQuality.h"
#include "ZankaSettings.h"
#include "ZankaUi.h"
#include "ZankaWorlds.h"
#include "Engine/GameInstance.h"
#include "Engine/World.h"
#include "GameFramework/PlayerController.h"
#include "InputCoreTypes.h"
#include "Kismet/GameplayStatics.h"
#include "Widgets/Input/SCheckBox.h"
#include "Widgets/Input/SSlider.h"
#include "Widgets/SBoxPanel.h"

namespace ZankaWidgets
{
	struct FSliderSpec
	{
		const TCHAR* Name;
		float UZankaSettings::* Field;
		FZankaUiMath::FRange Range;
		float Initial;
	};

	struct FCheckSpec
	{
		const TCHAR* Name;
		bool UZankaSettings::* Field;
		bool Initial;
	};

	static void ApplySettings(TWeakObjectPtr<UZankaUi> Owner)
	{
		if (!Owner.IsValid()) return;
		APlayerController* PC = Owner->GetGameInstance()->GetFirstLocalPlayerController();
		AZankaCharacter* Hero = PC ? Cast<AZankaCharacter>(PC->GetPawn()) : nullptr;
		// Apply は操作中のキャラクターのコントローラーへ ApplyPitchLimits も呼ぶ。
		UZankaSettings::Get()->Apply(Hero);
		ZankaQuality::UpdateRenderScale();
		if (!Hero)
		{
			if (auto* Controller = Cast<AZankaPlayerController>(PC)) Controller->ApplyPitchLimits();
		}
	}

	static TSharedRef<SWidget> SliderRow(FSliderSpec Spec, TWeakObjectPtr<UZankaUi> Owner)
	{
		return SNew(SHorizontalBox)
			+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center)
			[
				SNew(SBox).WidthOverride(268.f)[Label(FText::FromString(Spec.Name), 20)]
			]
			+ SHorizontalBox::Slot().FillWidth(1.f).VAlign(VAlign_Center)
			[
				SNew(SSlider).RequiresControllerLock(false)
				.SliderBarColor(Edge()).SliderHandleColor(Paper())
				.StepSize(Spec.Range.PadStep())
				.Value_Lambda([Spec] { return Spec.Range.ToSlider(UZankaSettings::Get()->*Spec.Field); })
				.OnValueChanged_Lambda([Spec, Owner](float Position)
				{
					float& Value = UZankaSettings::Get()->*Spec.Field;
					const float Next = Spec.Range.FromSlider(Position);
					if (Next == Value) return;
					Value = Next;
					ApplySettings(Owner);
				})
			]
			+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center)
			[
				SNew(SBox).WidthOverride(90.f).HAlign(HAlign_Right)
				[
					SNew(STextBlock).Font(Font(20)).ColorAndOpacity(Paper())
					.Text_Lambda([Spec]
					{
						const float Value = Spec.Range.Round(UZankaSettings::Get()->*Spec.Field);
						return FText::FromString(Spec.Range.UnitsPerOne == 100
							? FString::Printf(TEXT("%.2f"), Value) : FString::Printf(TEXT("%.0f"), Value));
					})
				]
			];
	}

	// 前後に送って選び、「ここへ行く」で移る。送るだけでは移らない（読み込みに時間がかかるため）。
	static TSharedRef<SWidget> PlaceRow(TWeakObjectPtr<UZankaUi> Owner, const TArray<int32>& Places, int32 Here)
	{
		const TSharedRef<int32> At = MakeShared<int32>(FMath::Max(Places.Find(Here), 0));
		const auto Step = [At, Count = Places.Num()](const TCHAR* Text, int32 By)
		{
			return SNew(SButton).ButtonColorAndOpacity(Ink(255)).ContentPadding(FMargin(14.f, 8.f))
				.OnClicked_Lambda([At, Count, By] { *At = (*At + By + Count) % Count; return FReply::Handled(); })
				[Label(FText::FromString(Text), 20)];
		};
		return SNew(SHorizontalBox)
			+ SHorizontalBox::Slot().AutoWidth()[Step(TEXT("前の地図"), -1)]
			+ SHorizontalBox::Slot().FillWidth(1.f).HAlign(HAlign_Center).VAlign(VAlign_Center)
			[
				SNew(STextBlock).Font(Font(20)).ColorAndOpacity(Paper())
				.Text_Lambda([At, Places] { return FText::FromString(ZankaWorlds::All()[Places[*At]].Name); })
			]
			+ SHorizontalBox::Slot().AutoWidth()[Step(TEXT("次の地図"), 1)]
			+ SHorizontalBox::Slot().AutoWidth().Padding(12.f, 0.f, 0.f, 0.f)
			[
				SNew(SButton).ButtonColorAndOpacity(Edge()).ContentPadding(FMargin(14.f, 8.f))
				.IsEnabled_Lambda([At, Places, Here] { return Places[*At] != Here; })
				.OnClicked_Lambda([At, Places, Owner]
				{
					if (Owner.IsValid())
					{
						Owner->HidePause();
						ZankaWorlds::Travel(Owner->GetGameInstance()->GetWorld(), Places[*At]);
					}
					return FReply::Handled();
				})
				[Label(FText::FromString(TEXT("ここへ行く")), 20)]
			];
	}

	TSharedRef<SWidget> MakePause(UZankaUi& Ui, TSharedPtr<SWidget>& InitialFocus)
	{
		const TWeakObjectPtr<UZankaUi> Owner(&Ui);
		static const FSliderSpec Sliders[] = {
			{TEXT("マウス感度"), &UZankaSettings::MouseSensitivityDegPerCount, FZankaUiMath::Mouse, ZankaDefaults::MouseSensitivityDegPerCount},
			{TEXT("パッドの視点速さ"), &UZankaSettings::PadLookDegS, FZankaUiMath::Pad, ZankaDefaults::PadLookDegS},
			{TEXT("視野角"), &UZankaSettings::HorizontalFovDeg, FZankaUiMath::Fov, ZankaDefaults::HorizontalFovDeg},
			{TEXT("加速"), &UZankaSettings::AccelCmS2, FZankaUiMath::Accel, ZankaDefaults::AccelCmS2},
			{TEXT("減速"), &UZankaSettings::BrakeCmS2, FZankaUiMath::Brake, ZankaDefaults::BrakeCmS2},
			{TEXT("旋回の速さ"), &UZankaSettings::TurnRateDegS, FZankaUiMath::Turn, ZankaDefaults::TurnRateDegS},
			{TEXT("描画の解像度（％）"), &UZankaSettings::RenderBudgetPercent, FZankaUiMath::Budget, ZankaDefaults::RenderBudgetPercent}
		};
		static const FCheckSpec Checks[] = {
			{TEXT("視点の上下反転"), &UZankaSettings::bInvertY, ZankaDefaults::bInvertY},
			{TEXT("視点の自動戻し"), &UZankaSettings::bCameraAutoRecenter, ZankaDefaults::bCameraAutoRecenter}
		};

		TSharedRef<SVerticalBox> Rows = SNew(SVerticalBox);
		Rows->AddSlot().AutoHeight().Padding(0.f, 0.f, 0.f, 14.f)
			[Label(FText::FromString(TEXT("休止")), 36, Accent())];
		for (const FSliderSpec& Spec : Sliders)
		{
			Rows->AddSlot().AutoHeight().Padding(0.f, 6.f)[SliderRow(Spec, Owner)];
		}
		TSharedRef<SHorizontalBox> Toggles = SNew(SHorizontalBox);
		for (const FCheckSpec& Spec : Checks)
		{
			Toggles->AddSlot().FillWidth(1.f).HAlign(HAlign_Left)
			[
				SNew(SCheckBox)
				.IsChecked_Lambda([Spec]
				{
					return UZankaSettings::Get()->*Spec.Field ? ECheckBoxState::Checked : ECheckBoxState::Unchecked;
				})
				.OnCheckStateChanged_Lambda([Spec, Owner](ECheckBoxState State)
				{
					UZankaSettings::Get()->*Spec.Field = State == ECheckBoxState::Checked;
					ApplySettings(Owner);
				})
				[
					SNew(SBox).Padding(FMargin(12.f, 0.f))[Label(FText::FromString(Spec.Name), 20)]
				]
			];
		}
		Rows->AddSlot().AutoHeight().Padding(0.f, 6.f)[Toggles];

		// 画質の段（なめらか／標準／高）。押すたびに順に切り替え、その場で段の設定を当て直す。
		// 番号は 0=標準・1=高（静止画向けで重い）・2=なめらか（毎秒 60 コマを目指す）。
		Rows->AddSlot().AutoHeight().HAlign(HAlign_Left).Padding(0.f, 6.f)
		[
			SNew(SButton).ButtonColorAndOpacity(Ink(255)).ContentPadding(FMargin(16.f, 8.f))
			.OnClicked_Lambda([Owner]
			{
				UZankaSettings* Settings = UZankaSettings::Get();
				static const int32 Next[] = {1, 2, 0};
				Settings->QualityTier = Next[FMath::Clamp(Settings->QualityTier, 0, 2)];
				if (Owner.IsValid()) ZankaQuality::Apply(Owner->GetGameInstance()->GetWorld());
				return FReply::Handled();
			})
			[
				SNew(STextBlock).Font(Font(20)).ColorAndOpacity(Paper())
				.ShadowOffset(FVector2D(1, 1)).ShadowColorAndOpacity(Ink(176))
				.Text_Lambda([]
				{
					static const TCHAR* const Names[] = {
						TEXT("画質: 標準（絵の細かさ優先）"),
						TEXT("画質: 高（静止画向け・重い）"),
						TEXT("画質: なめらか（動き優先・内部の解像度を下げる）")};
					return FText::FromString(Names[FMath::Clamp(UZankaSettings::Get()->QualityTier, 0, 2)]);
				})
			]
		];

		TSharedRef<SButton> Resume = SNew(SButton).ButtonColorAndOpacity(Edge())
			.HAlign(HAlign_Center).ContentPadding(FMargin(20.f, 10.f))
			.OnClicked_Lambda([Owner]
			{
				if (Owner.IsValid()) Owner->HidePause();
				return FReply::Handled();
			})
			[Label(FText::FromString(TEXT("つづける")), 20)];
		InitialFocus = Resume;
		UWorld* World = Ui.GetGameInstance()->GetWorld();
		const bool bArena = AZankaArena::IsArena(World);
		const int32 Here = World ? ZankaWorlds::Find(World->GetMapName()) : INDEX_NONE;
		const TArray<int32> Places = ZankaWorlds::Installed();
		if ((bArena || Here != INDEX_NONE) && Places.Num() > 1)
			Rows->AddSlot().AutoHeight().Padding(0.f, 6.f)[PlaceRow(Owner, Places, Here)];
		TSharedRef<SHorizontalBox> Buttons = SNew(SHorizontalBox);
		Buttons->AddSlot().FillWidth(1.f).Padding(0.f, 0.f, 8.f, 0.f)[Resume];
		const auto* Hero = Cast<AZankaCharacter>(UGameplayStatics::GetPlayerPawn(World, 0));
		if (bArena || (Here != INDEX_NONE && Hero && Hero->Combat->Enabled()))
		{
			Buttons->AddSlot().FillWidth(1.f).Padding(8.f, 0.f)
			[
				SNew(SButton).ButtonColorAndOpacity(Ink(255)).HAlign(HAlign_Center).ContentPadding(FMargin(12.f, 10.f))
				.OnClicked_Lambda([Owner, bArena]
				{
					if (Owner.IsValid())
					{
						Owner->HidePause();
						AZankaArena::Travel(Owner->GetGameInstance()->GetWorld(), !bArena);
					}
					return FReply::Handled();
				})
				[Label(bArena ? AZankaArena::ReturnLabel() : FText::FromString(TEXT("稽古場へ")), 20)]
			];
		}
		Buttons->AddSlot().FillWidth(1.f).Padding(8.f, 0.f, 0.f, 0.f)
			[
				SNew(SButton).ButtonColorAndOpacity(Ink(255)).HAlign(HAlign_Center).ContentPadding(FMargin(20.f, 10.f))
				.OnClicked_Lambda([Owner]
				{
					UZankaSettings* Settings = UZankaSettings::Get();
					for (const FSliderSpec& Spec : Sliders) Settings->*Spec.Field = Spec.Initial;
					for (const FCheckSpec& Spec : Checks) Settings->*Spec.Field = Spec.Initial;
					Settings->QualityTier = ZankaDefaults::QualityTier;
					ApplySettings(Owner);
					if (Owner.IsValid()) ZankaQuality::Apply(Owner->GetGameInstance()->GetWorld());
					return FReply::Handled();
				})
				[Label(FText::FromString(TEXT("初期値に戻す")), 20)]
			];
		Rows->AddSlot().AutoHeight().Padding(0.f, 18.f, 0.f, 0.f)[Buttons];

		return SNew(SZankaModal)
			.KeyHandler([Owner](const FKeyEvent& Event)
			{
				if (Event.GetKey() != EKeys::Escape && Event.GetKey() != EKeys::Gamepad_Special_Right)
					return FReply::Unhandled();
				if (!Event.IsRepeat() && Owner.IsValid()) Owner->HidePause();
				return FReply::Handled();
			})
			[Panel(SNew(SBox).WidthOverride(720.f)[Rows], 800.f, FMargin(40.f, 24.f))];
	}
}
