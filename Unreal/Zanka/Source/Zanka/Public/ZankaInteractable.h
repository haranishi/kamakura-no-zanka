#pragma once

#include "CoreMinimal.h"
#include "UObject/Interface.h"
#include "ZankaInteractable.generated.h"

class AZankaCharacter;

UINTERFACE(BlueprintType)
class ZANKA_API UZankaInteractable : public UInterface
{
	GENERATED_BODY()
};

class ZANKA_API IZankaInteractable
{
	GENERATED_BODY()

public:
	UFUNCTION(BlueprintNativeEvent, BlueprintCallable, Category="Zanka")
	FText GetInteractPrompt() const;

	UFUNCTION(BlueprintNativeEvent, BlueprintCallable, Category="Zanka")
	void Interact(AZankaCharacter* Character);
};
