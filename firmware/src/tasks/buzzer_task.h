#pragma once
#include <stdint.h>
bool startBuzzerTask();
uint32_t commandValidPreemptionCount();
uint32_t commandValidDebounceCount();
uint32_t buzzerPendingQueueFullCount();
