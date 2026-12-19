#pragma once
#include "config_types.h"

class WifiStore {
public:
    bool begin();
    bool load(WifiConfigRecord& output);
    bool stage(const WifiConfigRecord& candidate);
    bool commitStaged();
    void rollbackStaged();
private:
    bool validate(const WifiConfigRecord& value) const;
};
