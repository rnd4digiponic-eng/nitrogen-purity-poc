#pragma once
#include <ArduinoJson.h>
#include "protocol_types.h"

class SchemaValidator {
public:
    static CommandType commandType(const char* name);
    static bool validateData(CommandType type, JsonObjectConst data, ParsedCommand& output, char* errorField, size_t errorFieldSize);
    static bool isReadOnly(CommandType type);
    static bool isSafeStop(CommandType type);
    static bool isAsync(CommandType type);
};
