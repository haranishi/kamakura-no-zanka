#include "ZankaUi.h"

#include "Ui/ZankaBanner.h"
#include "Ui/ZankaPause.h"
#include "Ui/ZankaTimedPanel.h"
#include "Ui/ZankaUiMath.h"
#include "Ui/ZankaWidgets.h"
#include "ZankaCharacter.h"
#include "ZankaSettings.h"
#include "Engine/Engine.h"
#include "Engine/GameInstance.h"
#include "Engine/GameViewportClient.h"
#include "Framework/Application/SlateApplication.h"
#include "GameFramework/PlayerController.h"
#include "Kismet/GameplayStatics.h"
#include "Misc/App.h"
#include "Widgets/SBoxPanel.h"
#include "Widgets/SNullWidget.h"
#include "Widgets/SOverlay.h"

struct UZankaUi::FImpl
{
	static constexpr float DialogueBottomPadding = 28.f;
	static constexpr float DialogueTopPadding = 12.f;

	TWeakObjectPtr<UGameViewportClient> Viewport;
	TWeakObjectPtr<APlayerController> InputOwner;
	FDelegateHandle ActivationHandle;
	bool bPreviousCursor = false;
	TSharedPtr<SOverlay> Root;
	TSharedPtr<STextBlock> Objective;
	TSharedPtr<STextBlock> Prompt;
	SOverlay::FOverlaySlot* TextSlot = nullptr;
	struct FHealth
	{
		TSharedPtr<SBox> Row;
		TSharedPtr<SBox> Fill;
		TSharedPtr<STextBlock> Value;
		int32 Current = -1;
		int32 Limit = 0;

		TSharedRef<SWidget> Build(const TCHAR* Name, FLinearColor Color)
		{
			using namespace ZankaWidgets;
			Value = Label(FText::GetEmpty(), 15);
			SAssignNew(Row, SBox).Visibility(EVisibility::Collapsed)
			[
				Panel(SNew(SVerticalBox)
					+ SVerticalBox::Slot().AutoHeight()
					[
						SNew(SHorizontalBox)
						+ SHorizontalBox::Slot().FillWidth(1.f)[Label(FText::FromString(Name), 15)]
						+ SHorizontalBox::Slot().AutoWidth()[Value.ToSharedRef()]
					]
					+ SVerticalBox::Slot().AutoHeight().Padding(0.f, 4.f, 0.f, 0.f)
					[
						SNew(SBox).WidthOverride(232.f).HeightOverride(7.f)
						[
							SNew(SBorder).BorderImage(FCoreStyle::Get().GetBrush(TEXT("WhiteBrush")))
							.BorderBackgroundColor(Edge()).Padding(0.f).HAlign(HAlign_Left)
							[
								SAssignNew(Fill, SBox)
								[
									SNew(SBorder).BorderImage(FCoreStyle::Get().GetBrush(TEXT("WhiteBrush")))
									.BorderBackgroundColor(Color).Padding(0.f)
								]
							]
						]
					], 264.f, FMargin(14.f, 9.f))
			];
			return Row.ToSharedRef();
		}

		void Update(int32 HP, int32 Max)
		{
			if (Current == HP && Limit == Max) return;
			Current = HP;
			Limit = Max;
			const bool bVisible = HP >= 0 && Max > 0;
			Row->SetVisibility(bVisible ? EVisibility::HitTestInvisible : EVisibility::Collapsed);
			if (!bVisible) return;
			Value->SetText(FText::FromString(FString::Printf(TEXT("%d / %d"), HP, Max)));
			Fill->SetWidthOverride(232.f * FMath::Clamp(float(HP) / Max, 0.f, 1.f));
		}
	};
	FHealth PlayerHealth;
	FHealth EnemyHealth;
	TSharedPtr<SZankaTimedPanel> Caption;
	TSharedPtr<SBox> Dialogue;
	TSharedPtr<SBox> BannerSlot;
	TSharedPtr<SBox> PauseSlot;
	TSharedPtr<SWidget> Banner;
	TSharedPtr<SWidget> Pause;
	TSharedPtr<SWidget> PauseFocus;
	TSharedPtr<SVerticalBox> ToastColumn;
	TArray<TSharedPtr<SZankaTimedPanel>> Toasts;
	TArray<FZankaUiButton> Choices;
	// 読み込み中の幕。ビューポートが替わると FImpl が作り直されるので、描画側が読む値は共有にしておく。
	TSharedRef<float> CurtainAlpha = MakeShared<float>(0.f);
	TSharedPtr<SBox> CurtainSlot;
	TSharedPtr<STextBlock> CurtainText;
	float CurtainFade = 0.f;
	float CurtainFadeTotal = 1.f;
	bool bCurtain = false;

