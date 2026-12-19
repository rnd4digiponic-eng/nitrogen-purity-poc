#pragma once
#include <stdint.h>

namespace lcdboot {
static constexpr uint8_t ATTEMPTS = 3;

template<typename ProbeFn, typename WaitFn>
bool detect(ProbeFn probe, WaitFn waitBetweenAttempts) {
    for(uint8_t attempt=0;attempt<ATTEMPTS;++attempt){
        if(probe())return true;
        if(attempt+1U<ATTEMPTS)waitBetweenAttempts();
    }
    return false;
}
}
