// Zanka no Kamakura - Unreal Engine edition. Game target.
using UnrealBuildTool;
using System.Collections.Generic;

public class ZankaTarget : TargetRules
{
	public ZankaTarget(TargetInfo Target) : base(Target)
	{
		Type = TargetType.Game;
		DefaultBuildSettings = BuildSettingsVersion.Latest;
		IncludeOrderVersion = EngineIncludeOrderVersion.Latest;
		ExtraModuleNames.Add("Zanka");
	}
}
