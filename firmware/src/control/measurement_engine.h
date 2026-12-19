#pragma once
#include "control/stability_window.h"
#include "protocol_types.h"
#include "config_types.h"

class MeasurementEngine {
public:
    void configure(const AppConfig& config);
    void start(const ControlCommand& command, uint32_t nowMs);
    void reset();
    StabilityMetrics addSample(const SensorSample& sample, uint32_t nowMs);
    bool timedOut(uint32_t nowMs) const;
    bool shouldEmit(uint32_t nowMs) const;
    void markEmitted(uint32_t nowMs);
    const ActiveOperation& operation() const { return operation_; }
    uint16_t sampleCount() const { return sampleCount_; }
    const SensorSample& lastSample() const { return lastSample_; }
    SensorSample windowMeanSample() const;
    const StabilityMetrics& stability() const { return metrics_; }
    float nitrogenPercent() const;
private:
    AppConfig config_{};
    ActiveOperation operation_{};
    StabilityWindow window_{};
    SensorSample lastSample_{};
    StabilityMetrics metrics_{};
    uint16_t sampleCount_ = 0;
    SensorSample samples_[StabilityWindow::MAX_SAMPLES]{};
    uint8_t windowHead_ = 0;
    uint8_t windowCount_ = 0;
    uint8_t windowCapacity_ = 5;
};
