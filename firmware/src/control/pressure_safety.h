#pragma once
#include "config_types.h"
#include "sensor_types.h"

enum class PressureDecision : uint8_t { Safe, WarningRaised, WarningActive, WarningCleared, Trip, InvalidDuringFlow };

class PressureSafety {
public:
    void configure(const PressureSafetyConfig& config) { config_ = config; resetRuntime(); }
    void resetRuntime();
    PressureDecision evaluate(const SensorSample& sample, bool valveOpen, uint32_t nowMs);
    PressureDecision evaluateInvalid(bool valveOpen);
    bool safeToStart(const SensorSample& sample, uint32_t nowMs, uint32_t maxAgeMs) const;
    bool resetEligible() const { return tripLatched_ && clearEligible_; }
    bool tripLatched() const { return tripLatched_; }
    bool warningActive() const { return warningActive_; }
    void restoreLatch(bool value) { tripLatched_=value; clearEligible_=false; clearTimerActive_=false; }
    uint32_t safeDurationMs(uint32_t nowMs) const;
    void clearLatch(bool externalEligibility=false);
private:
    PressureSafetyConfig config_{};
    uint8_t tripCount_ = 0;
    bool warningActive_ = false;
    bool tripLatched_ = false;
    bool clearTimerActive_ = false;
    bool clearEligible_ = false;
    uint32_t clearStartedMs_ = 0;
};
