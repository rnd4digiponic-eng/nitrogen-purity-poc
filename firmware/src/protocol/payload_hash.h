#pragma once

#include <stddef.h>
#include "protocol_types.h"

bool computeCommandPayloadHash(const char* payload,size_t length,CommandPayloadHash& output);