	static FImpl* Get(UZankaUi& Ui)
	{
		if (!FApp::CanEverRender() || !GEngine || !GEngine->GameViewport || !FSlateApplication::IsInitialized())
			return nullptr;
		UGameViewportClient* Client = Ui.GetGameInstance()->GetGameViewportClient();
		if (!Client || !Client->Viewport) return nullptr;
		if (Ui.Impl && Ui.Impl->Viewport.Get() != Client)
		{
			// 会話や幕は変化した時しか送られないので、表示中の内容と残り時間を引き継ぐ。
			Ui.Impl->Detach();
			Ui.Impl = MakeShared<FImpl>(MoveTemp(*Ui.Impl));
			Ui.Impl->Attach(Ui, Client);
			if (APlayerController* PC = Ui.Impl->InputOwner.Get())
				Ui.Impl->Focus(PC, Ui.Impl->Pause ? Ui.Impl->PauseFocus : Ui.Impl->Banner);
		}
		if (!Ui.Impl)
		{
			Ui.Impl = MakeShared<FImpl>();
			Ui.Impl->Attach(Ui, Client);
		}
		return Ui.Impl.Get();
	}

	void Detach()
	{
		if (ActivationHandle.IsValid())
		{
			if (FSlateApplication::IsInitialized())
				FSlateApplication::Get().OnApplicationActivationStateChanged().Remove(ActivationHandle);
			ActivationHandle.Reset();
		}
		if (UGameViewportClient* Client = Viewport.Get())
			Client->RemoveViewportWidgetContent(Root.ToSharedRef());
		Viewport.Reset();
	}

	void Attach(UZankaUi& Ui, UGameViewportClient* Client)
	{
		Viewport = Client;
		if (!Root) BuildRoot();
		Client->AddViewportWidgetContent(Root.ToSharedRef(), 100);
		if (!ActivationHandle.IsValid() && FSlateApplication::IsInitialized())
		{
			const TWeakObjectPtr<UZankaUi> Owner(&Ui);
			ActivationHandle = FSlateApplication::Get().OnApplicationActivationStateChanged().AddLambda(
				[Owner](const bool bIsActive)
				{
					if (!bIsActive || !Owner.IsValid() || !Owner->Impl) return;
					FImpl& View = *Owner->Impl;
					const TSharedPtr<SWidget> Target = View.Pause ? View.PauseFocus : View.Banner;
					if (!Target) return;
					APlayerController* PC = View.InputOwner.Get();
					if (!IsValid(PC) && Owner->GetGameInstance())
						PC = Owner->GetGameInstance()->GetFirstLocalPlayerController();
					if (IsValid(PC)) View.Focus(PC, Target);
					if (FSlateApplication::IsInitialized())
						FSlateApplication::Get().SetKeyboardFocus(Target, EFocusCause::SetDirectly);
				});
		}
	}

