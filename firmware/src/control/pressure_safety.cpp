#include "control/pressure_safety.h"
#include <cmath>

void PressureSafety::resetRuntime() {
    tripCount_=0; warningActive_=false; tripLatched_=false; clearTimerActive_=false; clearEligible_=false; clearStartedMs_=0;
}

PressureDecision PressureSafety::evaluate(const SensorSample& sample, bool valveOpen, uint32_t nowMs) {
    if (!sample.valid || !std::isfinite(sample.pressureMbar) || sample.pressureMbar < 500.0F || sample.pressureMbar > 1200.0F) return evaluateInvalid(valveOpen);
    if (sample.pressureMbar <= config_.pressure_clear_mbar) {
        if (!clearTimerActive_) { clearTimerActive_=true; clearStartedMs_=nowMs; }
        if (static_cast<uint32_t>(nowMs-clearStartedMs_) >= config_.pressure_clear_duration_ms) clearEligible_=true;
    } else {
        clearTimerActive_=false; clearEligible_=false; clearStartedMs_=0;
    }
    if (sample.pressureMbar >= config_.pressure_trip_mbar) {
        if (tripCount_ < 255) ++tripCount_;
        if (tripCount_ >= config_.pressure_trip_consecutive_samples) {
            const bool newlyLatched = !tripLatched_;
            tripLatched_=true; warningActive_=false;
            return newlyLatched ? PressureDecision::Trip : PressureDecision::WarningActive;
        }
        return PressureDecision::WarningActive;
    }
    tripCount_=0;
    if (sample.pressureMbar >= config_.pressure_warning_mbar) {
        if (!warningActive_) { warningActive_=true; return PressureDecision::WarningRaised; }
        return PressureDecision::WarningActive;
    }
    if (warningActive_ && clearEligible_) { warningActive_=false; return PressureDecision::WarningCleared; }
    return PressureDecision::Safe;
}

PressureDecision PressureSafety::evaluateInvalid(bool valveOpen) {
    tripCount_=0; clearTimerActive_=false; clearEligible_=false; clearStartedMs_=0;
    if (valveOpen) { tripLatched_=true; return PressureDecision::InvalidDuringFlow; }
    return PressureDecision::Safe;
}

bool PressureSafety::safeToStart(const SensorSample& sample, uint32_t nowMs, uint32_t maxAgeMs) const {
    return !tripLatched_ && sample.valid && std::isfinite(sample.pressureMbar) &&
           sample.pressureMbar >= 500.0F && sample.pressureMbar < config_.pressure_warning_mbar &&
           static_cast<uint32_t>(nowMs-sample.capturedUptimeMs) <= maxAgeMs;
}

uint32_t PressureSafety::safeDurationMs(uint32_t nowMs) const {
    return clearTimerActive_ ? static_cast<uint32_t>(nowMs-clearStartedMs_) : 0;
}

void PressureSafety::clearLatch(bool externalEligibility) {
    if (!externalEligibility && !resetEligible()) return;
    tripLatched_=false; warningActive_=false; tripCount_=0; clearEligible_=false; clearTimerActive_=false; clearStartedMs_=0;
}
