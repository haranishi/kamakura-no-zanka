#pragma once

#include <cmath>

// スライダーの位置は 0〜1。感度だけ小数第2位、ほかは整数にそろえる。
struct FZankaUiMath
{
	struct FRange
	{
		float Low;
		float High;
		int UnitsPerOne = 1;

		constexpr float Round(float Value) const
		{
			if (!(Value > Low)) return Low; // NaN も下限へ
			if (Value >= High) return High;
			return static_cast<int>(Value * UnitsPerOne + .5f) / static_cast<float>(UnitsPerOne);
		}

		constexpr float PadStep() const
		{
			// 整数や小数第2位にそろえ、左右の一押しで同じ量だけ戻せるようにする。
			const float Units = (High - Low) * UnitsPerOne;
			const int Step = static_cast<int>(Units / 20.f + .5f);
			return (Step > 0 ? Step : 1) / Units;
		}

		constexpr float FromSlider(float Position) const
		{
			return Round(Low + Position * (High - Low));
		}

		constexpr float ToSlider(float Value) const
		{
			return (Round(Value) - Low) / (High - Low);
		}
	};

	struct FStickAxis
	{
		static constexpr float Trigger = .6f;
		static constexpr float Release = .3f;
		int HeldDir = 0;

		// +1 は上（+側）、-1 は下（-側）、0 は動かない。同じ側への倒しっぱなしは中央（Release 以内）に戻るまで抑え、
		// 反対側へ一気に倒したときはそのコマで 1 回だけ反対側へ動く。
		constexpr int Step(float Value)
		{
			if (HeldDir > 0)
			{
				if (Value <= -Trigger)
				{
					HeldDir = -1;
					return -1;
				}
				if (Value <= Release) HeldDir = 0;
				return 0;
			}
			if (HeldDir < 0)
			{
				if (Value >= Trigger)
				{
					HeldDir = 1;
					return 1;
				}
				if (Value >= -Release) HeldDir = 0;
				return 0;
			}
			if (Value >= Trigger)
			{
				HeldDir = 1;
				return 1;
			}
			if (Value <= -Trigger)
			{
				HeldDir = -1;
				return -1;
			}
			return 0;
		}
	};

	struct FConversationCamera
	{
		float PitchDeg;
		float DistanceCm;
		float SocketOffsetZCm;
	};

	struct FConversationSubject
	{
		float ForwardCm = 0.f;
		float DeltaZCm = 0.f;
		float HalfHeightCm = 0.f;
	};

	static constexpr FRange Mouse{.02f, .40f, 100};
	static constexpr FRange Pad{60.f, 360.f, 1};
	static constexpr FRange Fov{60.f, 110.f, 1};
	static constexpr FRange Accel{400.f, 3000.f, 1};
	static constexpr FRange Brake{400.f, 4000.f, 1};
	static constexpr FRange Turn{180.f, 1080.f, 1};
	static constexpr FRange Budget{50.f, 250.f, 1}; // 描画の解像度（画素数の予算の百分率）

	static constexpr float DefaultDialogueBottomRatio = .32f;
	static constexpr float DialogueFootMarginRatio = .04f;
	static constexpr float DialogueHeadMaxRatio = .85f;
	static constexpr float DialogueHeadLimitRatio = .94f;
	static constexpr float ConversationPitchDeg = -12.f;
	static constexpr float MaxConversationPitchDeg = -2.f;
	static constexpr float MaxConversationDistanceCm = 560.f;

	static constexpr float CaptionOpacity(float Remaining)
	{
		return Remaining <= 0.f ? 0.f : Remaining >= .3f ? 1.f : Remaining / .3f;
	}

	// ScaleToFit（16:9）の論理高さ割合を、実画面の高さ割合へ直す（16:10 等の下余白を含む）。
	static constexpr float ScreenBottomRatio(float LogicalRatio, float AspectRatio)
	{
		constexpr float BaseAspect = 1280.f / 720.f;
		const float Ratio = !(LogicalRatio > 0.f) ? 0.f : (LogicalRatio > 1.f ? 1.f : LogicalRatio);
		if (!(AspectRatio > 0.f) || AspectRatio >= BaseAspect) return Ratio;
		const float Scale = AspectRatio / BaseAspect;
		return .5f * (1.f - Scale) + Ratio * Scale;
	}

