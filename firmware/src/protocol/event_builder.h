#pragma once
#include <ArduinoJson.h>

class EventBuilder {
public:
    JsonObject begin(const char*messageId,const char*name,const char*occurredAt,bool timeValid,uint32_t uptimeMs,const char*bootId,uint32_t sequence,uint32_t connectionSequence);
    size_t serialize(char*output,size_t capacity);
private:
    JsonDocument doc_;
};
