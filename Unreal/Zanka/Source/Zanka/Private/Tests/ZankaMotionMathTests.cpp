#include "ZankaMotionMath.h"
#include "ZankaPlayerController.h"
#include "ZankaSettings.h"
#include <limits>

#if WITH_DEV_AUTOMATION_TESTS
#include "Misc/AutomationTest.h"

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaAcceleration, "Zanka.MotionMath.Acceleration",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaAcceleration::RunTest(const FString& Parameters)
{
	TestEqual(TEXT("100 ms acceleration cap"), FZankaMotionMath::ApproachSpeed(0, 380, 1200, 1600, .1f), 120.f);
	TestEqual(TEXT("No overshoot"), FZankaMotionMath::ApproachSpeed(370, 380, 1200, 1600, .1f), 380.f);
	TestEqual(TEXT("Paused"), FZankaMotionMath::ApproachSpeed(70, 380, 1200, 1600, 0), 70.f);
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaStopping, "Zanka.MotionMath.StoppingTime",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaStopping::RunTest(const FString& Parameters)
{
	float Speed = 380.f;
	for (int32 Frame = 0; Frame < 14; ++Frame)
	{
		Speed = FZankaMotionMath::ApproachSpeed(Speed, 0, 1200, 1600, 1.f / 60);
	}
	TestTrue(TEXT("Still moving at 14/60 s"), Speed > 0.f && Speed < 7.f);
	TestEqual(TEXT("Stopped at 15/60 s"), FZankaMotionMath::ApproachSpeed(Speed, 0, 1200, 1600, 1.f / 60), 0.f);
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaCameraInside, "Zanka.MotionMath.CameraInsideBody",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaCameraInside::RunTest(const FString& Parameters)
{
	const UZankaSettings& S = *UZankaSettings::Get();
	const FVector Center(1000., 2000., 300.);
	const FVector Pushed = Center + S.CameraShoulderOffsetCm;
	TestTrue(TEXT("壁に押し切られたカメラは体の中"), AZankaPlayerController::IsInsideBody(Pushed, Center, 88.));
	TestFalse(TEXT("ふだんの距離は体の外"), AZankaPlayerController::IsInsideBody(Pushed - FVector(S.CameraDistanceCm, 0., 0.), Center, 88.));
	TestFalse(TEXT("半歩うしろまでは主人公を映す"), AZankaPlayerController::IsInsideBody(Pushed - FVector(60., 0., 0.), Center, 88.));
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaStrayKey, "Zanka.Input.StrayKey",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaStrayKey::RunTest(const FString& Parameters)
{
	const FKey Control = EKeys::LeftControl;
	TestTrue(TEXT("窓が後ろのとき、ほかのアプリで押した修飾キーは捨てる"), AZankaPlayerController::IsStrayKey(Control, IE_Pressed, false, false));
	TestTrue(TEXT("押しっぱなしの知らせも捨てる"), AZankaPlayerController::IsStrayKey(Control, IE_Repeat, false, false));
	TestFalse(TEXT("窓が前なら受け取る"), AZankaPlayerController::IsStrayKey(Control, IE_Pressed, false, true));
	TestFalse(TEXT("離した知らせは、窓が後ろでも受け取る"), AZankaPlayerController::IsStrayKey(Control, IE_Released, false, false));
	TestFalse(TEXT("試験で作ったキーは、窓が無くても通す"), AZankaPlayerController::IsStrayKey(Control, IE_Pressed, true, false));
	TestFalse(TEXT("パッドは、窓が後ろでも受け取る"), AZankaPlayerController::IsStrayKey(EKeys::Gamepad_FaceButton_Bottom, IE_Pressed, false, false));
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaStrideScale, "Zanka.MotionMath.StrideScale",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaStrideScale::RunTest(const FString& Parameters)
{
	TestEqual(TEXT("歩きの速さでは歩きの補正"), FZankaMotionMath::StrideScale(150, 150, 380, .9f, 1.1f), .9f);
	TestEqual(TEXT("走りの速さでは走りの補正"), FZankaMotionMath::StrideScale(380, 150, 380, .9f, 1.1f), 1.1f);
	TestEqual(TEXT("間は直線でつなぐ"), FZankaMotionMath::StrideScale(265, 150, 380, .9f, 1.1f), 1.f, .0001f);
	TestEqual(TEXT("歩きより遅くても歩きの補正"), FZankaMotionMath::StrideScale(0, 150, 380, .9f, 1.1f), .9f);
	TestEqual(TEXT("走りより速くても走りの補正"), FZankaMotionMath::StrideScale(900, 150, 380, .9f, 1.1f), 1.1f);
	TestEqual(TEXT("範囲が逆なら歩きの補正のまま"), FZankaMotionMath::StrideScale(300, 380, 150, .9f, 1.1f), .9f);
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaTurn, "Zanka.MotionMath.ShortestTurn",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaTurn::RunTest(const FString& Parameters)
{
	TestEqual(TEXT("Cross +180"), FZankaMotionMath::TurnToward(179, -175, 30, .1f), -178.f);
	TestEqual(TEXT("Cross -180"), FZankaMotionMath::TurnToward(-179, 175, 30, .1f), 178.f);
	TestEqual(TEXT("Stop on target"), FZankaMotionMath::TurnToward(-179, 179, 540, .1f), 179.f);
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaSmoothTurn, "Zanka.MotionMath.SmoothTurn",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaSmoothTurn::RunTest(const FString& Parameters)
{
	const float Dt = 1.f / 60;
	const float Rate = 400.f, Accel = 4000.f, Ease = .06f;
	// 起こりはなだらか: 最初の 1 コマで出る角速度は、角加速度×Dt まで。
	float Vel = 0.f;
	const float First = FZankaMotionMath::SmoothTurn(0.f, 90.f, Vel, Rate, Accel, Ease, Dt);
	TestTrue(TEXT("First frame is gentle"), Vel > 0.f && Vel <= Accel * Dt + .01f && First > 0.f && First < 2.f);

	// 90 度: 行き過ぎず、角速度は上限内、1 コマの角速度の変化は角加速度×Dt 以内で、1 秒以内に目標へ着いて止まる。
	float Yaw = 0.f, PrevVel = 0.f, MaxYaw = 0.f, MaxStep = 0.f, MaxVel = 0.f;
	Vel = 0.f;
	int32 Frame = 0;
	for (; Frame < 60; ++Frame)
	{
		Yaw = FZankaMotionMath::SmoothTurn(Yaw, 90.f, Vel, Rate, Accel, Ease, Dt);
		MaxYaw = FMath::Max(MaxYaw, Yaw);
		MaxVel = FMath::Max(MaxVel, FMath::Abs(Vel));
		if (Vel != 0.f) MaxStep = FMath::Max(MaxStep, FMath::Abs(Vel - PrevVel));
		PrevVel = Vel;
	}
	TestTrue(TEXT("No overshoot"), MaxYaw <= 90.f + .001f);
	TestTrue(TEXT("Rate limit"), MaxVel <= Rate + .01f);
	TestTrue(TEXT("Acceleration limit"), MaxStep <= Accel * Dt + .01f);
	TestEqual(TEXT("Arrives"), Yaw, 90.f);
	TestEqual(TEXT("Stopped"), Vel, 0.f);

	// 反対向き（±180 をまたぐ）: 近いほうへ回る。目標が 179 度で今 -179 度なら 2 度だけ負へ。
	Vel = 0.f;
	Yaw = -179.f;
	for (int32 I = 0; I < 40; ++I) Yaw = FZankaMotionMath::SmoothTurn(Yaw, 179.f, Vel, Rate, Accel, Ease, Dt);
	TestTrue(TEXT("Short way round"), FMath::Abs(FMath::FindDeltaAngleDegrees(Yaw, 179.f)) < .01f);

	// 動いている最中に向きが逆になっても、角速度は滑らかに変わる（1 コマの変化が角加速度×Dt 以内）。
	Vel = 0.f;
	Yaw = 0.f;
	PrevVel = 0.f;
	MaxStep = 0.f;
	for (int32 I = 0; I < 30; ++I)
	{
		Yaw = FZankaMotionMath::SmoothTurn(Yaw, I < 8 ? 120.f : -60.f, Vel, Rate, Accel, Ease, Dt);
		MaxStep = FMath::Max(MaxStep, FMath::Abs(Vel - PrevVel));
		PrevVel = Vel;
	}
	TestTrue(TEXT("Reversal stays smooth"), MaxStep <= Accel * Dt + .01f);
	// 止まった時刻 0 では動かさない。
	Vel = 55.f;
	TestEqual(TEXT("Paused"), FZankaMotionMath::SmoothTurn(10.f, 80.f, Vel, Rate, Accel, Ease, 0.f), 10.f);
	// 数でない値や無限大が入っても、角速度の状態を汚さない。
	Vel = 55.f;
	const float NotNumber = std::numeric_limits<float>::quiet_NaN();
	TestEqual(TEXT("NaN の時間は動かさず状態を捨てる"), FZankaMotionMath::SmoothTurn(10.f, 80.f, Vel, Rate, Accel, Ease, NotNumber), 10.f);
	TestEqual(TEXT("NaN の後は角速度 0"), Vel, 0.f);
	Vel = NotNumber;
	const float After = FZankaMotionMath::SmoothTurn(0.f, 90.f, Vel, Rate, Accel, Ease, Dt);
	TestTrue(TEXT("壊れた角速度から立ち直る"), FMath::IsFinite(After) && FMath::IsFinite(Vel) && After > 0.f);
	// 0.2 秒の引っかかり（大きな Dt）でも行き過ぎない。
	Vel = 0.f;
	Yaw = FZankaMotionMath::SmoothTurn(0.f, 90.f, Vel, Rate, Accel, Ease, .2f);
	TestTrue(TEXT("引っかかりでも行き過ぎない"), Yaw >= 0.f && Yaw <= 90.f);
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaDeadZone, "Zanka.MotionMath.DeadZone",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaDeadZone::RunTest(const FString& Parameters)
{
	TestEqual(TEXT("On boundary"), FZankaMotionMath::StickResponse(-.15f, .15f, 1.6f), 0.f);
	TestEqual(TEXT("Saturated"), FZankaMotionMath::StickResponse(1.2f, .15f, 1.6f), 1.f);
	TestTrue(TEXT("Signed curve"), FMath::IsNearlyEqual(FZankaMotionMath::StickResponse(-.6f, .2f, 2), -.25f, .0001f));
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaRunThreshold, "Zanka.MotionMath.RunThreshold",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaRunThreshold::RunTest(const FString& Parameters)
{
	FZankaGaitTuning Tuning;
	Tuning.bStick = true;
	TestEqual(TEXT("Below threshold"), FZankaMotionMath::GaitSpeed(.8f, false, false, Tuning), 120.f);
	TestEqual(TEXT("At threshold"), FZankaMotionMath::GaitSpeed(.9f, false, false, Tuning), 450.f);
	TestEqual(TEXT("Run pressed"), FZankaMotionMath::GaitSpeed(.5f, true, false, Tuning), 250.f);
	Tuning.RunSpeedCm = 380.f;
	TestEqual(TEXT("旧速度の設定も使える"), FZankaMotionMath::GaitSpeed(.9f, false, false, Tuning), 342.f);
	TestEqual(TEXT("旧速度での半押し"), FZankaMotionMath::GaitSpeed(.5f, true, false, Tuning), 190.f);
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaCrouch, "Zanka.MotionMath.Crouch",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaCrouch::RunTest(const FString& Parameters)
{
	FZankaGaitTuning Tuning;
	Tuning.bStick = true;
	TestEqual(TEXT("Overrides run"), FZankaMotionMath::GaitSpeed(1, true, true, Tuning), 90.f);
	TestEqual(TEXT("Partial tilt"), FZankaMotionMath::GaitSpeed(.5f, false, true, Tuning), 45.f);
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaKeyboard, "Zanka.MotionMath.Keyboard",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaKeyboard::RunTest(const FString& Parameters)
{
	const FZankaGaitTuning Tuning;
	TestEqual(TEXT("Diagonal walk"), FZankaMotionMath::GaitSpeed(1.414f, false, false, Tuning), 150.f);
	TestEqual(TEXT("Shift"), FZankaMotionMath::GaitSpeed(1, true, false, Tuning), 500.f);
	TestEqual(TEXT("Released"), FZankaMotionMath::GaitSpeed(0, true, false, Tuning), 0.f);
	return true;
}
IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaConversationYaw, "Zanka.MotionMath.ConversationYaw",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaConversationYaw::RunTest(const FString& Parameters)
{
	const FVector2D Hero(0, 0);
	// 相手が真北（方位 0°）。今の向きに近い側へずらす。
	TestEqual(TEXT("Near +offset side"), FZankaMotionMath::ConversationYaw(Hero, FVector2D(300, 0), 10.f, 35.f), 35.f);
	TestEqual(TEXT("Near -offset side"), FZankaMotionMath::ConversationYaw(Hero, FVector2D(300, 0), -20.f, 35.f), -35.f);
	// 方位 170° の相手を、180° の向きから見る。+35° は -155°（折り返す）で、25° の差。
	TestEqual(TEXT("Wraps around 180"), FZankaMotionMath::ConversationYaw(Hero, FVector2D(-296.1f, 52.2f), 180.f, 35.f), -155.f, .5f);
	// 二人がほぼ同じ位置なら、向きを変えない。
	TestEqual(TEXT("Keeps yaw when overlapping"), FZankaMotionMath::ConversationYaw(Hero, FVector2D(10, 10), 77.f, 35.f), 77.f);
	// ずらした向きから見ても、相手は主人公の真後ろに隠れない（視線の横ずれが人の太さ 35cm より大きい）。
	const float Yaw = FZankaMotionMath::ConversationYaw(Hero, FVector2D(150, 0), 0.f, 35.f);
	const float Arm = 350.f;
	const FVector2D Forward(FMath::Cos(FMath::DegreesToRadians(Yaw)), FMath::Sin(FMath::DegreesToRadians(Yaw)));
	const FVector2D Camera = -Forward * Arm;
	const FVector2D Sight = (FVector2D(150, 0) - Camera).GetSafeNormal();
	const float Lateral = FMath::Abs(FVector2D::CrossProduct(Sight, Hero - Camera));
	TestTrue(TEXT("Focus is not hidden by the hero"), Lateral > 35.f);
	return true;
}

#endif