	// 主人公の中心を原点とし、カメラ水平前方の距離 ForwardCm・高さ PointZCm の点が
	// 画面下端からどの割合（0=下端, 1=上端）に映るかを返す。カメラ背面なら負の値を返す。
	static inline float ProjectConversationRatio(const FConversationCamera& Cam, float HorizontalFovDeg,
		float AspectRatio, float ForwardCm, float PointZCm)
	{
		constexpr float Pi = 3.14159265358979323846f;
		const float Aspect = (std::isfinite(AspectRatio) && AspectRatio >= .5f)
			? (AspectRatio > 6.f ? 6.f : AspectRatio) : (1280.f / 720.f);
		const float FovDeg = (std::isfinite(HorizontalFovDeg) && HorizontalFovDeg >= 45.f && HorizontalFovDeg <= 120.f)
			? HorizontalFovDeg : 80.f;
		const float PitchRad = Cam.PitchDeg * (Pi / 180.f);
		const float CosP = std::cos(PitchRad);
		const float SinP = std::sin(PitchRad);
		const float TanHalfV = std::tan(FovDeg * .5f * (Pi / 180.f)) / Aspect;
		const float Depth = Cam.DistanceCm + ForwardCm * CosP + PointZCm * SinP;
		if (!(Depth > 1.f) || !(TanHalfV > 0.f)) return -1.f;
		const float Up = -ForwardCm * SinP + PointZCm * CosP - Cam.SocketOffsetZCm;
		const float Ndc = Up / (Depth * TanHalfV);
		return .5f * (1.f + Ndc);
	}

