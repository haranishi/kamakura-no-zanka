// 試験用の命令: 画面部品を外から開く／閉じる、画面（UI を含む）を撮る、人の入力（キー・マウス）を本物と同じ経路で流す。出荷の動作では使わない。
//   zanka.ui.pause <0|1> [名前]   休止画面（設定つき）を開く／閉じる。名前を付けると、開いて 1.5 秒後に UI を含む画面を撮り、2.5 秒後に閉じる
//     （休止中はゲームの時計が止まるので、待ちは実時間の ticker で行う）
//   zanka.ui.curtain <名前>  読み込み中の幕を出し、0.5 秒後に UI を含む画面を撮り、1.5 秒後に消す
//   zanka.ui.shot <名前>    UI を含む画面を Saved/Evidence/<名前>.png へ撮る
//   zanka.keyseq <キー:秒> ...   キーを順に押して離す。キー名は UE の名前（W・LeftShift・Escape・E…）。「LeftShift+D:3」のように + でつなぐと同時押し。「wait:秒」は待ち、「where:0」は位置の記録、「軸名=値:秒」はスティックなどの軸（例 Gamepad_LeftY=0.5:2）。
//     エンジンの更新が刻む時間（FTSTicker の経過）で進むので、休止中も動き、-benchmark -fps=N の固定刻みでも画面の時間とそろう
//   zanka.rec <秒> <名前> [N=1] [UI=0]   今から <秒>（ゲームの時間）のあいだ、N 画面ごとに 1 枚を Saved/Evidence/rec_<名前>/f00000.png… へ撮る。-benchmark -fps=60 と N=2 で 30 コマ/秒の連続画像になる
//   zanka.look <dx> <dy> <フレーム数>   マウスの動き（カウント）をフレームごとに流す
//   zanka.where            主人公の位置・速さ・向き・しゃがみを ZANKA_WHERE として記録する
//   zanka.cam <ピッチ度> [ヨー度]   カメラの向きを直接置く（試験用。ピッチは 0 が水平、負が見下ろし。横から動きを見るときに使う）
//   zanka.goto <X> <Y> [ヨー度]   主人公を、その場所の地形の上へ置く（cm。X が北・Y が東。ヨーは北が 0・東が 90 で、視点もその向きにする）
//   zanka.sky <名前=値> …   光と空気をその場で変える（値はレベルに残らない。決まった値は map_looks.py へ書く）。
//     sun・fill・sky＝光の強さ、fog＝霧の濃さ、fall＝霧の高さによる減り、start＝霧が始まる距離 cm、ev＝露出、sat・con＝彩度と明暗の差、white＝白の基準の色温度
//   zanka.view <X> <Y> <Z> <ピッチ度> <ヨー度> <横の視野角度>   主人公と関係なく、カメラだけを置く。引数なしで主人公の後ろへ戻す
//   zanka.ready            材質と形の準備（コンパイル）と画像の読み込みが終わるまで、その場で止まって待つ。Mac が忙しいと、準備の前の市松模様のまま撮ってしまう
//   zanka.tour <行き先> …   6 秒おきに、地図（レベルの名前）・稽古場（arena）・来た地図（back）へ順に移る。休止画面のボタンと同じ関数を呼ぶ
#include "Zanka.h"
#include "ZankaArena.h"
#include "ZankaCharacter.h"
#include "ZankaSettings.h"
#include "ZankaSkeleton.h"
#include "ZankaUi.h"
#include "ZankaWalkBot.h"
#include "ZankaWorlds.h"
#include "Camera/CameraActor.h"
#include "Camera/CameraComponent.h"
#include "Camera/PlayerCameraManager.h"
#include "ContentStreaming.h"
#include "Components/DirectionalLightComponent.h"
#include "Components/ExponentialHeightFogComponent.h"
#include "Components/SkyLightComponent.h"
#include "Engine/PostProcessVolume.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "GameFramework/PlayerController.h"
#include "InputKeyEventArgs.h"
#include "InputCoreTypes.h"
#include "Kismet/GameplayStatics.h"
#include "HAL/PlatformTime.h"
#include "HAL/FileManager.h"
#include "Components/SkeletalMeshComponent.h"
#include "GameFramework/Character.h"
#include "Containers/Ticker.h"
#include "Engine/GameInstance.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "HAL/IConsoleManager.h"
#include "Misc/Paths.h"
#include "UObject/UObjectIterator.h"
#include "UnrealClient.h"
#if WITH_EDITOR
#include "AssetCompilingManager.h"
#endif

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
		double Clock = 0.;
		TArray<FKey> Downs;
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
		FTSTicker::GetCoreTicker().AddTicker(FTickerDelegate::CreateLambda([WeakWorld, Steps, Run](float Dt) -> bool
		{
			APlayerController* PC = FirstController(WeakWorld.Get());
			if (!PC) return false;
			Run->Clock += Dt;
			const double Now = Run->Clock;
			if (Run->Index >= 0 && Now < Run->Until)
			{
				// 軸（スティック）は毎フレーム流す。流さないとその回の値は 0 になる。
				if (Run->Axis.IsValid()) PC->InputKey(FInputKeyEventArgs::CreateSimulated(Run->Axis, IE_Axis, Run->AxisValue));
				return true;
			}
			Run->Axis = FKey();
			for (const FKey& Down : Run->Downs)
			{
				PC->InputKey(FInputKeyEventArgs::CreateSimulated(Down, IE_Released, 0.f));
			}
			Run->Downs.Reset();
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
				TArray<FString> Names;
				Step.Key.ParseIntoArray(Names, TEXT("+"));
				for (const FString& Name : Names)
				{
					const FKey Key(*Name);
					if (Key.IsValid())
					{
						Run->Downs.Add(Key);
						PC->InputKey(FInputKeyEventArgs::CreateSimulated(Key, IE_Pressed, 1.f));
					}
					else
					{
						UE_LOG(LogZanka, Warning, TEXT("zanka.keyseq: unknown key %s"), *Name);
					}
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

#if !UE_BUILD_SHIPPING
static FAutoConsoleCommandWithWorldAndArgs ZankaGoto(TEXT("zanka.goto"), TEXT("<x> <y> [yawDeg] put the hero on the ground there (tests)"),
	FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World)
	{
		APlayerController* PC = FirstController(World);
		auto* Hero = PC ? Cast<AZankaCharacter>(PC->GetPawn()) : nullptr;
		if (!Hero || Args.Num() < 2) return;
		if (!AZankaWalkBot::PutOnGround(*Hero, FVector2D(FCString::Atod(*Args[0]), FCString::Atod(*Args[1]))))
		{
			UE_LOG(LogZanka, Warning, TEXT("zanka.goto: そこに地形がありません"));
			return;
		}
		if (Args.Num() > 2)
		{
			const FRotator Facing(0., FCString::Atod(*Args[2]), 0.);
			Hero->SetActorRotation(Facing, ETeleportType::TeleportPhysics);
			PC->SetControlRotation(FRotator(-10., Facing.Yaw, 0.));
		}
		if (PC->PlayerCameraManager) PC->PlayerCameraManager->SetGameCameraCutThisFrame();
		LogWhere(World);
	}));

static FAutoConsoleCommandWithWorldAndArgs ZankaView(TEXT("zanka.view"), TEXT("[x y z pitchDeg yawDeg fovDeg] place a free camera, or return to the hero (tests)"),
	FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World)
	{
		APlayerController* PC = FirstController(World);
		if (!PC) return;
		const FName Tag(TEXT("Zanka:view"));
		for (TActorIterator<ACameraActor> It(World); It; ++It) if (It->ActorHasTag(Tag)) It->Destroy();
		if (Args.Num() < 6)
		{
			PC->SetViewTarget(PC->GetPawn());
			return;
		}
		double V[6];
		for (int32 I = 0; I < 6; ++I) V[I] = FCString::Atod(*Args[I]);
		auto* Camera = World->SpawnActor<ACameraActor>(FVector(V[0], V[1], V[2]), FRotator(V[3], V[4], 0.));
		if (!Camera) return;
		Camera->Tags.Add(Tag);
		Camera->GetCameraComponent()->SetFieldOfView(V[5]);
		Camera->GetCameraComponent()->bConstrainAspectRatio = false;
		PC->SetViewTarget(Camera);
	}));

