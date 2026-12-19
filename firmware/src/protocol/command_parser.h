#pragma once
#include <stddef.h>
#include <stdint.h>
#include "protocol_types.h"

enum class CommandParseResult : uint8_t { Valid, InvalidJson, InvalidCorrelation, SchemaError, UnknownCommand };
struct CommandParseOutcome { CommandParseResult result=CommandParseResult::InvalidJson; ParsedCommand command{}; char errorField[64]{}; CommandPayloadHash payloadHash{}; };

class CommandParser {
public:
    static CommandParseOutcome parse(const char* payload,size_t length);
};
