#pragma once

#include "Brushes/SlateRoundedBoxBrush.h"
#include "Fonts/SlateFontInfo.h"
#include "Input/Events.h"
#include "Input/Reply.h"
#include "Math/Color.h"
#include "Styling/CoreStyle.h"
#include "Styling/SlateColor.h"
#include "Templates/Function.h"
#include "Widgets/DeclarativeSyntaxSupport.h"
#include "Widgets/Input/SButton.h"
#include "Widgets/Layout/SBorder.h"
#include "Widgets/Layout/SBox.h"
#include "Widgets/Layout/SScaleBox.h"
#include "Widgets/SCompoundWidget.h"
#include "Widgets/Text/STextBlock.h"

namespace ZankaWidgets
{
	inline FLinearColor Ink(uint8 Alpha = 224) { return FLinearColor::FromSRGBColor(FColor(18, 12, 10, Alpha)); }
	inline FLinearColor Edge() { return FLinearColor::FromSRGBColor(FColor(138, 90, 60)); }
	inline FLinearColor Accent() { return FLinearColor::FromSRGBColor(FColor(217, 85, 43)); }
	inline FLinearColor Paper() { return FLinearColor::FromSRGBColor(FColor(242, 232, 216)); }

	inline FSlateFontInfo Font(int32 Size)
	{
		return FCoreStyle::GetDefaultFontStyle(TEXT("Regular"), Size);
	}

	inline TSharedRef<STextBlock> Label(const FText& Text, int32 Size, FLinearColor Color = Paper())
	{
		return SNew(STextBlock).Text(Text).Font(Font(Size)).ColorAndOpacity(Color)
			.ShadowOffset(FVector2D(1, 1)).ShadowColorAndOpacity(Ink(176));
	}

	inline TSharedRef<SWidget> Panel(TSharedRef<SWidget> Content, float Width, FMargin Padding)
	{
		static const FSlateRoundedBoxBrush Brush(Ink(), 2.f, Edge(), 1.f);
		return SNew(SBox).MaxDesiredWidth(Width)
		[
			SNew(SBorder).BorderImage(&Brush).Padding(Padding)[Content]
		];
	}

	inline constexpr float LogicalWidth = 1280.f;
	inline constexpr float LogicalHeight = 720.f;

	// レイアウトは論理座標で揃え、DPI 適用後に残った領域に合わせる。
	inline TSharedRef<SWidget> Fit(TSharedRef<SWidget> Content)
	{
		return SNew(SScaleBox).Stretch(EStretch::ScaleToFit)
		[
			SNew(SBox).WidthOverride(LogicalWidth).HeightOverride(LogicalHeight)[Content]
		];
	}

	// 背景だけはアスペクト比にかかわらずビューポート全体を覆う。
	class SZankaModal : public SCompoundWidget
	{
	public:
		SLATE_BEGIN_ARGS(SZankaModal) {}
			SLATE_DEFAULT_SLOT(FArguments, Content)
			SLATE_ARGUMENT(TFunction<FReply(const FKeyEvent&)>, KeyHandler)
			SLATE_ARGUMENT(TFunction<FReply(const FAnalogInputEvent&)>, AnalogHandler)
		SLATE_END_ARGS()

		void Construct(const FArguments& Args)
		{
			KeyHandler = Args._KeyHandler;
			AnalogHandler = Args._AnalogHandler;
			ChildSlot
			[
				SNew(SBorder).BorderImage(FCoreStyle::Get().GetBrush(TEXT("WhiteBrush")))
				.BorderBackgroundColor(Ink(176)).Padding(0.f)
				[
					// 行が増えて枠に入りきらないときは、下を切らずに全体を縮める。
					Fit(SNew(SBox).HAlign(HAlign_Center).VAlign(VAlign_Center).Padding(32.f)
						[SNew(SScaleBox).Stretch(EStretch::ScaleToFit).StretchDirection(EStretchDirection::DownOnly)
							[Args._Content.Widget]])
				]
			];
		}

		virtual bool SupportsKeyboardFocus() const override { return true; }

		virtual FReply OnKeyDown(const FGeometry& Geometry, const FKeyEvent& Event) override
		{
			return KeyHandler ? KeyHandler(Event) : FReply::Unhandled();
		}

		virtual FReply OnAnalogValueChanged(const FGeometry& Geometry, const FAnalogInputEvent& Event) override
		{
			return AnalogHandler ? AnalogHandler(Event) : FReply::Unhandled();
		}

		virtual FReply OnMouseButtonDown(const FGeometry& Geometry, const FPointerEvent& Event) override
		{
			return FReply::Handled().SetUserFocus(AsShared());
		}

	private:
		TFunction<FReply(const FKeyEvent&)> KeyHandler;
		TFunction<FReply(const FAnalogInputEvent&)> AnalogHandler;
	};
}
