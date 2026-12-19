#include "protocol/payload_hash.h"
#include <mbedtls/sha256.h>

bool computeCommandPayloadHash(const char* payload,size_t length,CommandPayloadHash& output) {
    if(payload==nullptr||length==0) return false;
    return mbedtls_sha256_ret(
        reinterpret_cast<const unsigned char*>(payload),
        length,
        output.bytes,
        0
    )==0;
}
