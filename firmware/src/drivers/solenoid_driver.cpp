#include "drivers/solenoid_driver.h"
#include "board_config.h"
#include <Arduino.h>

void SolenoidDriver::begin() {
    digitalWrite(board::PIN_SOLENOID, LOW);
    pinMode(board::PIN_SOLENOID, OUTPUT);
    close();
}

bool SolenoidDriver::open() {
    digitalWrite(board::PIN_SOLENOID, HIGH);
    open_ = digitalRead(board::PIN_SOLENOID) == HIGH;
    return open_;
}

void SolenoidDriver::close() {
    digitalWrite(board::PIN_SOLENOID, LOW);
    open_ = false;
}