	void BuildRoot()
	{
		using namespace ZankaWidgets;
		Objective = Label(FText::GetEmpty(), 20);
		Objective->SetWrapTextAt(640.f);
		Objective->SetVisibility(EVisibility::Collapsed);
		Prompt = Label(FText::GetEmpty(), 22);
		Prompt->SetWrapTextAt(980.f);
		Prompt->SetVisibility(EVisibility::Collapsed);

		// 下端から会話の実際の高さだけ字幕と促しを押し上げる。
		TSharedRef<SWidget> Hud = Fit(
			SNew(SOverlay)
			+ SOverlay::Slot().HAlign(HAlign_Left).VAlign(VAlign_Bottom).Padding(44.f, 32.f)
			[PlayerHealth.Build(TEXT("体力"), Paper())]
			+ SOverlay::Slot().HAlign(HAlign_Center).VAlign(VAlign_Top).Padding(44.f, 32.f)
			[EnemyHealth.Build(TEXT("敵"), Accent())]
			+ SOverlay::Slot().HAlign(HAlign_Left).VAlign(VAlign_Top).Padding(44.f, 32.f)
			[
				SNew(SBox).MaxDesiredWidth(640.f)[Objective.ToSharedRef()]
			]
			+ SOverlay::Slot().Expose(TextSlot).HAlign(HAlign_Center).VAlign(VAlign_Bottom).Padding(36.f, DialogueBottomPadding)
			[
				SNew(SVerticalBox)
				+ SVerticalBox::Slot().AutoHeight().HAlign(HAlign_Center)[Prompt.ToSharedRef()]
				+ SVerticalBox::Slot().AutoHeight().HAlign(HAlign_Center)[SAssignNew(Caption, SZankaTimedPanel)]
				+ SVerticalBox::Slot().AutoHeight().HAlign(HAlign_Center)
				[
					SAssignNew(Dialogue, SBox).Padding(FMargin(0.f, DialogueTopPadding, 0.f, 0.f))
				]
			]);
		Hud->SetVisibility(EVisibility::HitTestInvisible);
		Dialogue->SetVisibility(EVisibility::Collapsed);

		TSharedRef<SWidget> Notices = Fit(
			SNew(SBox).HAlign(HAlign_Right).VAlign(VAlign_Top).Padding(FMargin(44.f, 32.f))
			[SAssignNew(ToastColumn, SVerticalBox)]);
		Notices->SetVisibility(EVisibility::HitTestInvisible);
		Root = SNew(SOverlay).Visibility(EVisibility::SelfHitTestInvisible)
			+ SOverlay::Slot()[Hud]
			+ SOverlay::Slot()[SAssignNew(BannerSlot, SBox).Visibility(EVisibility::SelfHitTestInvisible)]
			+ SOverlay::Slot()[SAssignNew(PauseSlot, SBox).Visibility(EVisibility::SelfHitTestInvisible)]
			+ SOverlay::Slot()[Notices]
			+ SOverlay::Slot()[BuildCurtain()];
	}

	TSharedRef<SWidget> BuildCurtain()
	{
		using namespace ZankaWidgets;
		const TSharedRef<float> Alpha = CurtainAlpha;
		const FLinearColor Text = Paper();
		SAssignNew(CurtainText, STextBlock).Font(Font(24))
			.ColorAndOpacity_Lambda([Alpha, Text] { return FLinearColor(Text.R, Text.G, Text.B, *Alpha); });
		SAssignNew(CurtainSlot, SBox).Visibility(EVisibility::Collapsed)
		[
			SNew(SBorder).BorderImage(FCoreStyle::Get().GetBrush(TEXT("WhiteBrush"))).Padding(0.f)
			.BorderBackgroundColor_Lambda([Alpha] { return FLinearColor(0.f, 0.f, 0.f, *Alpha); })
			[
				Fit(SNew(SBox).HAlign(HAlign_Center).VAlign(VAlign_Center)[CurtainText.ToSharedRef()])
			]
		];
		return CurtainSlot.ToSharedRef();
	}

