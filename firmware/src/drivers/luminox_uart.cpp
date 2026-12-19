#include "drivers/luminox_uart.h"
#include <cmath>
#include <cstdio>
#include <cstring>

#ifndef UNIT_TEST
#include <Arduino.h>
#include "board_config.h"

void LuminoxUart::begin() {
    serial_.begin(board::LUMINOX_BAUD, SERIAL_8N1, board::PIN_LUMINOX_RX, board::PIN_LUMINOX_TX);
}

LuminoxParseStatus LuminoxUart::poll(SensorSample& output, uint32_t nowMs, SensorSafetySignal& safety) {
    while (serial_.available() > 0) {
        const char value = static_cast<char>(serial_.read());
        if (length_ >= sizeof(frame_) - 1U) {
            std::strncpy(safety.rawFrame, frame_, sizeof(safety.rawFrame) - 1U);
            length_ = 0;
            sawCarriageReturn_ = false;
            safety.reason = SensorSafetyReason::InvalidFrame;
            safety.capturedUptimeMs = nowMs;
            return LuminoxParseStatus::Overflow;
        }
        if (value == '\n' && sawCarriageReturn_) {
            frame_[length_ - 1U] = '\0';
            std::strncpy(safety.rawFrame, frame_, sizeof(safety.rawFrame) - 1U);
            const auto status = parseFrame(frame_, length_ - 1U, output, nowMs);
            length_ = 0;
            sawCarriageReturn_ = false;
            if (status == LuminoxParseStatus::Valid) {
                output.sourceSequence = ++sequence_;
            } else if (status == LuminoxParseStatus::StatusError) {
                safety.reason = SensorSafetyReason::StatusError;
                safety.capturedUptimeMs = nowMs;
            } else if (status == LuminoxParseStatus::OutOfRange) {
                safety.reason = SensorSafetyReason::PressureOutOfRange;
                safety.capturedUptimeMs = nowMs;
            } else {
                safety.reason = SensorSafetyReason::InvalidFrame;
                safety.capturedUptimeMs = nowMs;
            }
            return status;
        }
        frame_[length_++] = value;
        sawCarriageReturn_ = value == '\r';
    }
    return LuminoxParseStatus::Incomplete;
}
#endif

LuminoxParseStatus LuminoxUart::parseFrame(const char* frame, size_t length, SensorSample& output, uint32_t nowMs) {
    if (frame == nullptr || length == 0 || length >= 128) return LuminoxParseStatus::InvalidFormat;
    float ppO2 = 0.0F;
    float temperature = 0.0F;
    float pressure = 0.0F;
    float oxygen = 0.0F;
    char status[5]{};
    char extra = '\0';
    const int matched = std::sscanf(frame, "O %f T %f P %f %% %f e %4s %c", &ppO2, &temperature, &pressure, &oxygen, status, &extra);
    if (matched != 5 || std::strlen(status) != 4U) return LuminoxParseStatus::InvalidFormat;
    if (std::strcmp(status, "0000") != 0) return LuminoxParseStatus::StatusError;
    if (!std::isfinite(ppO2) || !std::isfinite(temperature) || !std::isfinite(pressure) || !std::isfinite(oxygen)) return LuminoxParseStatus::OutOfRange;
    if (ppO2 < 0.0F || ppO2 > 300.0F || temperature < 0.0F || temperature > 45.0F || pressure < 500.0F || pressure > 1200.0F || oxygen < 0.0F || oxygen > 25.0F) return LuminoxParseStatus::OutOfRange;
    output.ppO2Mbar = ppO2;
    output.temperatureCelsius = temperature;
    output.pressureMbar = pressure;
    output.oxygenRawPercent = oxygen;
    output.capturedUptimeMs = nowMs;
    output.valid = true;
    return LuminoxParseStatus::Valid;
}
