#pragma once
#include <stdint.h>

struct MetricsSnapshot {
    uint32_t inboundDropped=0;
    uint32_t invalidJson=0;
    uint32_t mqttReconnects=0;
    uint32_t sensorFrames=0;
    uint32_t sensorInvalidFrames=0;
    uint32_t pressureTrips=0;
};

class Metrics {
public:
    void increment(volatile uint32_t& value);
    MetricsSnapshot snapshot() const;
    volatile uint32_t inboundDropped=0;
    volatile uint32_t invalidJson=0;
    volatile uint32_t mqttReconnects=0;
    volatile uint32_t sensorFrames=0;
    volatile uint32_t sensorInvalidFrames=0;
    volatile uint32_t pressureTrips=0;
};
extern Metrics metrics;
