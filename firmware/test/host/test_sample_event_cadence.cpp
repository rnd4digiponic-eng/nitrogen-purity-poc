#include "control/sample_event_cadence.h"
#include <cassert>
#include <cstdint>
#include <iostream>

int main(){
    uint32_t anchor=0;
    assert(!SampleEventCadence::consumeDue(999,1000,anchor));
    assert(anchor==0);
    assert(SampleEventCadence::consumeDue(1005,1000,anchor));
    assert(anchor==1000);
    assert(!SampleEventCadence::consumeDue(1998,1000,anchor));
    assert(SampleEventCadence::consumeDue(2003,1000,anchor));
    assert(anchor==2000);

    anchor=1000;
    assert(SampleEventCadence::consumeDue(4600,1000,anchor));
    assert(anchor==4000);
    assert(!SampleEventCadence::consumeDue(4600,1000,anchor));

    anchor=0xFFFFFF00U;
    assert(!SampleEventCadence::consumeDue(0x00000200U,1000,anchor));
    assert(SampleEventCadence::consumeDue(0x00000320U,1000,anchor));
    assert(anchor==0x000002E8U);
    assert(!SampleEventCadence::consumeDue(0x00000320U,1000,anchor));

    std::cout<<"sample_event_cadence: jitter, no-replay, and wraparound passed\n";
}
