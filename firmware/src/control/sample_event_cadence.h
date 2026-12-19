#pragma once

#include <stdint.h>

namespace SampleEventCadence {

// Returns true once when at least one interval boundary has passed. The
// anchor advances to the latest elapsed boundary rather than to `now`, so
// frame/task jitter cannot accumulate into cadence drift. When several
// intervals were missed, only one event is released and old intervals are not
// replayed. Unsigned subtraction keeps the calculation safe across millis()
// wraparound for the bounded operation durations used by this firmware.
inline bool consumeDue(uint32_t nowMs,uint32_t intervalMs,uint32_t& anchorMs){
    if(intervalMs==0U)return false;
    const uint32_t elapsed=static_cast<uint32_t>(nowMs-anchorMs);
    if(elapsed<intervalMs)return false;
    const uint32_t elapsedIntervals=elapsed/intervalMs;
    anchorMs=static_cast<uint32_t>(anchorMs+(elapsedIntervals*intervalMs));
    return true;
}

inline bool due(uint32_t nowMs,uint32_t intervalMs,uint32_t anchorMs){
    return intervalMs!=0U&&static_cast<uint32_t>(nowMs-anchorMs)>=intervalMs;
}

}
