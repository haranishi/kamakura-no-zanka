#include "ZankaAuditMetrics.h"

#if WITH_DEV_AUTOMATION_TESTS
#include "Misc/AutomationTest.h"
#include <limits>

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaAuditBaselineTest, "Zanka.Audit.Baseline",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaAuditBaselineTest::RunTest(const FString&)
{
	TArray<FZankaAuditSample> Rows = {
		{5, 1., 70., 90., true}, {6, 0., 8., 10., true}, {7, .999, 12., 60., true}, {8, 2., 80., 90., true}
	};
	const auto Rest = FZankaAuditMetrics::Measure(Rows);
	TestEqual(TEXT("秒速1cmは停止に含めない"), Rest.StoppedFrames, 2);
	TestEqual(TEXT("停止時の左右をまとめた中央値"), Rest.BaselineCm, 11.);
	TestEqual(TEXT("記録全体でのコマ番号"), Rest.WorstFrame, 8);
	Rows[1].SpeedCmS = Rows[2].SpeedCmS = 1.;
	const auto Moving = FZankaAuditMetrics::Measure(Rows);
	TestEqual(TEXT("停止なしなら全コマの中央値"), Moving.BaselineCm, 65.);
	Rows = {{1, 0., -2., -2., true}, {2, 1., -2., 12., true}};
	const auto Swing = FZankaAuditMetrics::Measure(Rows);
	TestTrue(TEXT("片足を振り出しても浮かない"), Swing.Passed());
	TestEqual(TEXT("負の高さも基準に使える"), Swing.BaselineCm, -2.);
	TestEqual(TEXT("接地のずれなし"), Swing.HoverCm, 0.);
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaAuditLimitsTest, "Zanka.Audit.Limits",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaAuditLimitsTest::RunTest(const FString&)
{
	TArray<FZankaAuditSample> Rows = {
		{1, 0., 10., 10., true}, {2, 4., 18., 14., true}, {3, 4., 7., 14., true, 5., 2.}
	};
	const auto Exact = FZankaAuditMetrics::Measure(Rows);
	TestEqual(TEXT("両足の浮き"), Exact.HoverCm, 4.);
	TestEqual(TEXT("片足の沈み"), Exact.SinkCm, 3.);
	TestTrue(TEXT("4項目とも基準ちょうど"), Exact.Passed());
	Rows[1].RightCm = 14.01;
	TestFalse(TEXT("1コマでも浮けば失格"), FZankaAuditMetrics::Measure(Rows).Passed());
	Rows[1].RightCm = 14.;
	Rows[2].LeftCm = 6.99;
	TestFalse(TEXT("片足だけでも沈めば失格"), FZankaAuditMetrics::Measure(Rows).Passed());
	Rows[2].LeftCm = 7.;
	Rows[2].PeopleCm = 5.01;
	TestFalse(TEXT("人物のめり込み超過"), FZankaAuditMetrics::Measure(Rows).Passed());
	Rows[2].PeopleCm = 5.;
	Rows[2].WallCm = 2.01;
	const auto Wall = FZankaAuditMetrics::Measure(Rows);
	TestFalse(TEXT("壁のめり込み超過"), Wall.Passed());
	TestEqual(TEXT("最悪のコマは基準に対する比で選ぶ"), Wall.WorstFrame, 3);
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaAuditCapsulesTest, "Zanka.Audit.Capsules",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaAuditCapsulesTest::RunTest(const FString&)
{
	const FZankaAuditCapsule A{FVector::ZeroVector, 30., 79.};
	FZankaAuditCapsule B{FVector(36., 48., 0.), 35., 86.};
	TestEqual(TEXT("水平距離60cm、半径の和65cm"), FZankaAuditMetrics::Overlap(A, B), 5.);
	B.Center.Z = 165.;
	TestEqual(TEXT("上下の端で接するだけ"), FZankaAuditMetrics::Overlap(A, B), 0.);
	B.Center.Z = -166.;
	TestEqual(TEXT("下の階にいる"), FZankaAuditMetrics::Overlap(B, A), 0.);
	B.Center = FVector(65., 0., 0.);
	TestEqual(TEXT("横に接するだけ"), FZankaAuditMetrics::Overlap(A, B), 0.);
	B.Center.X = 1.e200;
	TestEqual(TEXT("非常に遠い"), FZankaAuditMetrics::Overlap(A, B), 0.);
	B.Center.X = 0.;
	TestEqual(TEXT("中心が一致"), FZankaAuditMetrics::Overlap(A, B), 65.);
	B.Radius = 0.;
	TestTrue(TEXT("半径ゼロは測定不能"), FZankaAuditMetrics::Overlap(A, B) < 0.);
	B.Radius = -1.;
	TestTrue(TEXT("負の半径は測定不能"), FZankaAuditMetrics::Overlap(A, B) < 0.);
	B.Radius = std::numeric_limits<double>::quiet_NaN();
	TestTrue(TEXT("非数の半径は測定不能"), FZankaAuditMetrics::Overlap(A, B) < 0.);
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FZankaAuditInvalidTest, "Zanka.Audit.Invalid",
	EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::EngineFilter)
bool FZankaAuditInvalidTest::RunTest(const FString&)
{
	const double Nan = std::numeric_limits<double>::quiet_NaN();
	TArray<FZankaAuditSample> Rows;
	TestFalse(TEXT("記録なし"), FZankaAuditMetrics::Measure(Rows).Passed());
	Rows = {{1, 0., 0., 0., true}, {2, 1., 0., 0., false, 6., 3.}};
	const auto Missing = FZankaAuditMetrics::Measure(Rows);
	TestFalse(TEXT("足が測れないコマを見逃さない"), Missing.bValid);
	TestEqual(TEXT("足の欠測中も人物を測る"), Missing.PeopleCm, 6.);
	TestEqual(TEXT("足の欠測中も壁を測る"), Missing.WallCm, 3.);
	Rows[1] = {2, 1., Nan, 0., true};
	TestFalse(TEXT("非数を中央値に入れない"), FZankaAuditMetrics::Measure(Rows).bValid);
	Rows[1] = {2, -1., 0., 0., true};
	TestFalse(TEXT("負の速さ"), FZankaAuditMetrics::Measure(Rows).Passed());
	Rows[1] = {2, 0., 0., 0., true, -1., 0.};
	TestFalse(TEXT("負の深さ"), FZankaAuditMetrics::Measure(Rows).Passed());
	Rows[1] = {2, 0., 0., 0., true, 0., Nan};
	TestFalse(TEXT("非数の深さ"), FZankaAuditMetrics::Measure(Rows).Passed());
	Rows[1] = {2, 1., 1.e308, 1.e308, true};
	TestFalse(TEXT("巨大な浮き"), FZankaAuditMetrics::Measure(Rows).Passed());
	Rows[0] = {1, 0., -1.e308, -1.e308, true};
	const auto Overflow = FZankaAuditMetrics::Measure(Rows);
	TestFalse(TEXT("差が表せない"), Overflow.bValid);
	TestTrue(TEXT("出力に無限大を残さない"), FMath::IsFinite(Overflow.HoverCm));
	return true;
}
#endif
