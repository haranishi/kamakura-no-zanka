#pragma once

#include "Templates/SharedPointer.h"

class SWidget;
class UZankaUi;

namespace ZankaWidgets
{
	TSharedRef<SWidget> MakePause(UZankaUi& Ui, TSharedPtr<SWidget>& InitialFocus);
}