	void Focus(APlayerController* PC, TSharedPtr<SWidget> Target)
	{
		if (!InputOwner.IsValid())
		{
			InputOwner = PC;
			bPreviousCursor = PC->bShowMouseCursor;
		}
		PC->FlushPressedKeys();
		PC->SetShowMouseCursor(true);
		FInputModeUIOnly Mode;
		Mode.SetWidgetToFocus(Target);
		Mode.SetLockMouseToViewportBehavior(EMouseLockMode::DoNotLock);
		PC->SetInputMode(Mode);
	}

	void RestoreInput(APlayerController* Fallback = nullptr)
	{
		APlayerController* PC = InputOwner.Get();
		if (!PC) PC = Fallback;
		if (PC)
		{
			PC->FlushPressedKeys();
			PC->SetShowMouseCursor(bPreviousCursor);
			PC->SetInputMode(FInputModeGameOnly());
		}
		InputOwner.Reset();
	}
};

void UZankaUi::ShowDialogue(const FText& Speaker, const FText& Body, bool bLast)
{
	using namespace ZankaWidgets;
	FImpl* View = FImpl::Get(*this);
	if (!View) return;
	View->Caption->SetVisibility(EVisibility::Collapsed);
	View->Dialogue->SetContent(Panel(
		SNew(SBox).WidthOverride(984.f)
		[
			SNew(SVerticalBox)
			+ SVerticalBox::Slot().AutoHeight()[Label(Speaker, 22, Accent())]
			+ SVerticalBox::Slot().AutoHeight().Padding(0.f, 8.f)
			[
				SNew(STextBlock).Font(Font(26)).ColorAndOpacity(Paper()).Text(Body).WrapTextAt(984.f)
			]
			+ SVerticalBox::Slot().AutoHeight().HAlign(HAlign_Right)
			[
				SNew(SHorizontalBox)
				+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(0.f, 0.f, 22.f, 0.f)
				[Label(FText::FromString(TEXT("E ・ Enter ・ クリック ・ パッド A")), 16)]
				+ SHorizontalBox::Slot().AutoWidth()
				[Label(FText::FromString(bLast ? TEXT("■ 閉じる") : TEXT("▼ 送る")), 19, Accent())]
			]
		], 1056.f, FMargin(36.f, 18.f)));
	View->Dialogue->SetVisibility(EVisibility::HitTestInvisible);
}

void UZankaUi::HideDialogue()
{
	if (Impl) Impl->Dialogue->SetVisibility(EVisibility::Collapsed);
}

float UZankaUi::DialogueBottomRatio() const
{
	if (Impl && Impl->Dialogue && Impl->Dialogue->GetVisibility() != EVisibility::Collapsed)
	{
		const float Height = static_cast<float>(Impl->Dialogue->GetDesiredSize().Y);
		if (Height > FImpl::DialogueTopPadding)
		{
			const float Ratio = (FImpl::DialogueBottomPadding + Height - FImpl::DialogueTopPadding)
				/ ZankaWidgets::LogicalHeight;
			return FMath::Clamp(Ratio, .15f, .5f);
		}
	}
	return FZankaUiMath::DefaultDialogueBottomRatio;
}

void UZankaUi::ShowCaption(const FText& Speaker, const FText& Body, float Seconds)
{
	using namespace ZankaWidgets;
	FImpl* View = FImpl::Get(*this);
	if (!View) return;
	const FText Line = Speaker.IsEmpty() ? Body : FText::Format(
		FText::FromString(TEXT("{0}　{1}")), Speaker, Body);
	View->Caption->Show(Panel(
		SNew(STextBlock).Text(Line).Font(Font(22)).ColorAndOpacity(Paper())
		.WrapTextAt(876.f).Justification(ETextJustify::Center),
		924.f, FMargin(24.f, 10.f)), Seconds, true);
}

void UZankaUi::SetObjective(const FText& Text)
{
	if (FImpl* View = FImpl::Get(*this))
	{
		View->Objective->SetText(Text);
		View->Objective->SetVisibility(Text.IsEmpty() ? EVisibility::Collapsed : EVisibility::HitTestInvisible);
	}
}

