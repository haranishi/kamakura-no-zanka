#pragma once

#include "Ui/ZankaUiMath.h"
#include "Ui/ZankaWidgets.h"
#include "ZankaUi.h"
#include "InputCoreTypes.h"
#include "Widgets/SBoxPanel.h"

namespace ZankaWidgets
{
	inline TSharedRef<SWidget> MakeBanner(const FText& Title, const FText& Body,
		const TArray<FZankaUiButton>& Buttons, TFunction<void(int32)> Choose)
	{
		TSharedRef<SVerticalBox> Rows = SNew(SVerticalBox);
		Rows->AddSlot().AutoHeight().HAlign(HAlign_Center)
		[
			SNew(STextBlock).Font(Font(40)).ColorAndOpacity(Accent()).Text(Title)
			.WrapTextAt(760.f).Justification(ETextJustify::Center)
		];
		if (!Body.IsEmpty())
		{
			Rows->AddSlot().AutoHeight().Padding(0.f, 16.f)
			[
				SNew(STextBlock).Font(Font(24)).ColorAndOpacity(Paper()).Text(Body)
				.WrapTextAt(760.f).Justification(ETextJustify::Center)
			];
		}

		// キーは幕で一括して扱い、マウスを離した後も同じ選択位置から動けるようにする。
		const int32 Count = Buttons.Num();
		const TSharedRef<int32> Selected = MakeShared<int32>(0);
		for (int32 Index = 0; Index < Count; ++Index)
		{
			Rows->AddSlot().AutoHeight().HAlign(HAlign_Center).Padding(0.f, 6.f)
			[
				SNew(SBox).WidthOverride(480.f)
				[
					SNew(SButton).IsFocusable(false).HAlign(HAlign_Center).ContentPadding(FMargin(18.f, 10.f))
					.ButtonColorAndOpacity_Lambda([Selected, Index]
					{
						return FSlateColor(*Selected == Index ? Edge() : Ink(255));
					})
					.OnHovered_Lambda([Selected, Index] { *Selected = Index; })
					.OnClicked_Lambda([Choose, Index]
					{
						Choose(Index);
						return FReply::Handled();
					})
					[
						SNew(STextBlock).Text(Buttons[Index].Label).Font(Font(22)).ColorAndOpacity(Paper())
						.WrapTextAt(430.f).Justification(ETextJustify::Center)
					]
				]
			];
		}

		const TSharedRef<FZankaUiMath::FStickAxis> StickY = MakeShared<FZankaUiMath::FStickAxis>();
		return SNew(SZankaModal)
			.KeyHandler([Choose, Selected, Count](const FKeyEvent& Event)
			{
				const FKey Key = Event.GetKey();
				if (Key == EKeys::Up || Key == EKeys::Gamepad_DPad_Up)
					*Selected = (*Selected + Count - 1) % Count;
				else if (Key == EKeys::Down || Key == EKeys::Gamepad_DPad_Down)
					*Selected = (*Selected + 1) % Count;
				else if (!Event.IsRepeat() && (Key == EKeys::Enter || Key == EKeys::Gamepad_FaceButton_Bottom))
					Choose(*Selected);
				return FReply::Handled();
			})
			.AnalogHandler([Selected, Count, StickY](const FAnalogInputEvent& Event)
			{
				if (Event.GetKey() != EKeys::Gamepad_LeftY) return FReply::Unhandled();
				const int Direction = StickY->Step(Event.GetAnalogValue());
				if (Direction > 0) *Selected = (*Selected + Count - 1) % Count;
				else if (Direction < 0) *Selected = (*Selected + 1) % Count;
				return FReply::Handled();
			})
			[
				SNew(SScaleBox).Stretch(EStretch::ScaleToFit).StretchDirection(EStretchDirection::DownOnly)
				[Panel(SNew(SBox).WidthOverride(760.f)[Rows], 856.f, FMargin(48.f, 30.f))]
			];
	}
}
