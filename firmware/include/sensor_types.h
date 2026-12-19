#pragma once
#include <stdint.h>
#include <stddef.h>

struct SensorSample {
    float ppO2Mbar = 0.0F;
    float temperatureCelsius = 0.0F;
    float pressureMbar = 0.0F;
    float oxygenRawPercent = 0.0F;
    float oxygenCalibratedPercent = 0.0F;
    uint32_t capturedUptimeMs = 0;
    uint16_t sourceSequence = 0;
    bool valid = false;
};
static_assert(sizeof(SensorSample) <= 32, "SensorSample melampaui anggaran SRAM V2.4");

enum class SensorSafetyReason : uint8_t {
    InvalidFrame,
    StatusError,
    PressureNotFinite,
    PressureOutOfRange
};

struct SensorSafetySignal {
    SensorSafetyReason reason = SensorSafetyReason::InvalidFrame;
    uint32_t capturedUptimeMs = 0;
    char rawFrame[128]{};
};

struct StabilityMetrics {
    bool full = false;
    bool stable = false;
    uint8_t sampleCount = 0;
    float mean = 0.0F;
    float range = 0.0F;
    float stddev = 0.0F;
    float slopePerSecond = 0.0F;
};
