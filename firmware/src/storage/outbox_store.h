#pragma once
#include <stddef.h>
#include <stdint.h>
#include "protocol_types.h"
#include <atomic>
#include <freertos/FreeRTOS.h>
#include <freertos/semphr.h>

enum class OutboxPriority : uint8_t { P0Safety=0, P1Terminal=1 };

class OutboxStore {
public:
    bool begin();
    bool admissionAvailable() const;
    bool enqueue(OutboxPriority priority,const OutboundMqttMessage& meta,const char* payload);
    bool peek(OutboundMqttMessage& meta,char* payload,size_t capacity,size_t& length,uint8_t& slot);
    bool acknowledge(uint8_t slot);
    uint8_t count() const { return count_; }
    bool healthy() const { return healthy_; }
private:
    std::atomic<uint8_t> count_{0};
    std::atomic<bool> healthy_{true};
    mutable SemaphoreHandle_t mutex_=nullptr;
    bool occupied_[64]{};
    bool corrupt_[64]{};
    uint32_t usedBytes_=0;
    uint32_t nextSequence_=1;
    void scan();
};
