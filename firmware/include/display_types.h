#pragma once

#include <stdint.h>
#include "sensor_types.h"

enum class DisplayNoticeType : uint8_t {
    None,
    MeasurementDone,
    MeasurementFailed,
    CalibrationDone,
    OperationFailed
};

struct DisplayNotice {
    DisplayNoticeType type = DisplayNoticeType::None;
    uint32_t startedUptimeMs = 0;
    uint32_t durationMs = 5000;
    SensorSample sample{};
    StabilityMetrics stability{};
    uint32_t operationDurationMs = 0;
    uint16_t sampleCount = 0;
    float nitrogenPercent = 0.0F;
    float previousFactor = 1.0F;
    float newFactor = 1.0F;
    char code[40]{};
};

enum class OtaDisplayPhase : uint8_t {
    None,
    Precheck,
    Downloading,
    Verifying,
    Restarting
};

struct OtaDisplayStatus {
    OtaDisplayPhase phase = OtaDisplayPhase::None;
    uint32_t phaseStartedUptimeMs = 0;
    uint32_t downloadedBytes = 0;
    uint32_t totalBytes = 0;
    uint32_t rebootDelayMs = 0;
    uint8_t percent = 0;
    char previousVersion[24]{};
    char targetVersion[24]{};
};
