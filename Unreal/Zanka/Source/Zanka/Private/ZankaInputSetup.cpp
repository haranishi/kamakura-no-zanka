#include "ZankaInputSetup.h"

#include "ZankaMotionMath.h"
#include "ZankaSettings.h"
#include "EnhancedActionKeyMapping.h"
#include "InputAction.h"
#include "InputCoreTypes.h"
#include "InputMappingContext.h"

FInputActionValue UZankaLookModifier::ModifyRaw_Implementation(const UEnhancedPlayerInput* PlayerInput,
	FInputActionValue CurrentValue, float DeltaTime)
{
	const UZankaSettings& S = *UZankaSettings::Get();
	FVector2D Axis = CurrentValue.Get<FVector2D>();
	// マウスの移動量にフレーム時間を掛けると感度が FPS に依存する。
	if (bPad)
	{
		const float Amount = FZankaMotionMath::StickResponse(Axis.Size(), S.PadDeadZone, S.PadExpo);
		Axis = Axis.GetSafeNormal() * (Amount * S.PadLookDegS * DeltaTime);
	}
	else
	{
		Axis *= S.MouseSensitivityDegPerCount;
		Axis.Y *= -1;
	}
	if (S.bInvertY) Axis.Y *= -1;
	return FInputActionValue(Axis);
}

void UZankaInputSetup::Build()
{
	Context = NewObject<UInputMappingContext>(this);
	auto MakeAction = [this](EInputActionValueType Type)
	{
		UInputAction* Action = NewObject<UInputAction>(this);
		Action->ValueType = Type;
		// 休止中の押し離しも追跡し、復帰時の押しっぱなしを抑止する。
		Action->bTriggerWhenPaused = true;
		return Action;
	};
	Move = MakeAction(EInputActionValueType::Axis2D);
	Look = MakeAction(EInputActionValueType::Axis2D);
	Move->AccumulationBehavior = EInputActionAccumulationBehavior::Cumulative;
	Run = MakeAction(EInputActionValueType::Boolean);
	Crouch = MakeAction(EInputActionValueType::Boolean);
	Attack = MakeAction(EInputActionValueType::Boolean);
	Thrust = MakeAction(EInputActionValueType::Boolean);
	Heavy = MakeAction(EInputActionValueType::Boolean);
	Guard = MakeAction(EInputActionValueType::Boolean);
	LockOn = MakeAction(EInputActionValueType::Boolean);
	Roll = MakeAction(EInputActionValueType::Boolean);
	Interact = MakeAction(EInputActionValueType::Boolean);
	Pause = MakeAction(EInputActionValueType::Boolean);

	auto MapDirection = [this](FKey Key, bool bVertical, bool bNegative)
	{
		FEnhancedActionKeyMapping& Mapping = Context->MapKey(Move, Key);
		if (bNegative) Mapping.Modifiers.Add(NewObject<UInputModifierNegate>(Context));
		if (bVertical)
		{
			auto* Swizzle = NewObject<UInputModifierSwizzleAxis>(Context);
			Swizzle->Order = EInputAxisSwizzle::YXZ;
			Mapping.Modifiers.Add(Swizzle);
		}
	};
	MapDirection(EKeys::W, true, false);
	MapDirection(EKeys::Up, true, false);
	MapDirection(EKeys::S, true, true);
	MapDirection(EKeys::Down, true, true);
	MapDirection(EKeys::A, false, true);
	MapDirection(EKeys::Left, false, true);
	MapDirection(EKeys::D, false, false);
	MapDirection(EKeys::Right, false, false);
	Context->MapKey(Move, EKeys::Gamepad_Left2D);

	Context->MapKey(Look, EKeys::Mouse2D).Modifiers.Add(NewObject<UZankaLookModifier>(Context));
	UZankaLookModifier* Pad = NewObject<UZankaLookModifier>(Context);
	Pad->bPad = true;
	Context->MapKey(Look, EKeys::Gamepad_Right2D).Modifiers.Add(Pad);

	Context->MapKey(Run, EKeys::LeftShift);
	Context->MapKey(Run, EKeys::Gamepad_LeftThumbstick);
	Context->MapKey(Crouch, EKeys::LeftControl);
	Context->MapKey(Crouch, EKeys::C);
	Context->MapKey(Crouch, EKeys::Gamepad_FaceButton_Right);
	Context->MapKey(Roll, EKeys::SpaceBar);
	Context->MapKey(Roll, EKeys::Gamepad_FaceButton_Left);
	Context->MapKey(Interact, EKeys::E);
	Context->MapKey(Interact, EKeys::Enter);
	Context->MapKey(Attack, EKeys::LeftMouseButton);
	Context->MapKey(Attack, EKeys::Gamepad_RightShoulder);
	Context->MapKey(Thrust, EKeys::RightMouseButton);
	Context->MapKey(Thrust, EKeys::Gamepad_RightTrigger);
	Context->MapKey(Heavy, EKeys::F);
	Context->MapKey(Heavy, EKeys::Gamepad_FaceButton_Top);
	Context->MapKey(Guard, EKeys::Q);
	Context->MapKey(Guard, EKeys::Gamepad_LeftShoulder);
	Context->MapKey(LockOn, EKeys::MiddleMouseButton);
	Context->MapKey(LockOn, EKeys::Tab);
	Context->MapKey(LockOn, EKeys::Gamepad_RightThumbstick);
	Context->MapKey(Interact, EKeys::Gamepad_FaceButton_Bottom);
	Context->MapKey(Pause, EKeys::Escape);
	Context->MapKey(Pause, EKeys::Gamepad_Special_Right);
}
