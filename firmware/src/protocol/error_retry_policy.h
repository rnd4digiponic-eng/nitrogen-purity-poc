#pragma once

#include "error_codes.h"
#include <cstring>

// Retryability is a property of the stable error code, not of the generic
// response status. Unknown/internal/safety codes default to non-retryable so a
// caller never suggests repeating a physical action without an explicit V2.4
// policy.
inline bool controlErrorRetryable(const char* code){
    if(code==nullptr)return false;
    return std::strcmp(code,errors::DEVICE_BUSY)==0||
        std::strcmp(code,errors::OPERATION_NOT_ACTIVE)==0||
        std::strcmp(code,errors::SENSOR_FRAME_TIMEOUT)==0||
        std::strcmp(code,errors::MEASUREMENT_PRECHECK_FAILED)==0||
        std::strcmp(code,errors::MEASUREMENT_STABILITY_TIMEOUT)==0||
        std::strcmp(code,errors::MEASUREMENT_CANCELLED)==0||
        std::strcmp(code,errors::PRESSURE_NOT_SAFE_TO_START)==0||
        std::strcmp(code,errors::PRESSURE_NOT_SAFE_TO_RESET)==0||
        std::strcmp(code,errors::CALIBRATION_NOT_STABLE)==0;
}
