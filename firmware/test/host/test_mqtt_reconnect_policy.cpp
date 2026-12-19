#include "network/mqtt_reconnect_policy.h"

#include <cassert>
#include <cstdint>
#include <iostream>

int main(){
    constexpr uint32_t expected[]={1000U,2000U,4000U,8000U,16000U,32000U,60000U,60000U};
    uint32_t delay=mqtt_reconnect::INITIAL_BACKOFF_MS;
    for(uint32_t value:expected){
        assert(delay==value);
        delay=mqtt_reconnect::nextBackoffMs(delay);
    }
    assert(mqtt_reconnect::activeRetryNumber(0)==1U);
    assert(mqtt_reconnect::activeRetryNumber(1)==2U);
    assert(mqtt_reconnect::activeRetryNumber(254)==255U);
    assert(mqtt_reconnect::activeRetryNumber(255)==255U);
    assert(mqtt_reconnect::applyJitterMs(1000U,0U)==1000U);
    assert(mqtt_reconnect::applyJitterMs(1000U,500U)==1500U);
    assert(mqtt_reconnect::applyJitterMs(1000U,501U)==1000U);
    assert(mqtt_reconnect::applyJitterMs(mqtt_reconnect::MAX_BACKOFF_MS,500U)==60500U);
    std::cout<<"mqtt_reconnect_policy: 1-based retry, jitter, and bounded backoff passed\n";
    return 0;
}
