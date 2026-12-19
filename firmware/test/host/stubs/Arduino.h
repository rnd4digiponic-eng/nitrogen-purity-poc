#pragma once
#include <stdint.h>

class SerialStub {
public:
    int printf(const char*,...){return 0;}
};

extern SerialStub Serial;

inline uint32_t arduinoLongDelayCalls=0;
inline uint32_t arduinoDelayMicrosecondsTotal=0;
inline void delayMicroseconds(unsigned int duration){
    arduinoDelayMicrosecondsTotal+=duration;
    if(duration>=1500U)++arduinoLongDelayCalls;
}
