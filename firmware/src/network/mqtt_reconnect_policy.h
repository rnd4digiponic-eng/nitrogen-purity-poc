#pragma once
#include <stdint.h>

namespace mqtt_reconnect {
constexpr uint32_t INITIAL_BACKOFF_MS=1000U;
constexpr uint32_t MAX_BACKOFF_MS=60000U;
constexpr uint32_t MAX_JITTER_MS=500U;

constexpr uint32_t nextBackoffMs(uint32_t currentMs){
    if(currentMs>=MAX_BACKOFF_MS)return MAX_BACKOFF_MS;
    return currentMs>MAX_BACKOFF_MS/2U?MAX_BACKOFF_MS:currentMs*2U;
}

constexpr uint32_t applyJitterMs(uint32_t baseDelayMs,uint32_t randomValue){
    return baseDelayMs+(randomValue%(MAX_JITTER_MS+1U));
}

constexpr uint8_t activeRetryNumber(uint8_t failureCount){
    return failureCount<255U?static_cast<uint8_t>(failureCount+1U):255U;
}
}
