#include "ZankaSettings.h"
#include "ZankaSkeleton.h"

#if WITH_DEV_AUTOMATION_TESTS
#include "Animation/AnimSequence.h"
#include "Animation/BlendSpace.h"
#include "Engine/SkeletalMesh.h"
#include "Materials/MaterialInterface.h"
#include "Misc/AutomationTest.h"
#include "PhysicsEngine/PhysicsAsset.h"
#include "ReferenceSkeleton.h"

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaSkeletonTest, "Zanka.Body.Skeleton",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaSkeletonTest::RunTest(const FString&)
{
	UZankaSettings* Settings = NewObject<UZankaSettings>(GetTransientPackage());
	Settings->SelectBody(TEXT("manny"));
	USkeletalMesh* Manny = Settings->DefaultBodyMesh.LoadSynchronous();
	Settings->SelectBody(TEXT("hero"));
	USkeletalMesh* Hero = Settings->DefaultBodyMesh.LoadSynchronous();
	if (!TestTrue(TEXT("両方の体を読み込める"), Manny && Hero && Manny != Hero)) return false;
	for (USkeletalMesh* Body : {Manny, Hero})
	{
		const bool bManny = Body == Manny;
		const FReferenceSkeleton& Ref = Body->GetRefSkeleton();
		const FReferenceSkeleton& Other = (bManny ? Hero : Manny)->GetRefSkeleton();
		const FZankaSkeleton* Rig = FZankaSkeleton::Find(Ref);
		if (!TestTrue(TEXT("体から骨格を判別する"), Rig && Rig->IsManny() == bManny)) return false;
		TSet<FName> Seen;
		auto Check = [&](FName Bone)
		{
			const int32 Index = Ref.FindBoneIndex(Bone);
			TestTrue(*FString::Printf(TEXT("%s に %s がある"), *Body->GetName(), *Bone.ToString()), Index != INDEX_NONE);
			// 頭だけは大文字と小文字の違いしかなく、FName では同じになる。
			if (Bone != Rig->Head()) TestTrue(TEXT("別の骨格の名前が混ざらない"), Other.FindBoneIndex(Bone) == INDEX_NONE);
			TestFalse(TEXT("別の部位の骨を使い回さない"), Seen.Contains(Bone));
			Seen.Add(Bone);
			return Index;
		};
		auto CheckChild = [&](FName Bone, int32 Parent)
		{
			const int32 Index = Check(Bone);
			if (Index != INDEX_NONE) TestEqual(TEXT("親から子へ直列につながる"), Ref.GetParentIndex(Index), Parent);
			return Index;
		};
		const int32 Root = CheckChild(Rig->Root, INDEX_NONE);
		const int32 Hips = bManny ? CheckChild(Rig->Hips, Root) : Root;
		for (int32 Side = 0; Side < 2; ++Side)
		{
			int32 Parent = Hips;
			for (FName Bone : Rig->Legs[Side]) Parent = CheckChild(Bone, Parent);
			CheckChild(Rig->Hands[Side], Check(Rig->Forearms[Side]));
		}
		TestEqual(TEXT("背骨から頭までの本数"), Rig->Upper.Num(), bManny ? 8 : 5);
		float Pitch = 0.f, Roll = 0.f, Twist = 0.f, Limit = 0.f, Lead = 0.f;
		int32 Parent = Hips;
		for (const FZankaLeanBone& Bone : Rig->Upper)
		{
			Parent = CheckChild(Bone.Name, Parent);
			if (Bone.Limit > 0.f)
			{
				Pitch += Bone.Pitch;
				Roll += Bone.Roll;
				Twist += Bone.Twist;
				Limit += Bone.Limit;
			}
			Lead += Bone.Lead;
		}
		TestEqual(TEXT("背骨の前傾の合計"), Pitch, 1.f, .0001f);
		TestEqual(TEXT("背骨の内傾の合計"), Roll, 1.f, .0001f);
		TestEqual(TEXT("背骨の捻りの合計"), Twist, 1.f, .0001f);
		TestEqual(TEXT("折れの補正の合計"), Limit, 1.f, .0001f);
		TestEqual(TEXT("首と頭の先行の合計"), Lead, 1.f, .0001f);
	}
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaBodySwitchTest, "Zanka.Body.Switch",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaBodySwitchTest::RunTest(const FString&)
{
	// 設定の原本と保存ファイルを変えず、往復して前の組の値が残らないことを確かめる。
	UZankaSettings* S = NewObject<UZankaSettings>(GetTransientPackage());
	for (FName Name : {FName(TEXT("manny")), FName(TEXT("hero")), FName(TEXT("manny"))})
	{
		const bool bManny = Name == TEXT("manny");
		TestTrue(TEXT("体を切り替える"), S->SelectBody(Name) && S->Body == Name);
		USkeletalMesh* Body = S->DefaultBodyMesh.LoadSynchronous();
		UBlendSpace* Blend = S->LocomotionBlendSpace.LoadSynchronous();
		if (!TestTrue(TEXT("体と歩行の骨格が合う"), Body && Blend && Body->GetSkeleton() == Blend->GetSkeleton())) return false;
		auto Matches = [Body](const TSoftObjectPtr<UAnimSequence>& Path)
		{
			UAnimSequence* Clip = Path.LoadSynchronous();
			return Clip && Clip->GetSkeleton() == Body->GetSkeleton() && Clip->GetPlayLength() > 0.f;
		};
		TestTrue(TEXT("屈み歩きと転がりが体に合う"), Matches(S->CrouchWalk) && Matches(S->RollDodge));
		TestEqual(TEXT("縮尺"), S->BodyScale, bManny ? .92f : 1.f);
		TestEqual(TEXT("足を留める速さ"), S->FootPlantSpeedCmS, bManny ? 40.f : 25.f);
		TestEqual(TEXT("前方向"), S->BodyYawOffsetDeg, bManny ? -90.f : 0.f);
		TestTrue(TEXT("持ち方"), S->bKatanaRightHand == bManny);
		TestTrue(TEXT("転がりは約 1 秒"), S->RollDodge.Get() && S->RollPlayRate > 0.f &&
			FMath::Abs(S->RollDodge.Get()->GetPlayLength() / S->RollPlayRate - 1.f) < .1f);
		if (bManny)
		{
			TestTrue(TEXT("屈み待機と布の材質がある"), Matches(S->CrouchIdle) && S->BodyMaterial.LoadSynchronous());
			TestEqual(TEXT("標準の屈み歩き"), S->CrouchPlayRate, 1.36f);
			TestTrue(TEXT("旧体の斬りを持ち越さない"), S->SwordGuard.IsNull() && S->SwordCutA.IsNull() && S->SwordCutB.IsNull());
			TestTrue(TEXT("右手からの位置"), S->KatanaHandOffsetCm.Equals(FVector(-.851, 5.176, -21.027), .001));
			TestTrue(TEXT("右手からの向き"), S->KatanaHandRotation.Equals(FRotator(-6.026, -84.075, 78.334), .001));
		}
		else
		{
			TestTrue(TEXT("材質と屈み待機を持ち越さない"), S->BodyMaterial.IsNull() && S->CrouchIdle.IsNull());
			TestTrue(TEXT("構えと斬りが体に合う"), Matches(S->SwordGuard) && Matches(S->SwordCutA) && Matches(S->SwordCutB));
			TestEqual(TEXT("従来の屈み歩き"), S->CrouchPlayRate, 1.148f);
			TestEqual(TEXT("従来の転がりは全区間で進む"), S->RollTravelS, 0.f);
		}
	}
	const auto CanFlash = [this](const UMaterialInterface* Material)
	{
		float Flash = -1.f;
		TestTrue(TEXT("斬られた合図を出せて、ふだんは光らない"),
			Material && Material->GetScalarParameterValue(FName(TEXT("Flash")), Flash) && Flash == 0.f);
	};
	// 衣装の体は、形と材質だけが違い、動きと刀の位置は標準の体から引き継ぐ。
	// 値が何もかも違う体から切り替える。標準の体から切り替えると、引き継がずに残っただけでも合格してしまう。
	const auto Blend = S->LocomotionBlendSpace;
	const FVector Hand = S->KatanaHandOffsetCm;
	const double Hip = S->SayaMouthCm.Y;
	S->SelectBody(TEXT("hero"));
	TestTrue(TEXT("衣装の体を選ぶ"), S->SelectBody(TEXT("ronin")) && S->Body == TEXT("ronin"));
	TestTrue(TEXT("動きと刀を引き継ぐ"), S->LocomotionBlendSpace == Blend && S->KatanaHandOffsetCm.Equals(Hand)
		&& S->bKatanaRightHand && S->BodyScale == .92f && S->CrouchPlayRate == 1.36f);
	TestTrue(TEXT("空にした材質は引き継がない"), S->BodyMaterial.IsNull() && S->FoeBodyMaterial.IsNull());
	for (const auto& Path : {S->DefaultBodyMesh, S->FoeBodyMesh})
	{
		const USkeletalMesh* Body = Path.LoadSynchronous();
		if (!TestTrue(TEXT("衣装の体が標準の骨格に載る"), Body && Body->GetSkeleton() == Blend.LoadSynchronous()->GetSkeleton())) return false;
		const FZankaSkeleton* Rig = FZankaSkeleton::Find(Body->GetRefSkeleton());
		TestTrue(TEXT("標準の体として戦える"), Rig && Rig->IsManny());
		TestNotNull(TEXT("倒れるときの物理がある"), Body->GetPhysicsAsset());
		for (const FSkeletalMaterial& Slot : Body->GetMaterials()) CanFlash(Slot.MaterialInterface);
	}
	TestTrue(TEXT("敵は主人公と別の衣装"), S->FoeBodyMesh != S->DefaultBodyMesh);
	TestTrue(TEXT("張り出した裾のぶん、鞘を外（左）へ差す"), S->SayaMouthCm.Y < Hip - 1.);
	S->SelectBody(TEXT("manny"));
	CanFlash(S->BodyMaterial.LoadSynchronous());
	CanFlash(S->FoeBodyMaterial.LoadSynchronous());
	TestTrue(TEXT("敵の色は組ごとに持つ"), S->FoeBodyMesh.IsNull() && !S->FoeBodyMaterial.IsNull());
	TestFalse(TEXT("未知の体は拒む"), S->SelectBody(TEXT("unknown")));
	TestTrue(TEXT("拒んでも元の組のまま"), S->Body == TEXT("manny") && S->bKatanaRightHand);
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaRunSpeedMigrationTest, "Zanka.Body.RunSpeedMigration",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaRunSpeedMigrationTest::RunTest(const FString&)
{
	UZankaSettings* Saved = NewObject<UZankaSettings>(GetTransientPackage());
	Saved->Version = 3;
	Saved->RunSpeedCm = 380.f;
	TestTrue(TEXT("旧版から移す"), Saved->MigrateSavedValues());
	TestEqual(TEXT("旧既定を新しい走速へ"), Saved->RunSpeedCm, 500.f);
	Saved->Version = 3;
	Saved->RunSpeedCm = 425.f;
	Saved->MigrateSavedValues();
	TestEqual(TEXT("利用者の走速は残す"), Saved->RunSpeedCm, 425.f);
	Saved->RunSpeedCm = 380.f;
	TestFalse(TEXT("移行後に選んだ旧速度は変更しない"), Saved->MigrateSavedValues());
	TestEqual(TEXT("再適用しても同じ"), Saved->RunSpeedCm, 380.f);
	return true;
}
#endif
