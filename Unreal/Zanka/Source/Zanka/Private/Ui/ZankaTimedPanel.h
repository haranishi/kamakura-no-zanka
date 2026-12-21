#pragma once

#include "Ui/ZankaUiMath.h"
#include "HAL/PlatformTime.h"
#include "Widgets/DeclarativeSyntaxSupport.h"
#include "Widgets/SCompoundWidget.h"

// Slate の時間で消すので、休止中も進み、古いタイマーが次の字幕を消すこともない。
class SZankaTimedPanel : public SCompoundWidget
{
public:
	SLATE_BEGIN_ARGS(SZankaTimedPanel) {}
	SLATE_END_ARGS()

	void Construct(const FArguments& Args)
	{
		SetVisibility(EVisibility::Collapsed);
	}

	void Show(TSharedRef<SWidget> Content, float Seconds, bool bFadeOut)
	{
		ChildSlot[Content];
		EndTime = FPlatformTime::Seconds() + Seconds;
		bFade = bFadeOut;
		SetRenderOpacity(bFade ? FZankaUiMath::CaptionOpacity(Seconds) : 1.f);
		SetVisibility(Seconds > 0.f ? EVisibility::HitTestInvisible : EVisibility::Collapsed);
	}

	virtual void Tick(const FGeometry& Geometry, const double CurrentTime, const float DeltaTime) override
	{
		SCompoundWidget::Tick(Geometry, CurrentTime, DeltaTime);
		const float Left = static_cast<float>(EndTime - FPlatformTime::Seconds());
		if (Left <= 0.f) SetVisibility(EVisibility::Collapsed);
		else if (bFade) SetRenderOpacity(FZankaUiMath::CaptionOpacity(Left));
	}

private:
	double EndTime = 0.0;
	bool bFade = false;
};
