#pragma once

#include "CoreMinimal.h"
#include "Subsystems/WorldSubsystem.h"
#include "ZankaMakeWay.generated.h"

class UInstancedStaticMeshComponent;

/** 町の人 1 人ぶんのよけ方。水平の位置だけを扱い、世界には触れない。長さは cm。 */
struct ZANKA_API FZankaStepAside
{
	/** 主人公の通り道からあける隔たり。通し版の heroGap と同じ。 */
	static constexpr double GapCm = 85.;
	/** 体どうしが重なる手前の隔たり。よけるのが間に合わないときも、これより近くには残さない。 */
	static constexpr double BodyCm = 55.;

	/** 元の立ち位置からのずれ。 */
	FVector2D Shift = FVector2D::ZeroVector;
	/** 寄る側（主人公の進む向きの右か左）。元の位置へ戻りきるまで保つ。主人公が急に向きを変えたときだけ決め直す。 */
	FVector2D Side = FVector2D::ZeroVector;
	/** あける隔たり。並んで歩く人の外側にいるときは、広く取る。 */
	double Gap = GapCm;
	/** 主人公がこれより近くへ来たら、主人公の速さによらずよけ始める。 */
	double Lead = 0.;
	/** 隔たりがこれだけ足りなくなるまでは、寄り直さない。 */
	double Slack = 0.;
	/** 主人公が過ぎて、元の位置へ戻るところ。 */
	bool bReturning = false;
	/** 主人公が動いている。 */
	bool bMoving = false;
	/** 急いで寄る速さ。いきなり飛びのかないように、だんだん速める。 */
	double Haste = 0.;
	/** 主人公との隔たり。BodyCm まで押し出す前の値なので、よけるのが間に合わなかったと分かる。 */
	double Room = 0.;

	/**
	 * 1 コマ進める。Home は元の立ち位置、Go は主人公の水平の速度（cm/秒）。
	 * CanStand は、元の位置からそのずれだけ離れた所に立てるかを答える。寄る側を決めるときだけ呼ぶ。
	 * 元の位置から動いている（戻る途中を含む）なら true。
	 */
	bool Advance(const FVector2D& Home, const FVector2D& Hero, const FVector2D& Go, double Dt,
		TFunctionRef<bool(const FVector2D&)> CanStand);
};

/**
 * 町の人が主人公に道をあける。人は姿勢を写した置き物で当たりも無いので、置いた位置だけを横へずらす。
 * 当たりを付けると、大通りの真ん中に立つ人が道をふさぐ。
 */
UCLASS()
class ZANKA_API UZankaMakeWay : public UTickableWorldSubsystem
{
	GENERATED_BODY()

public:
	virtual void OnWorldBeginPlay(UWorld& World) override;
	virtual void Tick(float Dt) override;
	virtual TStatId GetStatId() const override;
	/** 主人公と町の人が一番近づいた隔たり（cm・Room の最小）。一度も近づいていなければ負。試験の記録に使う。 */
	double ClosestCm() const { return Closest; }
	void Restore();

protected:
	virtual bool DoesSupportWorldType(const EWorldType::Type Type) const override;

private:
	struct FPerson
	{
		TWeakObjectPtr<UInstancedStaticMeshComponent> Placed;
		int32 Index = 0;
		FTransform Home;
		/** 元の立ち位置の床の高さ。初めてよけるときに調べる。 */
		TOptional<double> Floor;
		FZankaStepAside Step;
	};
	/** Z の近くの床の高さ。上下 80cm に床が無いか、始めから物の中なら false。 */
	bool FindFloor(const FVector2D& Spot, double Z, double& Out) const;
	bool CanStand(const FPerson& Person, const FVector2D& Shift) const;
	TArray<FPerson> People;
	double Closest = -1.;
};
