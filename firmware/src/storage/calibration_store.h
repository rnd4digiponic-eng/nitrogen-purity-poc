#pragma once
#include <stdint.h>

enum class CalibrationMethod : uint8_t { Factory, Auto, Manual };
struct CalibrationRecord { uint32_t revision=1; float factor=1.0F; float rawReference=0.0F; CalibrationMethod method=CalibrationMethod::Factory; char updatedAt[30]{}; };

class CalibrationStore {
public:
    bool begin();
    bool load(CalibrationRecord& output);
    bool save(const CalibrationRecord& value);
};
