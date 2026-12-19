#include "storage/wifi_store.h"
#include "storage/crc32.h"
#include <Preferences.h>
#include <cstring>

namespace {
Preferences prefs;
constexpr uint32_t MAGIC=0x4E505746U;
struct Record { uint32_t magic; WifiConfigRecord value; uint32_t crc; uint8_t committed; };

uint32_t recordCrc(Record record){record.crc=0;return crc32(&record,sizeof(record));}
bool readRaw(const char*key,Record&record){
    if(!prefs.isKey(key))return false;
    if(prefs.getBytesLength(key)!=sizeof(record)||prefs.getBytes(key,&record,sizeof(record))!=sizeof(record))return false;
    return record.magic==MAGIC&&record.crc==recordCrc(record);
}
bool readCommitted(const char*key,Record&record){return readRaw(key,record)&&record.committed==1;}
bool writeVerified(const char*key,const Record&record){
    if(prefs.putBytes(key,&record,sizeof(record))!=sizeof(record))return false;
    Record verify{};return readRaw(key,verify)&&std::memcmp(&record,&verify,sizeof(record))==0;
}
void removeIfPresent(const char*key){if(prefs.isKey(key))prefs.remove(key);}
}

bool WifiStore::begin(){return prefs.begin("wificfg",false);}

bool WifiStore::validate(const WifiConfigRecord& value) const {
    const bool any=value.primary.enabled||value.backup.enabled;
    const auto validProfile=[](const WifiProfile&profile){
        if(!profile.enabled)return true;
        const size_t ssidLength=strnlen(profile.ssid,sizeof(profile.ssid));
        const size_t passwordLength=strnlen(profile.password,sizeof(profile.password));
        return ssidLength>=1&&ssidLength<=32&&passwordLength>=8&&passwordLength<=64;
    };
    return value.schema_version==1&&value.revision>0&&any&&
           validProfile(value.primary)&&validProfile(value.backup);
}

bool WifiStore::load(WifiConfigRecord& output){
    Record a{},b{};
    const bool validA=readCommitted("slot_a",a)&&validate(a.value);
    const bool validB=readCommitted("slot_b",b)&&validate(b.value);
    if(!validA&&!validB){
        output={};output.primary.slot=WifiSlot::Primary;output.primary.priority=1;
        output.backup.slot=WifiSlot::Backup;output.backup.priority=2;return false;
    }
    output=(!validB||(validA&&a.value.revision>=b.value.revision))?a.value:b.value;
    return true;
}

bool WifiStore::stage(const WifiConfigRecord& candidate){
    if(!validate(candidate))return false;
    Record record{MAGIC,candidate,0,0};record.crc=recordCrc(record);
    return writeVerified("staging",record);
}

bool WifiStore::commitStaged(){
    Record staging{};
    if(!readRaw("staging",staging)||staging.committed!=0||!validate(staging.value))return false;
    Record a{},b{};
    const bool validA=readCommitted("slot_a",a)&&validate(a.value);
    const bool validB=readCommitted("slot_b",b)&&validate(b.value);
    const char*target=(!validA||(validB&&b.value.revision>=a.value.revision))?"slot_a":"slot_b";

    // First write remains invisible to load(); the previous committed slot is
    // still authoritative if power is lost here.
    Record candidate=staging;candidate.committed=0;candidate.crc=recordCrc(candidate);
    if(!writeVerified(target,candidate))return false;
    candidate.committed=1;candidate.crc=recordCrc(candidate);
    if(!writeVerified(target,candidate))return false;
    Record verify{};
    if(!readCommitted(target,verify)||!validate(verify.value)||
       verify.value.revision!=staging.value.revision)return false;
    removeIfPresent("staging");return true;
}

void WifiStore::rollbackStaged(){removeIfPresent("staging");}
