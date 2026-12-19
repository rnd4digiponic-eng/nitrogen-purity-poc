#include "drivers/buzzer_driver.h"
#include "board_config.h"
#include <Arduino.h>

void BuzzerDriver::begin() {
    digitalWrite(board::PIN_BUZZER, LOW);
    pinMode(board::PIN_BUZZER, OUTPUT);
    off();
}

void BuzzerDriver::set(bool on) {
    digitalWrite(board::PIN_BUZZER, on ? HIGH : LOW);
}