	// 足元が会話枠の上端より上、頭頂が画面上端より下に収まる会話カメラの距離と縦ずらしを求める。
	// 距離上限へ達した場合は頭頂が画面内に収まることを優先して縦ずらしを再計算する。
	static inline FConversationCamera ConversationFrame(float DialogueBottomRatio, float HorizontalFovDeg,
		float AspectRatio, float HeroHalfHeightCm, float BaseDistanceCm,
		const FConversationSubject* Partners = nullptr, int PartnerCount = 0)
	{
		constexpr float Pi = 3.14159265358979323846f;
		constexpr float MinAspect = .5f;
		constexpr float MaxAspect = 6.f;
		const float Aspect = (std::isfinite(AspectRatio) && AspectRatio >= MinAspect)
			? (AspectRatio > MaxAspect ? MaxAspect : AspectRatio) : (1280.f / 720.f);
		const float FovDeg = (std::isfinite(HorizontalFovDeg) && HorizontalFovDeg >= 45.f && HorizontalFovDeg <= 120.f)
			? HorizontalFovDeg : 80.f;
		const float HalfHeight = (std::isfinite(HeroHalfHeightCm) && HeroHalfHeightCm >= 30.f && HeroHalfHeightCm <= 250.f)
			? HeroHalfHeightCm : 90.f;
		const float BaseDist = (std::isfinite(BaseDistanceCm) && BaseDistanceCm >= 150.f)
			? (BaseDistanceCm > MaxConversationDistanceCm ? MaxConversationDistanceCm : BaseDistanceCm) : 320.f;

		constexpr int MaxSubjects = 9;
		FConversationSubject Subjects[MaxSubjects];
		Subjects[0] = FConversationSubject{0.f, 0.f, HalfHeight};
		int SubjectCount = 1;
		float MaxHighDeltaZ = 0.f;
		if (Partners && PartnerCount > 0)
		{
			for (int Index = 0; Index < PartnerCount && SubjectCount < MaxSubjects; ++Index)
			{
				const FConversationSubject& Raw = Partners[Index];
				if (!std::isfinite(Raw.ForwardCm) || !std::isfinite(Raw.DeltaZCm)) continue;
				const float ClampedFwd = Raw.ForwardCm < -150.f ? -150.f
					: (Raw.ForwardCm > 1000.f ? 1000.f : Raw.ForwardCm);
				const float ClampedZ = Raw.DeltaZCm < -400.f ? -400.f
					: (Raw.DeltaZCm > 400.f ? 400.f : Raw.DeltaZCm);
				const float SubjectHalf = (std::isfinite(Raw.HalfHeightCm) && Raw.HalfHeightCm >= 30.f && Raw.HalfHeightCm <= 250.f)
					? Raw.HalfHeightCm : HalfHeight;
				Subjects[SubjectCount++] = FConversationSubject{ClampedFwd, ClampedZ, SubjectHalf};
				if (ClampedZ > MaxHighDeltaZ) MaxHighDeltaZ = ClampedZ;
			}
		}

		// 相手が主人公より高いときだけ見下ろし角を浅くし、地面へ潜らずに二人の頭と足元を収めやすくする。
		const float HighRatio = MaxHighDeltaZ > 200.f ? 1.f : (MaxHighDeltaZ / 200.f);
		const float PitchDeg = ConversationPitchDeg + (MaxConversationPitchDeg - ConversationPitchDeg) * HighRatio;
		const float PitchRad = PitchDeg * (Pi / 180.f);
		const float CosP = std::cos(PitchRad);
		const float SinP = std::sin(PitchRad);
		const float TanHalfV = std::tan(FovDeg * .5f * (Pi / 180.f)) / Aspect;

		const float RawFoot = ScreenBottomRatio(DialogueBottomRatio, Aspect) + DialogueFootMarginRatio;
		const float FootRatio = RawFoot < .15f ? .15f : (RawFoot > .55f ? .55f : RawFoot);
		const float FootNdc = 2.f * FootRatio - 1.f;
		const float HeadNdc = 2.f * DialogueHeadMaxRatio - 1.f;
		const float HeadLimitNdc = 2.f * DialogueHeadLimitRatio - 1.f;

		float FootDepth[MaxSubjects];
		float FootUp[MaxSubjects];
		float HeadDepth[MaxSubjects];
		float HeadUp[MaxSubjects];
		float Distance = BaseDist;
		for (int SIdx = 0; SIdx < SubjectCount; ++SIdx)
		{
			const float Fwd = Subjects[SIdx].ForwardCm;
			const float FootZ = Subjects[SIdx].DeltaZCm - Subjects[SIdx].HalfHeightCm;
			const float HeadZ = Subjects[SIdx].DeltaZCm + Subjects[SIdx].HalfHeightCm;
			FootDepth[SIdx] = Fwd * CosP + FootZ * SinP;
			FootUp[SIdx] = -Fwd * SinP + FootZ * CosP;
			HeadDepth[SIdx] = Fwd * CosP + HeadZ * SinP;
			HeadUp[SIdx] = -Fwd * SinP + HeadZ * CosP;
			const float MinDepth = FootDepth[SIdx] < HeadDepth[SIdx] ? FootDepth[SIdx] : HeadDepth[SIdx];
			const float FrontDist = 60.f - MinDepth;
			if (FrontDist > Distance) Distance = FrontDist;
		}
		const float Denom = (HeadNdc - FootNdc) * TanHalfV;
		for (int HIdx = 0; HIdx < SubjectCount; ++HIdx)
		{
			for (int FIdx = 0; FIdx < SubjectCount; ++FIdx)
			{
				const float PairDist = ((HeadUp[HIdx] - FootUp[FIdx])
					- TanHalfV * (HeadNdc * HeadDepth[HIdx] - FootNdc * FootDepth[FIdx])) / Denom;
				if (std::isfinite(PairDist) && PairDist > Distance) Distance = PairDist;
			}
		}
		if (Distance > MaxConversationDistanceCm) Distance = MaxConversationDistanceCm;

		float FootUpper = FootUp[0] - FootNdc * TanHalfV * (Distance + FootDepth[0]);
		float HeadLowerLimit = HeadUp[0] - HeadLimitNdc * TanHalfV * (Distance + HeadDepth[0]);
		for (int SIdx = 1; SIdx < SubjectCount; ++SIdx)
		{
			const float CandidateFoot = FootUp[SIdx] - FootNdc * TanHalfV * (Distance + FootDepth[SIdx]);
			if (CandidateFoot < FootUpper) FootUpper = CandidateFoot;
			const float CandidateHead = HeadUp[SIdx] - HeadLimitNdc * TanHalfV * (Distance + HeadDepth[SIdx]);
			if (CandidateHead > HeadLowerLimit) HeadLowerLimit = CandidateHead;
		}
		// 距離上限へ達して足元と頭頂の両立ができないときは、頭頂が画面内に収まる縦ずらしを優先する。
		const float OffsetZ = FootUpper < HeadLowerLimit ? HeadLowerLimit : FootUpper;
		return FConversationCamera{PitchDeg, Distance, OffsetZ};
	}
};
