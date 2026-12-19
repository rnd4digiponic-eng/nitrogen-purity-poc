#pragma once
#include <stdint.h>
#ifndef UNIT_TEST
#include <driver/gpio.h>
#endif

namespace board {
#ifndef UNIT_TEST
static constexpr gpio_num_t PIN_SOLENOID = GPIO_NUM_25;
static constexpr gpio_num_t PIN_BUZZER = GPIO_NUM_26;
#else
static constexpr int PIN_SOLENOID = 25;
static constexpr int PIN_BUZZER = 26;
#endif
static constexpr int PIN_LUMINOX_RX = 16;
static constexpr int PIN_LUMINOX_TX = 17;
static constexpr int PIN_LCD_SDA = 21;
static constexpr int PIN_LCD_SCL = 22;
static constexpr uint8_t LUMINOX_UART_PORT = 2;
static constexpr uint32_t LUMINOX_BAUD = 9600;
static constexpr uint8_t LCD_ADDRESS_PRIMARY = 0x27;
static constexpr uint8_t LCD_ADDRESS_SECONDARY = 0x3F;
static constexpr const char* LITTLEFS_BASE_PATH = "/littlefs";
static constexpr const char* LITTLEFS_PARTITION_LABEL = "littlefs";
static constexpr uint8_t LITTLEFS_MAX_OPEN_FILES = 10;
}
