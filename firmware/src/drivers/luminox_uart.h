#pragma once
#include <stddef.h>
#include <stdint.h>
#include "sensor_types.h"

#ifndef UNIT_TEST
#include <HardwareSerial.h>
#endif

enum class LuminoxParseStatus : uint8_t {
    Incomplete,
    Valid,
    Overflow,
    InvalidFormat,
    StatusError,
    OutOfRange
};

class LuminoxUart {
public:
#ifndef UNIT_TEST
    explicit LuminoxUart(HardwareSerial& serial) : serial_(serial) {}
    void begin();
    LuminoxParseStatus poll(SensorSample& output, uint32_t nowMs, SensorSafetySignal& safety);
#endif
    static LuminoxParseStatus parseFrame(const char* frame, size_t length, SensorSample& output, uint32_t nowMs);
private:
#ifndef UNIT_TEST
    HardwareSerial& serial_;
    char frame_[128]{};
    size_t length_ = 0;
    bool sawCarriageReturn_ = false;
    uint16_t sequence_ = 0;
#endif
};
