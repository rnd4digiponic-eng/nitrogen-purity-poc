#include "storage/outbox_store.h"
#include "storage/crc32.h"
#include "protocol/message_id.h"
#include "build_config.h"
#include <LittleFS.h>
#include <cstdio>
#include <cstring>

namespace {
constexpr uint32_t MAGIC=0x4E504F43U;
constexpr uint8_t SLOTS=64;
struct Header{
    uint32_t magic,sequence,headerCrc,payloadCrc;
    uint16_t length,retryCount;
    uint8_t priority,kind,qos,retained;
    char messageId[37];
};
static_assert(sizeof(Header)+buildcfg::MQTT_MAX_PAYLOAD<=4608,"Outbox record budget");
void path(char*out,size_t n,uint8_t slot){std::snprintf(out,n,"/outbox/q%02u.bin",slot);}
bool slotFromPath(const char*filename,uint8_t&slot){
    if(!filename)return false;
    const char*base=std::strrchr(filename,'/');
    base=base?base+1:filename;
    if(std::strlen(base)!=7||base[0]!='q'||base[1]<'0'||base[1]>'9'||
       base[2]<'0'||base[2]>'9'||std::strcmp(base+3,".bin")!=0)return false;
    const uint8_t value=static_cast<uint8_t>((base[1]-'0')*10+(base[2]-'0'));
    if(value>=SLOTS)return false;
    slot=value;return true;
}
struct Guard{
    SemaphoreHandle_t mutex;bool locked;
    explicit Guard(SemaphoreHandle_t m):mutex(m),locked(m&&xSemaphoreTake(m,portMAX_DELAY)==pdTRUE){}
    ~Guard(){if(locked)xSemaphoreGive(mutex);}
};
bool headerValid(Header header,size_t fileSize){
    const uint32_t expected=header.headerCrc;header.headerCrc=0;
    return expected==crc32(&header,sizeof(header))&&header.magic==MAGIC&&
        header.length>0&&header.length<=buildcfg::MQTT_MAX_PAYLOAD&&
        fileSize==sizeof(Header)+header.length&&header.priority<=1&&
        header.kind>=static_cast<uint8_t>(TopicKind::Response)&&
        header.kind<=static_cast<uint8_t>(TopicKind::Event)&&
        header.qos==1&&header.retained==0&&header.messageId[36]=='\0'&&
        MessageId::validUuidV4(header.messageId);
}
}
bool OutboxStore::begin(){
    mutex_=xSemaphoreCreateMutex();
    if(!mutex_||(!LittleFS.exists("/outbox")&&!LittleFS.mkdir("/outbox")))return false;
    scan();return true;
}
void OutboxStore::scan(){
    count_=0;usedBytes_=0;nextSequence_=1;healthy_=true;
    for(uint8_t i=0;i<SLOTS;++i){occupied_[i]=false;corrupt_[i]=false;}
    File directory=LittleFS.open("/outbox","r");
    if(!directory||!directory.isDirectory()){healthy_=false;return;}
    File file=directory.openNextFile();
    while(file){
        uint8_t i=0;
        if(file.isDirectory()||!slotFromPath(file.name(),i)){file.close();file=directory.openNextFile();continue;}
        occupied_[i]=true;
        const size_t size=file.size();Header header{};
        const bool valid=file.read(reinterpret_cast<uint8_t*>(&header),sizeof(header))==sizeof(header)&&headerValid(header,size);
        file.close();++count_;usedBytes_+=size;
        if(!valid){corrupt_[i]=true;healthy_=false;file=directory.openNextFile();continue;} // Keep evidence, never silently erase.
        if(header.sequence>=nextSequence_)nextSequence_=header.sequence+1;
        file=directory.openNextFile();
    }
    directory.close();
}
bool OutboxStore::admissionAvailable()const{
    Guard lock(mutex_);if(!lock.locked||!healthy_)return false;
    const uint8_t freeRecords=SLOTS-count_.load();
    const uint32_t logicalFree=usedBytes_<buildcfg::OUTBOX_LOGICAL_LIMIT_BYTES?buildcfg::OUTBOX_LOGICAL_LIMIT_BYTES-usedBytes_:0;
    const size_t used=LittleFS.usedBytes(),total=LittleFS.totalBytes();
    const size_t physicalFree=used<total?total-used:0;
    return freeRecords>=buildcfg::OUTBOX_RESERVED_RECORDS&&
        logicalFree>=buildcfg::OUTBOX_RESERVED_BYTES&&physicalFree>=buildcfg::OUTBOX_RESERVED_BYTES;
}
bool OutboxStore::enqueue(OutboxPriority priority,const OutboundMqttMessage&meta,const char*payload){
    Guard lock(mutex_);
    if(!lock.locked||!healthy_||!payload||meta.length==0||meta.length>buildcfg::MQTT_MAX_PAYLOAD||
       meta.qos!=1||meta.retained||!MessageId::validUuidV4(meta.messageId))return false;
    const uint32_t recordBytes=sizeof(Header)+meta.length;
    if(count_>=SLOTS||usedBytes_+recordBytes>buildcfg::OUTBOX_LOGICAL_LIMIT_BYTES)return false;
    uint8_t empty=SLOTS;
    for(uint8_t i=0;i<SLOTS;++i){if(!occupied_[i]){empty=i;break;}}
    if(empty==SLOTS)return false;
    Header header{};header.magic=MAGIC;header.sequence=nextSequence_;
    header.payloadCrc=crc32(payload,meta.length);header.length=meta.length;
    header.priority=static_cast<uint8_t>(priority);header.kind=static_cast<uint8_t>(meta.kind);
    header.qos=meta.qos;header.retained=meta.retained;
    std::memcpy(header.messageId,meta.messageId,sizeof(header.messageId));
    header.headerCrc=crc32(&header,sizeof(header));
    constexpr const char*temporary="/outbox/pending.tmp";
    File file=LittleFS.open(temporary,"w");
    if(!file)return false;
    const bool written=file.write(reinterpret_cast<const uint8_t*>(&header),sizeof(header))==sizeof(header)&&
        file.write(reinterpret_cast<const uint8_t*>(payload),meta.length)==meta.length;
    file.flush();file.close();
    if(!written)return false;
    file=LittleFS.open(temporary,"r");Header check{};
    bool verified=file&&file.read(reinterpret_cast<uint8_t*>(&check),sizeof(check))==sizeof(check)&&
        std::memcmp(&check,&header,sizeof(check))==0;
    char block[256];size_t offset=0;
    while(verified&&offset<meta.length){
        const size_t wanted=meta.length-offset<sizeof(block)?meta.length-offset:sizeof(block);
        verified=file.readBytes(block,wanted)==wanted&&std::memcmp(block,payload+offset,wanted)==0;
        offset+=wanted;
    }
    file.close();if(!verified)return false;
    char filename[24];path(filename,sizeof(filename),empty);
    if(!LittleFS.rename(temporary,filename))return false;
    occupied_[empty]=true;++nextSequence_;++count_;usedBytes_+=recordBytes;return true;
}
bool OutboxStore::peek(OutboundMqttMessage&meta,char*payload,size_t capacity,size_t&length,uint8_t&slot){
    length=0;
    Guard lock(mutex_);
    if(!lock.locked||count_.load()==0)return false;
    // Corrupt entries are quarantined in place. Other readable mandatory records
    // remain replayable while admission is closed.
    for(uint8_t attempt=0;attempt<SLOTS;++attempt){
        bool found=false;Header best{};uint8_t bestSlot=0;
        for(uint8_t i=0;i<SLOTS;++i){
            if(corrupt_[i])continue;
            if(!occupied_[i])continue;
            char filename[24];path(filename,sizeof(filename),i);
            File file=LittleFS.open(filename,"r");
            if(!file){healthy_=false;return false;}
            Header header{};const size_t size=file.size();
            const bool valid=file.read(reinterpret_cast<uint8_t*>(&header),sizeof(header))==sizeof(header)&&headerValid(header,size);
            file.close();
            if(!valid){corrupt_[i]=true;healthy_=false;continue;}
            if(!found||header.priority<best.priority||(header.priority==best.priority&&header.sequence<best.sequence)){
                found=true;best=header;bestSlot=i;
            }
        }
        if(!found||best.length>=capacity)return false;
        char filename[24];path(filename,sizeof(filename),bestSlot);File file=LittleFS.open(filename,"r");
        if(file)file.seek(sizeof(Header));
        length=file?file.readBytes(payload,best.length):0;file.close();
        if(length!=best.length||crc32(payload,length)!=best.payloadCrc){
            corrupt_[bestSlot]=true;healthy_=false;length=0;continue;
        }
        payload[length]='\0';meta={};meta.length=best.length;meta.kind=static_cast<TopicKind>(best.kind);
        meta.qos=best.qos;meta.retained=best.retained;meta.mandatory=true;
        std::memcpy(meta.messageId,best.messageId,sizeof(meta.messageId));slot=bestSlot;return true;
    }
    return false;
}
bool OutboxStore::acknowledge(uint8_t slot){
    Guard lock(mutex_);if(!lock.locked||slot>=SLOTS||!occupied_[slot]||corrupt_[slot])return false;
    char filename[24];path(filename,sizeof(filename),slot);File file=LittleFS.open(filename,"r");
    const uint32_t bytes=file?file.size():0;file.close();
    if(!LittleFS.remove(filename))return false;
    occupied_[slot]=false;corrupt_[slot]=false;
    if(count_>0)--count_;
    usedBytes_=bytes<=usedBytes_?usedBytes_-bytes:0;
    return true;
}
