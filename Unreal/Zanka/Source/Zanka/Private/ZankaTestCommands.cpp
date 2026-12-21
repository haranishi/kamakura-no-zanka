// 試験用の命令: 画面部品を外から開く／閉じる、画面（UI を含む）を撮る、人の入力（キー・マウス）を本物と同じ経路で流す。出荷の動作では使わない。
//   zanka.ui.pause <0|1> [名前]   休止画面（設定つき）を開く／閉じる。名前を付けると、開いて 1.5 秒後に UI を含む画面を撮り、2.5 秒後に閉じる
//     （休止中はゲームの時計が止まるので、待ちは実時間の ticker で行う）
//   zanka.ui.curtain <名前>  読み込み中の幕を出し、0.5 秒後に UI を含む画面を撮り、1.5 秒後に消す
//   zanka.ui.shot <名前>    UI を含む画面を Saved/Evidence/<名前>.png へ撮る
//   zanka.keyseq <キー:秒> ...   キーを順に押して離す。キー名は UE の名前（W・LeftShift・Escape・E…）。「wait:秒」は待ち、「where:0」は位置の記録、「軸名=値:秒」はスティックなどの軸（例 Gamepad_LeftY=0.5:2）。実時間で進む（休止中も動く）
//   zanka.look <dx> <dy> <フレーム数>   マウスの動き（カウント）をフレームごとに流す
//   zanka.where            主人公の位置・速さ・向き・しゃがみを ZANKA_WHERE として記録する
//   zanka.cam <ピッチ度> [ヨー度]   カメラの向きを直接置く（試験用。ピッチは 0 が水平、負が見下ろし。横から動きを見るときに使う）
#include "Zanka.h"
#include "ZankaCharacter.h"
#include "ZankaUi.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "GameFramework/PlayerController.h"
#include "InputKeyEventArgs.h"
#include "InputCoreTypes.h"
#include "Kismet/GameplayStatics.h"
#include "HAL/PlatformTime.h"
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

namespace
{
	struct FKeyStep
	{
		FString Key;
		float Seconds = 0.f;
	};

	struct FKeyRun
	{
		int32 Index = -1;
		double Until = 0.;
		FKey Down;
		FKey Axis;
		float AxisValue = 0.f;
	};

	APlayerController* FirstController(UWorld* World)
	{
		return World ? UGameplayStatics::GetPlayerController(World, 0) : nullptr;
	}

	void LogWhere(UWorld* World)
	{
		APlayerController* PC = FirstController(World);
		const AZankaCharacter* Hero = PC ? Cast<AZankaCharacter>(PC->GetPawn()) : nullptr;
		if (!Hero) return;
		const UZankaUi* Ui = UiOf(World);
		UE_LOG(LogZanka, Display, TEXT("ZANKA_WHERE pos=(%.0f,%.0f,%.0f) speed=%.0f yaw=%.0f view_yaw=%.0f crouched=%d locked=%d paused=%d pause_ui=%d"),
			Hero->GetActorLocation().X, Hero->GetActorLocation().Y, Hero->GetActorLocation().Z, Hero->GetVelocity().Size2D(),
			Hero->GetActorRotation().Yaw, PC->GetControlRotation().Yaw, Hero->bIsCrouched ? 1 : 0, Hero->IsInputLocked() ? 1 : 0,
			UGameplayStatics::IsGamePaused(World) ? 1 : 0, Ui && Ui->IsPauseOpen() ? 1 : 0);
	}
}

