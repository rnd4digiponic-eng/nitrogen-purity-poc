#pragma once
#include "protocol_types.h"

class MachineFsm {
public:
    MachineState state() const { return state_; }
    bool transition(MachineState next);
    static const char* name(MachineState state);
private:
    bool allowed(MachineState from, MachineState to) const;
    MachineState state_ = MachineState::Booting;
};
