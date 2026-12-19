#include "protocol/command_parser.h"
#include "protocol/schema_validator.h"
#include "protocol/message_id.h"
#include "protocol/payload_hash.h"
#include <ArduinoJson.h>
#include <cstring>
#include <cstdio>

CommandParseOutcome CommandParser::parse(const char* payload,size_t length){
    CommandParseOutcome out{};if(!computeCommandPayloadHash(payload,length,out.payloadHash)){out.result=CommandParseResult::InvalidJson;return out;}
    JsonDocument doc;const auto err=deserializeJson(doc,payload,length);if(err||!doc.is<JsonObject>()){out.result=CommandParseResult::InvalidJson;return out;}
    JsonObjectConst root=doc.as<JsonObjectConst>();
    if(!root["message_id"].is<const char*>()||!root["name"].is<const char*>()){out.result=CommandParseResult::InvalidCorrelation;return out;}
    const char*id=root["message_id"];const char*name=root["name"];
    if(!MessageId::validUuidV4(id)||strnlen(name,sizeof(out.command.name))>=sizeof(out.command.name)){out.result=CommandParseResult::InvalidCorrelation;return out;}
    std::strncpy(out.command.messageId,id,sizeof(out.command.messageId)-1);std::strncpy(out.command.name,name,sizeof(out.command.name)-1);
    static const char*allowed[]={"message_id","name","issued_at","expires_at","data"};
    for(JsonPairConst pair:root){bool known=false;for(const char*k:allowed)if(std::strcmp(pair.key().c_str(),k)==0){known=true;break;}if(!known){out.result=CommandParseResult::SchemaError;std::snprintf(out.errorField,sizeof(out.errorField),"%s",pair.key().c_str());return out;}}
    if(root.size()!=5||!root["issued_at"].is<const char*>()||!root["expires_at"].is<const char*>()||!root["data"].is<JsonObjectConst>()){out.result=CommandParseResult::SchemaError;std::strncpy(out.errorField,"envelope",sizeof(out.errorField)-1);return out;}
    if(strnlen(root["issued_at"].as<const char*>(),sizeof(out.command.issuedAt))>=sizeof(out.command.issuedAt)){out.result=CommandParseResult::SchemaError;std::strncpy(out.errorField,"issued_at",sizeof(out.errorField)-1);return out;}
    if(strnlen(root["expires_at"].as<const char*>(),sizeof(out.command.expiresAt))>=sizeof(out.command.expiresAt)){out.result=CommandParseResult::SchemaError;std::strncpy(out.errorField,"expires_at",sizeof(out.errorField)-1);return out;}
    std::strncpy(out.command.issuedAt,root["issued_at"],sizeof(out.command.issuedAt)-1);
    std::strncpy(out.command.expiresAt,root["expires_at"],sizeof(out.command.expiresAt)-1);
    out.command.type=SchemaValidator::commandType(name);if(out.command.type==CommandType::Unknown){out.result=CommandParseResult::UnknownCommand;return out;}
    if(!SchemaValidator::validateData(out.command.type,root["data"].as<JsonObjectConst>(),out.command,out.errorField,sizeof(out.errorField))){out.result=CommandParseResult::SchemaError;if(!out.errorField[0])std::strncpy(out.errorField,"data",sizeof(out.errorField)-1);return out;}
    out.result=CommandParseResult::Valid;return out;
}
