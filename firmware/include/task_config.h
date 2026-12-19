#pragma once
#include <stdint.h>

namespace taskcfg {
static constexpr int SENSOR_CORE = 0;
static constexpr int NETWORK_CORE = 0;
static constexpr int OTA_CORE = 0;
static constexpr int CONTROL_CORE = 1;
static constexpr int APPLICATION_CORE = 1;
static constexpr int BUZZER_CORE = 1;
static constexpr int LCD_CORE = 1;
static constexpr uint32_t SENSOR_STACK = 4096;
static constexpr uint32_t NETWORK_STACK = 16384;
static constexpr uint32_t OTA_STACK = 12288;
// HIL Stage 8: both tasks serialize/carry bounded protocol objects and may
// enter NVS/LittleFS call paths. The previous 5 KiB/16 KiB allocations were
// proven insufficient by stack-canary resets under command load.
static constexpr uint32_t CONTROL_STACK = 7168;
static constexpr uint32_t APPLICATION_STACK = 18432;
static constexpr uint32_t BUZZER_STACK = 3072;
static constexpr uint32_t LCD_STACK = 3072;
static constexpr uint8_t SENSOR_PRIORITY = 4;
static constexpr uint8_t NETWORK_PRIORITY = 3;
static constexpr uint8_t OTA_PRIORITY = 2;
static constexpr uint8_t CONTROL_PRIORITY = 5;
static constexpr uint8_t APPLICATION_PRIORITY = 3;
static constexpr uint8_t BUZZER_PRIORITY = 2;
static constexpr uint8_t LCD_PRIORITY = 1;
static constexpr uint32_t CONTROL_TICK_MS = 20;
}
