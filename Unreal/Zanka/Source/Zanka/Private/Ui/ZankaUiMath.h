#pragma once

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

		constexpr float FromSlider(float Position) const
		{
			return Round(Low + Position * (High - Low));
		}

		constexpr float ToSlider(float Value) const
		{
			return (Round(Value) - Low) / (High - Low);
		}
	};

	static constexpr FRange Mouse{.02f, .40f, 100};
	static constexpr FRange Pad{60.f, 360.f, 1};
	static constexpr FRange Fov{60.f, 110.f, 1};
	static constexpr FRange Accel{400.f, 3000.f, 1};
	static constexpr FRange Brake{400.f, 4000.f, 1};
	static constexpr FRange Turn{180.f, 1080.f, 1};

	static constexpr float CaptionOpacity(float Remaining)
	{
		return Remaining <= 0.f ? 0.f : Remaining >= .3f ? 1.f : Remaining / .3f;
	}
};
