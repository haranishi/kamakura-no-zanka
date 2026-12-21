// 検証用: 指定した秒数のあとに画面を1枚撮る（zanka.shot.at <待ち秒> <名前> [横x縦]）。
// 保存先は Saved/Evidence/shot_<名前>.png。ExecCmds から並べて呼ぶと、歩いている途中の画が撮れる。
#include "Zanka.h"
#include "Engine/Engine.h"
#include "Engine/World.h"
#include "GameFramework/PlayerController.h"
#include "HAL/IConsoleManager.h"
#include "Misc/Paths.h"
#include "TimerManager.h"

static FAutoConsoleCommandWithWorldAndArgs ZankaShotAt(TEXT("zanka.shot.at"),
	TEXT("DelaySeconds Name [WxH] - saves Saved/Evidence/shot_<Name>.png after the delay"),
	FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World)
	{
		if (!World || Args.Num() < 2 || !Args[0].IsNumeric())
		{
			UE_LOG(LogZanka, Warning, TEXT("zanka.shot.at <delaySeconds> <name> [WxH]"));
			return;
		}
		const FString Name = FPaths::MakeValidFileName(Args[1].Left(64), TEXT('_'));
		const FString Resolution = Args.Num() > 2 ? Args[2] : TEXT("1920x1080");
		const FString File = FPaths::ConvertRelativePathToFull(FPaths::Combine(
			FPaths::ProjectSavedDir(), TEXT("Evidence"), FString::Printf(TEXT("shot_%s.png"), *Name)));
		const TWeakObjectPtr<UWorld> WeakWorld(World);
		FTimerHandle Handle; // タイマーはワールドが持つので、ハンドルは持たなくてよい
		World->GetTimerManager().SetTimer(Handle, FTimerDelegate::CreateLambda([WeakWorld, File, Resolution]()
		{
			if (UWorld* Live = WeakWorld.Get())
			{
				// HighResShot は画面（ビューポート）の側で処理されるので、操作者のコンソール経由で送る。
				const FString Command = FString::Printf(TEXT("HighResShot %s filename=\"%s\""), *Resolution, *File);
				if (APlayerController* PC = Live->GetFirstPlayerController())
				{
					PC->ConsoleCommand(Command);
				}
				else
				{
					GEngine->Exec(Live, *Command);
				}
				UE_LOG(LogZanka, Display, TEXT("ZANKA_SHOT %s"), *File);
			}
		}), FMath::Max(0.1f, FCString::Atof(*Args[0])), false);
	}));

// 検証用: 指定した秒数のあとに、任意のコンソールコマンドを1つ実行する（zanka.at <待ち秒> <コマンド…>）。
// 例: zanka.at 20 ProfileGPU / zanka.at 5 csvprofile start。コマンドの引数は半角スペースでそのまま続ける。
static FAutoConsoleCommandWithWorldAndArgs ZankaAtCommand(TEXT("zanka.at"),
	TEXT("DelaySeconds Command... - runs a console command after the delay"),
	FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World)
	{
		if (!World || Args.Num() < 2 || !Args[0].IsNumeric())
		{
			UE_LOG(LogZanka, Warning, TEXT("zanka.at <delaySeconds> <console command...>"));
			return;
		}
		FString Command;
		for (int32 i = 1; i < Args.Num(); ++i)
		{
			Command += (i > 1 ? TEXT(" ") : TEXT("")) + Args[i];
		}
		const TWeakObjectPtr<UWorld> WeakWorld(World);
		FTimerHandle Handle;
		World->GetTimerManager().SetTimer(Handle, FTimerDelegate::CreateLambda([WeakWorld, Command]()
		{
			if (UWorld* Live = WeakWorld.Get())
			{
				UE_LOG(LogZanka, Display, TEXT("ZANKA_AT %s"), *Command);
				if (APlayerController* PC = Live->GetFirstPlayerController())
				{
					PC->ConsoleCommand(Command);
				}
				else
				{
					GEngine->Exec(Live, *Command);
				}
			}
		}), FMath::Max(0.1f, FCString::Atof(*Args[0])), false);
	}));
