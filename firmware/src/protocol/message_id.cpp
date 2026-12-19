#include "protocol/message_id.h"
#include <esp_system.h>
#include <cstdio>
#include <cstring>
#include <cctype>

void MessageId::generate(char output[37]){
    uint8_t bytes[16];esp_fill_random(bytes,sizeof(bytes));bytes[6]=(bytes[6]&0x0FU)|0x40U;bytes[8]=(bytes[8]&0x3FU)|0x80U;
    std::snprintf(output,37,"%02x%02x%02x%02x-%02x%02x-%02x%02x-%02x%02x-%02x%02x%02x%02x%02x%02x",bytes[0],bytes[1],bytes[2],bytes[3],bytes[4],bytes[5],bytes[6],bytes[7],bytes[8],bytes[9],bytes[10],bytes[11],bytes[12],bytes[13],bytes[14],bytes[15]);
}

bool MessageId::validUuidV4(const char* v){if(!v||std::strlen(v)!=36)return false;for(size_t i=0;i<36;++i){if(i==8||i==13||i==18||i==23){if(v[i]!='-')return false;}else if(!std::isxdigit(static_cast<unsigned char>(v[i]))||std::isupper(static_cast<unsigned char>(v[i])))return false;}return v[14]=='4'&&(v[19]=='8'||v[19]=='9'||v[19]=='a'||v[19]=='b');}
bool MessageId::validHardwareId(const char* v){if(!v||std::strlen(v)!=12)return false;for(size_t i=0;i<12;++i)if(!((v[i]>='0'&&v[i]<='9')||(v[i]>='a'&&v[i]<='f')))return false;return true;}