static FAutoConsoleCommand ZankaReady(TEXT("zanka.ready"), TEXT("block until materials, meshes and textures are ready (tests)"),
	FConsoleCommandDelegate::CreateLambda([]
	{
		const double Start = FPlatformTime::Seconds();
#if WITH_EDITOR
		FAssetCompilingManager::Get().FinishAllCompilation();
#endif
		const int32 Left = IStreamingManager::Get().StreamAllResources(20.f);
		UE_LOG(LogZanka, Display, TEXT("ZANKA_READY seconds=%.1f left=%d"), FPlatformTime::Seconds() - Start, Left);
	}));

static FAutoConsoleCommandWithWorldAndArgs ZankaTour(TEXT("zanka.tour"), TEXT("<Level|arena|back> ... go to each place, 6 seconds apart (tests)"),
	FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World)
	{
		// 地図を移ると、世界の時計で待っている命令は消える。エンジンの時計で進める。
		const TWeakObjectPtr<UGameInstance> Game(World ? World->GetGameInstance() : nullptr);
		FTSTicker::GetCoreTicker().AddTicker(FTickerDelegate::CreateLambda([Game, Args, Next = 0](float) mutable
		{
			UWorld* Here = Game.IsValid() ? Game->GetWorld() : nullptr;
			if (!Here) return false;
			const FString To = Args.IsValidIndex(Next) ? Args[Next++] : FString();
			UE_LOG(LogZanka, Display, TEXT("ZANKA_TOUR at=%s next=%s"), *Here->GetMapName(), To.IsEmpty() ? TEXT("end") : *To);
			if (To == TEXT("arena") || To == TEXT("back")) AZankaArena::Travel(Here, To == TEXT("arena"));
			else ZankaWorlds::Travel(Here, ZankaWorlds::Find(To));
			return !To.IsEmpty();
		}), 6.f);
	}));

