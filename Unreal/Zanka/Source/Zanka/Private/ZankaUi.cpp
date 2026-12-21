#include "ZankaUi.h"

#include "Ui/ZankaBanner.h"
#include "Ui/ZankaPause.h"
#include "Ui/ZankaTimedPanel.h"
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
	TWeakObjectPtr<UGameViewportClient> Viewport;
	TWeakObjectPtr<APlayerController> InputOwner;
	bool bPreviousCursor = false;
	TSharedPtr<SOverlay> Root;
	TSharedPtr<STextBlock> Objective;
	TSharedPtr<STextBlock> Prompt;
	TSharedPtr<SZankaTimedPanel> Caption;
	TSharedPtr<SBox> Dialogue;
	TSharedPtr<SBox> BannerSlot;
	TSharedPtr<SBox> PauseSlot;
	TSharedPtr<SWidget> Banner;
	TSharedPtr<SWidget> Pause;
	TSharedPtr<SVerticalBox> ToastColumn;
	TArray<TSharedPtr<SZankaTimedPanel>> Toasts;
	TArray<FZankaUiButton> Choices;
	uint64 BannerId = 0;

	static FImpl* Get(UZankaUi& Ui)
	{
		if (!FApp::CanEverRender() || !GEngine || !GEngine->GameViewport || !FSlateApplication::IsInitialized())
			return nullptr;
		UGameViewportClient* Client = Ui.GetGameInstance()->GetGameViewportClient();
		if (!Client || !Client->Viewport) return nullptr;
		if (!Ui.Impl)
		{
			Ui.Impl = MakeShared<FImpl>();
			Ui.Impl->Attach(Client);
		}
		return Ui.Impl.Get();
	}

	void Attach(UGameViewportClient* Client)
	{
		using namespace ZankaWidgets;
		Viewport = Client;
		Objective = Label(FText::GetEmpty(), 20);
		Objective->SetWrapTextAt(640.f);
		Objective->SetVisibility(EVisibility::Collapsed);
		Prompt = Label(FText::GetEmpty(), 22);
		Prompt->SetWrapTextAt(980.f);
		Prompt->SetVisibility(EVisibility::Collapsed);

		// 下端から会話の実際の高さだけ字幕と促しを押し上げる。
		TSharedRef<SWidget> Hud = Fit(
			SNew(SOverlay)
			+ SOverlay::Slot().HAlign(HAlign_Left).VAlign(VAlign_Top).Padding(44.f, 32.f)
			[
				SNew(SBox).MaxDesiredWidth(640.f)[Objective.ToSharedRef()]
			]
			+ SOverlay::Slot().HAlign(HAlign_Center).VAlign(VAlign_Bottom).Padding(36.f, 28.f)
			[
				SNew(SVerticalBox)
				+ SVerticalBox::Slot().AutoHeight().HAlign(HAlign_Center)[Prompt.ToSharedRef()]
				+ SVerticalBox::Slot().AutoHeight().HAlign(HAlign_Center)[SAssignNew(Caption, SZankaTimedPanel)]
				+ SVerticalBox::Slot().AutoHeight().HAlign(HAlign_Center)
				[
					SAssignNew(Dialogue, SBox).Padding(FMargin(0.f, 12.f, 0.f, 0.f))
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
			+ SOverlay::Slot()[Notices];
		Client->AddViewportWidgetContent(Root.ToSharedRef(), 100);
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

	void RestoreInput()
	{
		if (APlayerController* PC = InputOwner.Get())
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

void UZankaUi::SetPrompt(const FText& Text)
{
	if (FImpl* View = FImpl::Get(*this))
	{
		View->Prompt->SetText(Text);
		View->Prompt->SetVisibility(Text.IsEmpty() ? EVisibility::Collapsed : EVisibility::HitTestInvisible);
	}
}

void UZankaUi::ShowBanner(const FText& Title, const FText& Body, const TArray<FZankaUiButton>& Buttons)
{
	if (Buttons.IsEmpty()) return;
	FImpl* View = FImpl::Get(*this);
	if (!View) return;
	APlayerController* PC = GetGameInstance()->GetFirstLocalPlayerController();
	if (!PC) return;

	const uint64 Id = ++View->BannerId;
	View->Choices = Buttons;
	View->Banner = ZankaWidgets::MakeBanner(Title, Body, Buttons,
		[Owner = TWeakObjectPtr<UZankaUi>(this), Id](int32 Index)
		{
			if (!Owner.IsValid() || !Owner->Impl || Owner->Impl->BannerId != Id) return;
			// 呼び出し中に次の幕を開いた場合、その幕を閉じない。
			auto Callback = MoveTemp(Owner->Impl->Choices[Index].Callback);
			if (Callback) Callback();
			if (Owner.IsValid() && Owner->Impl && Owner->Impl->BannerId == Id) Owner->HideBanner();
		});
	View->BannerSlot->SetContent(View->Banner.ToSharedRef());
	if (!View->Pause) View->Focus(PC, View->Banner);
}

void UZankaUi::HideBanner()
{
	if (!IsBannerOpen()) return;
	++Impl->BannerId;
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
	const AZankaCharacter* Hero = Cast<AZankaCharacter>(PC->GetPawn());
	if (Hero && Hero->bInputLocked) return;
	if (!UGameplayStatics::SetGamePaused(PC, true)) return;
	TSharedPtr<SWidget> InitialFocus;
	View->Pause = ZankaWidgets::MakePause(*this, InitialFocus);
	View->PauseSlot->SetContent(View->Pause.ToSharedRef());
	View->Focus(PC, InitialFocus);
}

void UZankaUi::HidePause()
{
	if (!IsPauseOpen()) return;
	Impl->PauseSlot->SetContent(SNullWidget::NullWidget);
	Impl->Pause.Reset();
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

void UZankaUi::Deinitialize()
{
	if (Impl)
	{
		HideBanner();
		HidePause();
		if (UGameViewportClient* Client = Impl->Viewport.Get())
		{
			Client->RemoveViewportWidgetContent(Impl->Root.ToSharedRef());
		}
		Impl.Reset();
	}
	Super::Deinitialize();
}