void UZankaUi::HideCaption()
{
	if (Impl) Impl->Caption->SetVisibility(EVisibility::Collapsed);
}

void UZankaUi::SetHealth(int32 HeroHP, int32 HeroMax, int32 TargetHP, int32 TargetMax)
{
	if (FImpl* View = FImpl::Get(*this))
	{
		View->PlayerHealth.Update(HeroHP, HeroMax);
		View->EnemyHealth.Update(TargetHP, TargetMax);
		// 長い手引きは左下の体力の枠に重なるので、枠が出ている間は枠の上へ逃がす。
		View->TextSlot->SetPadding(FMargin(36.f, HeroHP >= 0 && HeroMax > 0 ? 96.f : FImpl::DialogueBottomPadding));
	}
}

void UZankaUi::SetPrompt(const FText& Text)
{
	if (FImpl* View = FImpl::Get(*this))
	{
		View->Prompt->SetText(Text);
		View->Prompt->SetVisibility(Text.IsEmpty() ? EVisibility::Collapsed : EVisibility::HitTestInvisible);
	}
}

bool UZankaUi::ShowBanner(const FText& Title, const FText& Body, const TArray<FZankaUiButton>& Buttons)
{
	if (Buttons.IsEmpty()) return false;
	FImpl* View = FImpl::Get(*this);
	if (!View) return false;
	APlayerController* PC = GetGameInstance()->GetFirstLocalPlayerController();
	if (!IsValid(PC)) return false;

	const uint64 Id = ++BannerId;
	View->Choices = Buttons;
	View->Banner = ZankaWidgets::MakeBanner(Title, Body, Buttons,
		[Owner = TWeakObjectPtr<UZankaUi>(this), Id](int32 Index)
		{
			if (!Owner.IsValid() || !Owner->Impl || Owner->BannerId != Id) return;
			// 呼び出し中に次の幕を開いた場合、その幕を閉じない。
			auto Callback = MoveTemp(Owner->Impl->Choices[Index].Callback);
			if (Callback) Callback();
			if (Owner.IsValid() && Owner->Impl && Owner->BannerId == Id) Owner->HideBanner();
		});
	View->BannerSlot->SetContent(View->Banner.ToSharedRef());
	if (!View->Pause) View->Focus(PC, View->Banner);
	return true;
}

void UZankaUi::HideBanner()
{
	if (!IsBannerOpen()) return;
	++BannerId;
	Impl->Choices.Reset();
	Impl->BannerSlot->SetContent(SNullWidget::NullWidget);
	Impl->Banner.Reset();
	if (!Impl->Pause) Impl->RestoreInput();
}

bool UZankaUi::IsBannerOpen() const
{
	return Impl && Impl->Banner.IsValid();
}

void UZankaUi::ShowPause()
{
	if (IsPauseOpen() || IsBannerOpen()) return;
	FImpl* View = FImpl::Get(*this);
	if (!View) return;
	APlayerController* PC = GetGameInstance()->GetFirstLocalPlayerController();
	if (!PC || UGameplayStatics::IsGamePaused(PC)) return;
	AZankaCharacter* Hero = Cast<AZankaCharacter>(PC->GetPawn());
	if (Hero && Hero->bInputLocked) return;
	if (!UGameplayStatics::SetGamePaused(PC, true)) return;
	if (Hero) Hero->CancelSword();
	View->Caption->SetPaused(true);
	View->Pause = ZankaWidgets::MakePause(*this, View->PauseFocus);
	View->PauseSlot->SetContent(View->Pause.ToSharedRef());
	View->Focus(PC, View->PauseFocus);
}