static FAutoConsoleCommandWithWorldAndArgs ZankaKeySeq(TEXT("zanka.keyseq"), TEXT("<Key:seconds|wait:seconds> ... press and release keys in order on the player controller (tests)"),
	FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World)
	{
		TArray<FKeyStep> Steps;
		for (const FString& Arg : Args)
		{
			FString Key, Seconds;
			if (Arg.Split(TEXT(":"), &Key, &Seconds)) Steps.Add({Key, FCString::Atof(*Seconds)});
		}
		if (!World || Steps.IsEmpty()) return;
		const TWeakObjectPtr<UWorld> WeakWorld(World);
		const TSharedRef<FKeyRun> Run = MakeShared<FKeyRun>();
		FTSTicker::GetCoreTicker().AddTicker(FTickerDelegate::CreateLambda([WeakWorld, Steps, Run](float) -> bool
		{
			APlayerController* PC = FirstController(WeakWorld.Get());
			if (!PC) return false;
			const double Now = FPlatformTime::Seconds();
			if (Run->Index >= 0 && Now < Run->Until)
			{
				// 軸（スティック）は毎フレーム流す。流さないとその回の値は 0 になる。
				if (Run->Axis.IsValid()) PC->InputKey(FInputKeyEventArgs::CreateSimulated(Run->Axis, IE_Axis, Run->AxisValue));
				return true;
			}
			Run->Axis = FKey();
			if (Run->Down.IsValid())
			{
				PC->InputKey(FInputKeyEventArgs::CreateSimulated(Run->Down, IE_Released, 0.f));
				Run->Down = FKey();
			}
			if (!Steps.IsValidIndex(++Run->Index)) return false;
			const FKeyStep& Step = Steps[Run->Index];
			Run->Until = Now + Step.Seconds;
			if (Step.Key.Equals(TEXT("where"), ESearchCase::IgnoreCase))
			{
				LogWhere(WeakWorld.Get());
			}
			else if (Step.Key.Contains(TEXT("=")))
			{
				FString Name, Value;
				Step.Key.Split(TEXT("="), &Name, &Value);
				Run->Axis = FKey(*Name);
				Run->AxisValue = FCString::Atof(*Value);
				if (!Run->Axis.IsValid()) UE_LOG(LogZanka, Warning, TEXT("zanka.keyseq: unknown axis %s"), *Name);
			}
			else if (!Step.Key.Equals(TEXT("wait"), ESearchCase::IgnoreCase))
			{
				Run->Down = FKey(*Step.Key);
				if (Run->Down.IsValid())
				{
					PC->InputKey(FInputKeyEventArgs::CreateSimulated(Run->Down, IE_Pressed, 1.f));
				}
				else
				{
					UE_LOG(LogZanka, Warning, TEXT("zanka.keyseq: unknown key %s"), *Step.Key);
				}
			}
			return true;
		}), 0.f);
	}));

static FAutoConsoleCommandWithWorldAndArgs ZankaLook(TEXT("zanka.look"), TEXT("<dx> <dy> <frames> feed mouse movement (counts per frame) to the player controller (tests)"),
	FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World)
	{
		if (!World || Args.Num() < 3) return;
		const FVector Delta(FCString::Atof(*Args[0]), FCString::Atof(*Args[1]), 0.);
		const TWeakObjectPtr<UWorld> WeakWorld(World);
		const TSharedRef<int32> Frames = MakeShared<int32>(FMath::Max(1, FCString::Atoi(*Args[2])));
		FTSTicker::GetCoreTicker().AddTicker(FTickerDelegate::CreateLambda([WeakWorld, Delta, Frames](float Dt) -> bool
		{
			APlayerController* PC = FirstController(WeakWorld.Get());
			if (!PC) return false;
			// 本物のマウスと同じく、X と Y を別々の軸として流す（Mouse2D は PlayerInput が二つから組む）。
			FInputKeyEventArgs X = FInputKeyEventArgs::CreateSimulated(EKeys::MouseX, IE_Axis, static_cast<float>(Delta.X));
			FInputKeyEventArgs Y = FInputKeyEventArgs::CreateSimulated(EKeys::MouseY, IE_Axis, static_cast<float>(Delta.Y));
			X.DeltaTime = Y.DeltaTime = Dt;
			PC->InputKey(X);
			PC->InputKey(Y);
			return --(*Frames) > 0;
		}), 0.f);
	}));

static FAutoConsoleCommandWithWorldAndArgs ZankaCam(TEXT("zanka.cam"), TEXT("<pitchDeg> [yawDeg] set the camera control rotation (tests)"),
	FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World)
	{
		APlayerController* PC = FirstController(World);
		if (!PC || Args.Num() < 1) return;
		FRotator View = PC->GetControlRotation();
		View.Pitch = FCString::Atof(*Args[0]);
		if (Args.Num() > 1) View.Yaw = FCString::Atof(*Args[1]);
		PC->SetControlRotation(View);
	}));

static FAutoConsoleCommandWithWorldAndArgs ZankaWhere(TEXT("zanka.where"), TEXT("log the hero's position, speed, view yaw and stance (tests)"),
	FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>&, UWorld* World) { LogWhere(World); }));
