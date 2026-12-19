#pragma once
// Host-only NVS model. Never included by the ESP32 build.
#include <map>
#include <string>
#include <vector>
#include <cstring>
#include <cstdint>
namespace host {
inline std::map<std::string,std::vector<uint8_t>> nvs;
inline bool failNvsWrite=false;
}
class Preferences {
    std::string prefix;
public:
    bool begin(const char*name,bool=false){prefix=std::string(name)+"/";return true;}
    bool isKey(const char*key){return host::nvs.count(prefix+key)>0;}
    size_t getBytesLength(const char*key){auto i=host::nvs.find(prefix+key);return i==host::nvs.end()?0:i->second.size();}
    size_t getBytes(const char*key,void*out,size_t n){auto i=host::nvs.find(prefix+key);if(i==host::nvs.end()||i->second.size()!=n)return 0;std::memcpy(out,i->second.data(),n);return n;}
    size_t putBytes(const char*key,const void*data,size_t n){if(host::failNvsWrite)return 0;auto*p=static_cast<const uint8_t*>(data);host::nvs[prefix+key]={p,p+n};return n;}
};
