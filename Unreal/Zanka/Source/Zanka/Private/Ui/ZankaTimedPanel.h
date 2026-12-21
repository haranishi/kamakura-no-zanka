#pragma once

#include "Ui/ZankaUiMath.h"
#include "HAL/PlatformTime.h"
#include "Widgets/DeclarativeSyntaxSupport.h"
#include "Widgets/SCompoundWidget.h"

// 休止中も知らせは消すため、字幕だけ時計を止める。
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
		EndTime = (bPaused ? PauseTime : FPlatformTime::Seconds()) + Seconds;
		bFade = bFadeOut;
		SetRenderOpacity(bFade ? FZankaUiMath::CaptionOpacity(Seconds) : 1.f);
		SetVisibility(Seconds > 0.f ? EVisibility::HitTestInvisible : EVisibility::Collapsed);
	}

	void SetPaused(bool bPause)
	{
		if (bPaused == bPause) return;
		bPaused = bPause;
		if (bPause) PauseTime = FPlatformTime::Seconds();
		else EndTime += FPlatformTime::Seconds() - PauseTime;
	}

	virtual void Tick(const FGeometry& Geometry, const double CurrentTime, const float DeltaTime) override
	{
		SCompoundWidget::Tick(Geometry, CurrentTime, DeltaTime);
		if (bPaused) return;
		const float Left = static_cast<float>(EndTime - FPlatformTime::Seconds());
		if (Left <= 0.f) SetVisibility(EVisibility::Collapsed);
		else if (bFade) SetRenderOpacity(FZankaUiMath::CaptionOpacity(Left));
	}

private:
	bool bPaused = false;
	double PauseTime = 0.;
	double EndTime = 0.0;
	bool bFade = false;
};