static FAutoConsoleCommandWithWorldAndArgs ZankaSky(TEXT("zanka.sky"), TEXT("<name=value> ... change light, fog and exposure for this session (tests)"),
	FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World)
	{
		if (!World) return;
		TMap<FString, float> Values;
		for (const FString& Arg : Args)
		{
			FString Key, Value;
			float Number = 0.f;
			if (Arg.Split(TEXT("="), &Key, &Value) && LexTryParseString(Number, *Value)) Values.Add(Key.ToLower(), Number);
			else UE_LOG(LogZanka, Warning, TEXT("zanka.sky: 読めない値 %s"), *Arg);
		}
		const auto With = [&Values](const TCHAR* Key, TFunctionRef<void(float)> Set) { if (const float* Value = Values.Find(Key)) Set(*Value); };
		for (TObjectIterator<UDirectionalLightComponent> It; It; ++It)
		{
			if (It->GetWorld() == World) With(It->IsUsedAsAtmosphereSunLight() ? TEXT("sun") : TEXT("fill"), [&It](float V) { It->SetIntensity(V); });
		}
		for (TObjectIterator<USkyLightComponent> It; It; ++It)
		{
			if (It->GetWorld() == World) With(TEXT("sky"), [&It](float V) { It->SetIntensity(V); });
		}
		for (TObjectIterator<UExponentialHeightFogComponent> It; It; ++It)
		{
			if (It->GetWorld() != World) continue;
			With(TEXT("fog"), [&It](float V) { It->SetFogDensity(V); });
			With(TEXT("fall"), [&It](float V) { It->SetFogHeightFalloff(V); });
			With(TEXT("start"), [&It](float V) { It->SetStartDistance(V); });
		}
		for (TActorIterator<APostProcessVolume> It(World); It; ++It)
		{
			if (!It->bUnbound) continue;
			FPostProcessSettings& Post = It->Settings;
			With(TEXT("ev"), [&Post](float V) { Post.bOverride_AutoExposureBias = true; Post.AutoExposureBias = V; });
			With(TEXT("sat"), [&Post](float V) { Post.bOverride_ColorSaturation = true; Post.ColorSaturation = FVector4(1., 1., 1., V); });
			With(TEXT("con"), [&Post](float V) { Post.bOverride_ColorContrast = true; Post.ColorContrast = FVector4(1., 1., 1., V); });
			With(TEXT("white"), [&Post](float V) { Post.bOverride_WhiteTemp = true; Post.WhiteTemp = V; });
		}
		UE_LOG(LogZanka, Display, TEXT("ZANKA_SKY %s"), *FString::Join(Args, TEXT(" ")));
	}));

static FAutoConsoleCommandWithWorldAndArgs ZankaChangeBody(TEXT("zanka.body"), TEXT("<ronin|manny|hero> 主人公の体と動きの組を一時的に切り替える"),
	FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World)
	{
		UZankaSettings* Settings = UZankaSettings::Get();
		if (Args.Num() != 1 || !Settings->SelectBody(FName(*Args[0])))
		{
			UE_LOG(LogZanka, Warning, TEXT("zanka.body <ronin|manny|hero>"));
			return;
		}
		auto* Hero = World ? Cast<AZankaCharacter>(UGameplayStatics::GetPlayerPawn(World, 0)) : nullptr;
		Settings->Apply(Hero);
		UE_LOG(LogZanka, Display, TEXT("ZANKA_BODY %s scale=%.3f"), *Settings->Body.ToString(), Settings->BodyScale);
	}));
#endif

