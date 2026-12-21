#pragma once

#include "CoreMinimal.h"
#include "ReferenceSkeleton.h"

class USkeletalMeshComponent;

// 骨の順は腰から頭へ。首と頭は逆へ戻し、曲がっても視線を安定させる。
struct FZankaLeanBone
{
	FName Name;
	float Pitch, Roll, Twist, Lead, Limit;
};

struct ZANKA_API FZankaSkeleton
{
	FName Root;
	FName Hips;
	// 左・右の順。脚は腿、すね、足首、つま先。
	FName Legs[2][4];
	FName Forearms[2];
	FName Hands[2];
	TArray<FZankaLeanBone> Upper;

	FName Head() const { return Upper.Last().Name; }
	bool IsManny() const { return Root != Hips; }
	static const FZankaSkeleton* Find(const FReferenceSkeleton& Ref);
	static const FZankaSkeleton* Find(const USkeletalMeshComponent* Mesh);
};
