// 試験用の命令: 画面部品を外から開く／閉じる、画面（UI を含む）を撮る。出荷の動作では使わない。
//   zanka.ui.pause <0|1> [名前]   休止画面（設定つき）を開く／閉じる。名前を付けると、開いて 1.5 秒後に UI を含む画面を撮り、2.5 秒後に閉じる
//     （休止中はゲームの時計が止まるので、待ちは実時間の ticker で行う）
//   zanka.ui.curtain <名前>  読み込み中の幕を出し、0.5 秒後に UI を含む画面を撮り、1.5 秒後に消す
//   zanka.ui.shot <名前>    UI を含む画面を Saved/Evidence/<名前>.png へ撮る
#include "Zanka.h"
#include "ZankaUi.h"
#include "Containers/Ticker.h"
#include "Engine/GameInstance.h"
#include "Engine/World.h"
#include "HAL/IConsoleManager.h"
#include "Misc/Paths.h"
#include "UnrealClient.h"

static UZankaUi* UiOf(UWorld* World)
{
	return World && World->GetGameInstance() ? World->GetGameInstance()->GetSubsystem<UZankaUi>() : nullptr;
}

static void ShotNow(const FString& Name)
{
	const FString File = FPaths::ConvertRelativePathToFull(FPaths::ProjectSavedDir() / TEXT("Evidence") / (Name + TEXT(".png")));
	FScreenshotRequest::RequestScreenshot(File, true, false);
	UE_LOG(LogZanka, Display, TEXT("ZANKA_SHOT_UI %s"), *File);
}

static FAutoConsoleCommandWithWorldAndArgs ZankaUiPause(TEXT("zanka.ui.pause"), TEXT("<0|1> [shotName] open/close the pause screen (tests)"),
	FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World)
	{
		UZankaUi* Ui = UiOf(World);
		if (!Ui || Args.Num() < 1) return;
		if (FCString::Atoi(*Args[0]) == 0)
		{
			Ui->HidePause();
			return;
		}
		Ui->ShowPause();
		if (Args.Num() < 2) return;
		const FString Name = Args[1];
		const TWeakObjectPtr<UZankaUi> WeakUi(Ui);
		FTSTicker::GetCoreTicker().AddTicker(FTickerDelegate::CreateLambda([Name](float) { ShotNow(Name); return false; }), 1.5f);
		FTSTicker::GetCoreTicker().AddTicker(FTickerDelegate::CreateLambda([WeakUi](float) { if (WeakUi.IsValid()) WeakUi->HidePause(); return false; }), 2.5f);
	}));

static FAutoConsoleCommandWithWorldAndArgs ZankaUiShot(TEXT("zanka.ui.shot"), TEXT("<name> screenshot including the UI (tests)"),
	FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld*)
	{
		if (Args.Num() >= 1) ShotNow(Args[0]);
	}));

static FAutoConsoleCommandWithWorldAndArgs ZankaUiCurtain(TEXT("zanka.ui.curtain"), TEXT("<shotName> show the loading curtain, shoot it, hide it (tests)"),
	FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World)
	{
		UZankaUi* Ui = UiOf(World);
		if (!Ui || Args.Num() < 1) return;
		Ui->ShowCurtain(FText::FromString(TEXT("読み込み中　残り 26（初回は時間がかかります）")));
		const FString Name = Args[0];
		const TWeakObjectPtr<UZankaUi> WeakUi(Ui);
		FTSTicker::GetCoreTicker().AddTicker(FTickerDelegate::CreateLambda([Name](float) { ShotNow(Name); return false; }), .5f);
		FTSTicker::GetCoreTicker().AddTicker(FTickerDelegate::CreateLambda([WeakUi](float) { if (WeakUi.IsValid()) WeakUi->HideCurtain(.5f); return false; }), 1.5f);
	}));
