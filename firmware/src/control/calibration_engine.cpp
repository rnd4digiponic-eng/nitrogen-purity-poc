#include "control/calibration_engine.h"
#include <cmath>

CalibrationResult CalibrationEngine::calculateAuto(float raw, float target, float previous, const CalibrationConfig& config) {
    CalibrationResult result{false,previous,previous};
    if (!std::isfinite(raw) || raw < config.ambient_min_percent || raw > config.ambient_max_percent || raw <= 0.0F || std::fabs(target-20.95F)>0.0001F) return result;
    const float candidate=target/raw;
    if (!validCalibrationFactor(candidate)) return result;
    result.valid=true; result.newFactor=candidate; return result;
}

CalibrationResult CalibrationEngine::validateManual(float candidate, float previous) {
    return {validCalibrationFactor(candidate),previous,validCalibrationFactor(candidate)?candidate:previous};
}
