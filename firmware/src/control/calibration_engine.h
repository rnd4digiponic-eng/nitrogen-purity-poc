#pragma once
#include "config_types.h"

struct CalibrationResult {
    bool valid = false;
    float previousFactor = 1.0F;
    float newFactor = 1.0F;
};

class CalibrationEngine {
public:
    static CalibrationResult calculateAuto(float stableRawOxygen, float targetOxygen, float previousFactor, const CalibrationConfig& config);
    static CalibrationResult validateManual(float candidate, float previousFactor);
};
