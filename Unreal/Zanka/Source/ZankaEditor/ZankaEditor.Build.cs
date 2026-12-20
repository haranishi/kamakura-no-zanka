using UnrealBuildTool;

public class ZankaEditor : ModuleRules
{
	public ZankaEditor(ReadOnlyTargetRules Target) : base(Target)
	{
		PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;
		PublicDependencyModuleNames.AddRange(new string[] {
			"Core", "CoreUObject", "Engine", "Landscape"
		});
		PrivateDependencyModuleNames.AddRange(new string[] {
			"AssetRegistry", "ImageCore", "ImageWrapper", "UnrealEd"
		});
	}
}
