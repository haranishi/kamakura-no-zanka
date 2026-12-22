// Zanka no Kamakura - Unreal Engine edition.
using UnrealBuildTool;

public class Zanka : ModuleRules
{
	public Zanka(ReadOnlyTargetRules Target) : base(Target)
	{
		PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;
		PublicIncludePaths.Add(ModuleDirectory);
		PublicDependencyModuleNames.AddRange(new string[] {
			"Core", "CoreUObject", "Engine", "InputCore", "EnhancedInput", "UMG", "Slate", "SlateCore"
		});
		PrivateDependencyModuleNames.AddRange(new string[] { "AnimGraphRuntime", "ApplicationCore", "Json", "JsonUtilities", "Landscape", "PhysicsCore", "RenderCore" });
	}
}
