#pragma once
#include <stddef.h>
#include <stdint.h>

inline uint32_t crc32(const void* data, size_t length) {
    const auto* bytes=static_cast<const uint8_t*>(data);
    uint32_t crc=0xFFFFFFFFU;
    for(size_t i=0;i<length;++i){
        crc^=bytes[i];
        for(uint8_t bit=0;bit<8;++bit) crc=(crc>>1U)^(0xEDB88320U & static_cast<uint32_t>(-static_cast<int32_t>(crc&1U)));
    }
    return ~crc;
}
