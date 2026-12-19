#include "diagnostics/metrics.h"
#include <Arduino.h>
Metrics metrics;
void Metrics::increment(volatile uint32_t&v){noInterrupts();++v;interrupts();}
MetricsSnapshot Metrics::snapshot()const{noInterrupts();MetricsSnapshot s{inboundDropped,invalidJson,mqttReconnects,sensorFrames,sensorInvalidFrames,pressureTrips};interrupts();return s;}
