#include "Ui/ZankaPause.h"

#include "Ui/ZankaUiMath.h"
#include "Ui/ZankaWidgets.h"
#include "ZankaCharacter.h"
#include "ZankaPlayerController.h"
#include "ZankaSettings.h"
#include "ZankaUi.h"
#include "Engine/GameInstance.h"
#include "GameFramework/PlayerController.h"
#include "InputCoreTypes.h"
#include "UObject/UObjectGlobals.h"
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
				.StepSize(1.f / ((Spec.Range.High - Spec.Range.Low) * Spec.Range.UnitsPerOne))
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

	TSharedRef<SWidget> MakePause(UZankaUi& Ui, TSharedPtr<SWidget>& InitialFocus)
	{
		const TWeakObjectPtr<UZankaUi> Owner(&Ui);
		// Get() の書込先も CDO。最初の編集前に対象プロパティだけを値で控える。
		const UZankaSettings* Defaults = GetDefault<UZankaSettings>();
		static const FSliderSpec Sliders[] = {
			{TEXT("マウス感度"), &UZankaSettings::MouseSensitivityDegPerCount, FZankaUiMath::Mouse, Defaults->MouseSensitivityDegPerCount},
			{TEXT("パッドの視点速さ"), &UZankaSettings::PadLookDegS, FZankaUiMath::Pad, Defaults->PadLookDegS},
			{TEXT("視野角"), &UZankaSettings::HorizontalFovDeg, FZankaUiMath::Fov, Defaults->HorizontalFovDeg},
			{TEXT("加速"), &UZankaSettings::AccelCmS2, FZankaUiMath::Accel, Defaults->AccelCmS2},
			{TEXT("減速"), &UZankaSettings::BrakeCmS2, FZankaUiMath::Brake, Defaults->BrakeCmS2},
			{TEXT("旋回の速さ"), &UZankaSettings::TurnRateDegS, FZankaUiMath::Turn, Defaults->TurnRateDegS}
		};
		static const FCheckSpec Checks[] = {
			{TEXT("視点の上下反転"), &UZankaSettings::bInvertY, Defaults->bInvertY},
			{TEXT("視点の自動戻し"), &UZankaSettings::bCameraAutoRecenter, Defaults->bCameraAutoRecenter}
		};

		TSharedRef<SVerticalBox> Rows = SNew(SVerticalBox);
		Rows->AddSlot().AutoHeight().Padding(0.f, 0.f, 0.f, 14.f)
			[Label(FText::FromString(TEXT("休止")), 36, Accent())];
		for (const FSliderSpec& Spec : Sliders)
		{
			Rows->AddSlot().AutoHeight().Padding(0.f, 6.f)[SliderRow(Spec, Owner)];
		}
		for (const FCheckSpec& Spec : Checks)
		{
			Rows->AddSlot().AutoHeight().HAlign(HAlign_Left).Padding(0.f, 6.f)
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

		TSharedRef<SButton> Resume = SNew(SButton).ButtonColorAndOpacity(Edge())
			.HAlign(HAlign_Center).ContentPadding(FMargin(20.f, 10.f))
			.OnClicked_Lambda([Owner]
			{
				if (Owner.IsValid()) Owner->HidePause();
				return FReply::Handled();
			})
			[Label(FText::FromString(TEXT("つづける")), 20)];
		InitialFocus = Resume;
		Rows->AddSlot().AutoHeight().Padding(0.f, 18.f, 0.f, 0.f)
		[
			SNew(SHorizontalBox)
			+ SHorizontalBox::Slot().FillWidth(1.f).Padding(0.f, 0.f, 8.f, 0.f)[Resume]
			+ SHorizontalBox::Slot().FillWidth(1.f).Padding(8.f, 0.f, 0.f, 0.f)
			[
				SNew(SButton).ButtonColorAndOpacity(Ink(255)).HAlign(HAlign_Center).ContentPadding(FMargin(20.f, 10.f))
				.OnClicked_Lambda([Owner]
				{
					UZankaSettings* Settings = UZankaSettings::Get();
					for (const FSliderSpec& Spec : Sliders) Settings->*Spec.Field = Spec.Initial;
					for (const FCheckSpec& Spec : Checks) Settings->*Spec.Field = Spec.Initial;
					ApplySettings(Owner);
					return FReply::Handled();
				})
				[Label(FText::FromString(TEXT("初期値に戻す")), 20)]
			]
		];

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