void UZankaUi::HidePause()
{
	if (!IsPauseOpen()) return;
	Impl->PauseSlot->SetContent(SNullWidget::NullWidget);
	Impl->Pause.Reset();
	Impl->PauseFocus.Reset();
	Impl->Caption->SetPaused(false);
	UZankaSettings::Get()->SaveToDisk();
	APlayerController* PC = Impl->InputOwner.Get();
	if (PC) UGameplayStatics::SetGamePaused(PC, false);
	if (PC && Impl->Banner) Impl->Focus(PC, Impl->Banner);
	else Impl->RestoreInput();
}

bool UZankaUi::IsPauseOpen() const
{
	return Impl && Impl->Pause.IsValid();
}

void UZankaUi::ShowCurtain(const FText& Message)
{
	FImpl* View = FImpl::Get(*this);
	if (!View) return;
	*View->CurtainAlpha = 1.f;
	View->CurtainFade = 0.f;
	View->bCurtain = true;
	View->CurtainText->SetText(Message);
	View->CurtainSlot->SetVisibility(EVisibility::HitTestInvisible);
}

void UZankaUi::HideCurtain(float FadeSeconds)
{
	if (!IsCurtainUp()) return;
	if (FadeSeconds <= 0.f)
	{
		*Impl->CurtainAlpha = 0.f;
		Impl->CurtainSlot->SetVisibility(EVisibility::Collapsed);
		Impl->bCurtain = false;
		return;
	}
	Impl->CurtainFade = Impl->CurtainFadeTotal = FadeSeconds;
}

void UZankaUi::TickCurtain(float DeltaSeconds)
{
	if (!IsCurtainUp() || Impl->CurtainFade <= 0.f) return;
	Impl->CurtainFade -= DeltaSeconds;
	*Impl->CurtainAlpha = FMath::Clamp(Impl->CurtainFade / Impl->CurtainFadeTotal, 0.f, 1.f);
	if (Impl->CurtainFade <= 0.f) HideCurtain(0.f);
}

bool UZankaUi::IsCurtainUp() const
{
	return Impl && Impl->bCurtain;
}

void UZankaUi::ShowToast(const FText& Text, float Seconds)
{
	using namespace ZankaWidgets;
	if (Text.IsEmpty() || Seconds <= 0.f) return;
	FImpl* View = FImpl::Get(*this);
	if (!View) return;
	auto& Toasts = View->Toasts;
	Toasts.RemoveAll([](const TSharedPtr<SZankaTimedPanel>& Item)
	{
		return Item->GetVisibility() == EVisibility::Collapsed;
	});
	if (Toasts.Num() == 3) Toasts.RemoveAt(0);
	TSharedRef<SZankaTimedPanel> Notice = SNew(SZankaTimedPanel);
	Notice->Show(Panel(SNew(STextBlock).Text(Text).Font(Font(18)).ColorAndOpacity(Paper())
		.WrapTextAt(400.f), 440.f, FMargin(20.f, 12.f)), Seconds, false);
	Toasts.Add(Notice);
	View->ToastColumn->ClearChildren();
	for (const auto& Item : Toasts)
	{
		View->ToastColumn->AddSlot().AutoHeight().HAlign(HAlign_Right).Padding(0.f, 4.f)[Item.ToSharedRef()];
	}
}

void UZankaUi::RefreshViewport()
{
	if (Impl && Impl->Viewport.Get() != GetGameInstance()->GetGameViewportClient())
		FImpl::Get(*this);
}

void UZankaUi::ResetForWorldEnd(APlayerController* EndingController)
{
	if (!Impl) return;
	if (IsPauseOpen())
	{
		UZankaSettings::Get()->SaveToDisk();
		APlayerController* PC = Impl->InputOwner.Get();
		if (!PC) PC = EndingController;
		if (PC) PC->SetPause(false);
	}
	if (IsPauseOpen() || IsBannerOpen()) Impl->RestoreInput(EndingController);
	++BannerId;
	Impl->Detach();
	Impl.Reset();
}

void UZankaUi::Deinitialize()
{
	ResetForWorldEnd();
	Super::Deinitialize();
}
