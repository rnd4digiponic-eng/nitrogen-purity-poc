#pragma once
#include <stdint.h>
#include "sensor_types.h"
#include "config_types.h"

class StabilityWindow {
public:
    static constexpr uint8_t MAX_SAMPLES = 60;
    void configure(const StabilityConfig& config);
    void reset();
    StabilityMetrics add(float value, uint32_t uptimeMs);
    StabilityMetrics metrics() const;
private:
    struct Point { float value; uint32_t uptimeMs; };
    Point points_[MAX_SAMPLES]{};
    StabilityConfig config_{};
    uint8_t count_ = 0;
    uint8_t head_ = 0;
    bool criteriaActive_ = false;
    uint32_t criteriaStartedMs_ = 0;
    StabilityMetrics last_{};
};
