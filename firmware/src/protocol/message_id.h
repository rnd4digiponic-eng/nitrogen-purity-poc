#pragma once
#include <stddef.h>

class MessageId {
public:
    static void generate(char output[37]);
    static bool validUuidV4(const char* value);
    static bool validHardwareId(const char* value);
};
