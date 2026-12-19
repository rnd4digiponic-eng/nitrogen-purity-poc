#pragma once
#include "config_types.h"

class ConfigStore {
public:
    bool begin();
    bool load(AppConfig& output, bool& usedDefaults);
    bool save(const AppConfig& input);
private:
    bool valid(const AppConfig& input) const;
};
