#pragma once
#include <cstdint>
#include <cstddef>
inline void esp_fill_random(void*data,size_t n){auto*p=static_cast<uint8_t*>(data);for(size_t i=0;i<n;++i)p[i]=static_cast<uint8_t>(i);}
inline uint32_t esp_random(){return 0U;}
