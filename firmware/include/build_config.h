#pragma once
#include <stdint.h>

namespace buildcfg {
static constexpr uint16_t MQTT_MAX_PAYLOAD = 4096;
static constexpr uint8_t INBOUND_POOL_COUNT = 3;
static constexpr uint8_t OUTBOUND_POOL_COUNT = 4;
static constexpr uint8_t SENSOR_QUEUE_LENGTH = 32;
static constexpr uint8_t CONTROL_COMMAND_QUEUE_LENGTH = 8;
static constexpr uint8_t CONTROL_RESULT_QUEUE_LENGTH = 16;
static constexpr uint8_t BUZZER_QUEUE_LENGTH = 16;
static constexpr uint8_t EVENT_REQUEST_QUEUE_LENGTH = 12;
static constexpr uint32_t OTA_SLOT_SIZE_BYTES = 0x1D0000UL;
static constexpr uint32_t OUTBOX_LOGICAL_LIMIT_BYTES = 96U * 1024U;
static constexpr uint32_t TERMINAL_JOURNAL_LIMIT_BYTES = 36U * 1024U;
static constexpr uint8_t OUTBOX_RESERVED_RECORDS = 8;
static constexpr uint32_t OUTBOX_RESERVED_BYTES = 36U * 1024U;
static constexpr uint32_t MIN_NORMAL_FREE_HEAP = 80U * 1024U;
static constexpr uint32_t MIN_OTA_LARGEST_BLOCK = 32U * 1024U;
static constexpr uint8_t DEDUP_TOMBSTONE_COUNT = 32;
static constexpr uint8_t DEDUP_EXACT_PAYLOAD_COUNT = 8;
static constexpr bool MQTT_CLEAN_SESSION = true;
static constexpr uint16_t MQTT_KEEPALIVE_SECONDS = 30;
}
