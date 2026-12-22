#pragma once

// 画面の文字と操作の部品（Slate）。ゲームの進行（誰が何を言うか・いつ出すか）は持たない。
// 実装は Private/ZankaUi.cpp と Private/Ui/。呼び出し側は GameInstance のサブシステムとして取る:
//   UZankaUi* Ui = GetGameInstance()->GetSubsystem<UZankaUi>();
// 文字は日本語（FText::FromString で渡す）。ビューポートが無いとき（コマンドレット・描画なし）は何もしない。

#include "CoreMinimal.h"
#include "Subsystems/GameInstanceSubsystem.h"
#include "ZankaUi.generated.h"

class APlayerController;

/** 幕（バナー）に並べるボタン。押すと Callback を呼び、幕を閉じる。 */
struct FZankaUiButton
{
	FText Label;
	TFunction<void()> Callback;
};

UCLASS()
class ZANKA_API UZankaUi : public UGameInstanceSubsystem
{
	GENERATED_BODY()

public:
	/** 会話。入力を止めて読む用。話し手と本文（1 画面ぶん）を出す。bLast なら「送る」の表示を「閉じる」にする。送る入力は呼び出し側が受ける。 */
	void ShowDialogue(const FText& Speaker, const FText& Body, bool bLast);
	void HideDialogue();
	/** 会話の枠が画面下端から占める論理高さの割合（0〜1）。未表示やレイアウト前は既定の割合を返す。 */
	float DialogueBottomRatio() const;

	/** 掛け合いの字幕。入力を止めない。Seconds 秒で自動で消える。重なったら後のものが前を置き換える。 */
	void ShowCaption(const FText& Speaker, const FText& Body, float Seconds);
	void HideCaption();

	/** 画面左上の目的。空で消す。 */
	void SetObjective(const FText& Text);
	// 狙いが外れたときや旧体では、負の値を渡して枠ごと消す。
	void SetHealth(int32 HeroHP, int32 HeroMax, int32 TargetHP, int32 TargetMax);

	/** 画面下中央の操作の促し（例: 「E  話す」）。空で消す。 */
	void SetPrompt(const FText& Text);

	/** 画面全体を覆う幕（序幕の区切り・保存の失敗・つづきの選び）。ボタンは 1 つ以上。 */
	bool ShowBanner(const FText& Title, const FText& Body, const TArray<FZankaUiButton>& Buttons);
	void HideBanner();
	bool IsBannerOpen() const;

	/** 休止画面（設定つき）。開くとゲームを止め、マウスを表示して UI 入力にする。閉じると元に戻す。 */
	void ShowPause();
	void HidePause();
	bool IsPauseOpen() const;

	/** 読み込み中の幕。画面全体を黒で覆い、Message を中央に出す（もう一度呼ぶと文だけ替わる）。入力は奪わない。 */
	void ShowCurtain(const FText& Message);
	/** 幕を FadeSeconds かけて消す。消えるまで、毎フレーム TickCurtain を呼ぶ。0 以下ならすぐ消す。 */
	void HideCurtain(float FadeSeconds);
	void TickCurtain(float DeltaSeconds);
	bool IsCurtainUp() const;

	/** 数秒で消える知らせ（「保存できませんでした」など）。 */
	void ShowToast(const FText& Text, float Seconds);

	void RefreshViewport();
	void ResetForWorldEnd(APlayerController* EndingController = nullptr);
	virtual void Deinitialize() override;

private:
	// Slate の実体は ZankaUi.cpp の中に閉じる（このヘッダに Slate を出さない）。
	struct FImpl;
	TSharedPtr<FImpl> Impl;
	uint64 BannerId = 0;
};
