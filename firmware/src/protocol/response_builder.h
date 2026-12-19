#pragma once
#include <ArduinoJson.h>
#include "protocol_types.h"

class ResponseBuilder {
public:
    JsonObject begin(const char* messageId,const char* name,ResponseStatus status,const char* occurredAt,bool timeValid,uint32_t uptimeMs,const char* bootId);
    void setError(const char* code,const char* message,bool retryable);
    JsonObject errorDetails();
    size_t serialize(char* output,size_t capacity);
private:
    JsonDocument doc_;
};