static FAutoConsoleCommandWithWorldAndArgs ZankaRec(TEXT("zanka.rec"),
	TEXT("<seconds> <name> [everyNthFrame=1] [ui=0] save screenshots every N frames into Saved/Evidence/rec_<name>/ (tests)"),
	FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World)
	{
		if (!World || Args.Num() < 2 || !Args[0].IsNumeric()) return;
		const double Seconds = FCString::Atod(*Args[0]);
		const FString Dir = FPaths::ConvertRelativePathToFull(FPaths::ProjectSavedDir() / TEXT("Evidence") / (TEXT("rec_") + FPaths::MakeValidFileName(Args[1].Left(64), TEXT('_'))));
		const int32 Every = Args.Num() > 2 ? FMath::Max(1, FCString::Atoi(*Args[2])) : 1;
		const bool bUi = Args.Num() > 3 && FCString::Atoi(*Args[3]) != 0;
		IFileManager::Get().MakeDirectory(*Dir, true);
		struct FRec
		{
			int32 Tick = 0;
			int32 Saved = 0;
			double Clock = 0.;
		};
		const TSharedRef<FRec> Rec = MakeShared<FRec>();
		const TWeakObjectPtr<UWorld> WeakWorld(World);
		UE_LOG(LogZanka, Display, TEXT("ZANKA_REC start dir=%s seconds=%.2f every=%d"), *Dir, Seconds, Every);
		FTSTicker::GetCoreTicker().AddTicker(FTickerDelegate::CreateLambda([WeakWorld, Dir, Seconds, Every, bUi, Rec](float Dt) -> bool
		{
			if (Rec->Clock >= Seconds)
			{
				UE_LOG(LogZanka, Display, TEXT("ZANKA_REC_DONE frames=%d dir=%s"), Rec->Saved, *Dir);
				return false;
			}
			Rec->Clock += Dt;
			// 毎刻み、主人公の動きを 1 行で記録する（連続の滑らかさを数字で見る用）。骨は体の座標系、足だけは世界の座標も。
			if (const ACharacter* Hero = Cast<ACharacter>(UGameplayStatics::GetPlayerPawn(WeakWorld.Get(), 0)))
			{
				const USkeletalMeshComponent* Body = Hero->GetMesh();
				const FZankaSkeleton* Rig = FZankaSkeleton::Find(Body);
				if (!Rig)
				{
					UE_LOG(LogZanka, Warning, TEXT("ZANKA_REC 主人公の骨格を判別できません"));
					return false;
				}
				const auto Bone = [Body](FName Name) { return Body->GetBoneLocation(Name, EBoneSpaces::ComponentSpace); };
				const auto World3 = [Body](FName Name) { return Body->GetBoneLocation(Name, EBoneSpaces::WorldSpace); };
				const FVector P = Hero->GetActorLocation(), V = Hero->GetVelocity();
				const FVector H = Bone(Rig->Hips), Hd = Bone(Rig->Head()), LH = Bone(Rig->Hands[0]), RH = Bone(Rig->Hands[1]);
				const FVector LF = World3(Rig->Legs[0][2]), RF = World3(Rig->Legs[1][2]);
				UE_LOG(LogZanka, Display, TEXT("ZANKA_REC_TRACE t=%.4f dt=%.4f cap=%d p=%.2f,%.2f,%.2f v=%.1f,%.1f,%.1f yaw=%.2f hips=%.2f,%.2f,%.2f head=%.2f,%.2f,%.2f lh=%.2f,%.2f,%.2f rh=%.2f,%.2f,%.2f lf=%.2f,%.2f,%.2f rf=%.2f,%.2f,%.2f mv=%.0f,%.0f,%.2f,%.0f"),
					Rec->Clock, Dt, int32(Rec->Tick % Every == 0), P.X, P.Y, P.Z, V.X, V.Y, V.Z, Hero->GetActorRotation().Yaw,
					H.X, H.Y, H.Z, Hd.X, Hd.Y, Hd.Z, LH.X, LH.Y, LH.Z, RH.X, RH.Y, RH.Z, LF.X, LF.Y, LF.Z, RF.X, RF.Y, RF.Z,
					Hero->GetCharacterMovement()->MaxAcceleration, Hero->GetCharacterMovement()->BrakingDecelerationWalking,
					Hero->GetCharacterMovement()->GroundFriction, Hero->GetCharacterMovement()->MaxWalkSpeed);
			}
			if (Rec->Tick++ % Every == 0)
			{
				FScreenshotRequest::RequestScreenshot(FString::Printf(TEXT("%s/f%05d.png"), *Dir, Rec->Saved++), bUi, false);
			}
			return true;
		}), 0.f);
	}));
