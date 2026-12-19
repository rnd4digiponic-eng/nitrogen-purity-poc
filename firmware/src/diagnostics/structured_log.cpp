#include "diagnostics/structured_log.h"
#include <Arduino.h>
void StructuredLog::info(const char*event,const char*id,const char*detail){Serial.printf("{\"level\":\"info\",\"event\":\"%s\",\"message_id\":%s%s%s,\"detail\":\"%s\"}\n",event,id?"\"":"null",id?id:"",id?"\"":"",detail?detail:"");}
void StructuredLog::warning(const char*event,const char*code,const char*id){Serial.printf("{\"level\":\"warning\",\"event\":\"%s\",\"code\":\"%s\",\"message_id\":%s%s%s}\n",event,code,id?"\"":"null",id?id:"",id?"\"":"");}
void StructuredLog::error(const char*event,const char*code,const char*id){Serial.printf("{\"level\":\"error\",\"event\":\"%s\",\"code\":\"%s\",\"message_id\":%s%s%s}\n",event,code,id?"\"":"null",id?id:"",id?"\"":"");}
