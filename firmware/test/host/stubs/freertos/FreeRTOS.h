#pragma once
#include <cstdint>
using TickType_t=uint32_t;
constexpr int pdTRUE=1;
constexpr uint32_t portMAX_DELAY=0xffffffffU;
#define pdMS_TO_TICKS(x) (x)
