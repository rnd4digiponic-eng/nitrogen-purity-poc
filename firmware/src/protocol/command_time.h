#pragma once
#include <stdint.h>

enum class CommandTimeResult : uint8_t { Allowed, TimeNotValid, IssuedInFuture, Expired, InvalidWindow };

namespace CommandTime {
// Canonical UTC: YYYY-MM-DDTHH:mm:ss.SSSZ. No local timezone, no normalization
// of impossible dates, and no loss of the millisecond component.
bool parseUtcMs(const char* value, int64_t& output);
CommandTimeResult validate(const char* issuedAt, const char* expiresAt, bool limitedCommand,
                          bool timeValid, int64_t nowMs, uint32_t skewToleranceMs);
}
