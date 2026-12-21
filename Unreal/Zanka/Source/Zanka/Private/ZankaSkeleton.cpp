#include "ZankaSkeleton.h"

#include "Components/SkeletalMeshComponent.h"
#include "Engine/SkeletalMesh.h"
#include "ReferenceSkeleton.h"

namespace
{
FZankaLeanBone SpineBone(FName Name, float Weight)
{
	return {Name, Weight, Weight, Weight, 0.f, Weight};
}

FZankaLeanBone NeckBone(FName Name, float Weight)
{
	return {Name, -.35f * Weight, -.45f * Weight, -.45f * Weight, .35f * Weight, 0.f};
}
}

const FZankaSkeleton* FZankaSkeleton::Find(const FReferenceSkeleton& Ref)
{
	static const FZankaSkeleton Manny = {
		TEXT("root"), TEXT("pelvis"),
		{{TEXT("thigh_l"), TEXT("calf_l"), TEXT("foot_l"), TEXT("ball_l")},
		 {TEXT("thigh_r"), TEXT("calf_r"), TEXT("foot_r"), TEXT("ball_r")}},
		{TEXT("lowerarm_l"), TEXT("lowerarm_r")}, {TEXT("hand_l"), TEXT("hand_r")},
		{SpineBone(TEXT("spine_01"), .2f), SpineBone(TEXT("spine_02"), .2f), SpineBone(TEXT("spine_03"), .2f),
		 SpineBone(TEXT("spine_04"), .2f), SpineBone(TEXT("spine_05"), .2f),
		 NeckBone(TEXT("neck_01"), .5f), NeckBone(TEXT("neck_02"), .5f),
		 {TEXT("head"), -.40f, -.45f, -.45f, .65f, 0.f}}
	};
	static const FZankaSkeleton Hero = {
		TEXT("Hips"), TEXT("Hips"),
		{{TEXT("LeftUpLeg"), TEXT("LeftLeg"), TEXT("LeftFoot"), TEXT("LeftToeBase")},
		 {TEXT("RightUpLeg"), TEXT("RightLeg"), TEXT("RightFoot"), TEXT("RightToeBase")}},
		{TEXT("LeftForeArm"), TEXT("RightForeArm")}, {TEXT("LeftHand"), TEXT("RightHand")},
		{SpineBone(TEXT("Spine02"), .30f), SpineBone(TEXT("Spine01"), .35f), SpineBone(TEXT("Spine"), .35f),
		 NeckBone(TEXT("neck"), 1.f), {TEXT("Head"), -.40f, -.45f, -.45f, .65f, 0.f}}
	};
	for (const FZankaSkeleton* Rig : {&Manny, &Hero})
	{
		if (Ref.FindBoneIndex(Rig->Hips) != INDEX_NONE && Ref.FindBoneIndex(Rig->Legs[0][0]) != INDEX_NONE)
			return Rig;
	}
	return nullptr;
}

const FZankaSkeleton* FZankaSkeleton::Find(const USkeletalMeshComponent* Mesh)
{
	const USkeletalMesh* Asset = Mesh ? Mesh->GetSkeletalMeshAsset() : nullptr;
	return Asset ? Find(Asset->GetRefSkeleton()) : nullptr;
}
