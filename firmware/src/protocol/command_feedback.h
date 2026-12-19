#pragma once

#include <stdint.h>
#include "protocol/command_parser.h"
#include "protocol/command_time.h"

// Local audible feedback is determined by protocol validation, not by the
// eventual business result. A known command that passes schema/time validation
// receives the short valid callback even if admission later rejects it (busy,
// interlock, revision conflict, and similar preconditions).
enum class CommandFeedback : uint8_t { None, Valid, Invalid };

constexpr CommandFeedback commandFeedbackForParseResult(CommandParseResult result) {
    switch (result) {
        case CommandParseResult::Valid:
            // Time validation must run before the command is considered valid.
            return CommandFeedback::None;
        case CommandParseResult::InvalidJson:
        case CommandParseResult::InvalidCorrelation:
        case CommandParseResult::SchemaError:
        case CommandParseResult::UnknownCommand:
            return CommandFeedback::Invalid;
    }
    return CommandFeedback::Invalid;
}

constexpr CommandFeedback commandFeedbackForTimeResult(CommandTimeResult result) {
    return result == CommandTimeResult::Allowed ? CommandFeedback::Valid
                                                 : CommandFeedback::Invalid;
}
