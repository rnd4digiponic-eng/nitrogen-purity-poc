#include "storage/dedup_store.h"
#include "protocol/payload_hash.h"
#include <Preferences.h>
#include <LittleFS.h>
#include <cassert>
#include <cstdio>
#include <cstring>
#include <iostream>

int main(){
    const char*id="12345678-1234-4234-8234-123456789abc";
    const char*name="measurement.start";
    const char*payload="{\"status\":\"completed\",\"data\":{\"sample_count\":6}}";
    CommandPayloadHash hash{},different{};
    assert(computeCommandPayloadHash("abc",3,hash));
    assert(hash.bytes[0]==0xba&&hash.bytes[31]==0xad); // SHA-256 known vector.
    assert(computeCommandPayloadHash("abd",3,different));
    DedupStore store;assert(store.begin());
    char output[4097];size_t length=0;
    assert(store.lookup(id,name,hash,output,sizeof(output),length)==DedupResult::NotFound);
    assert(store.saveTerminal(id,name,hash,payload,std::strlen(payload),ResponseStatus::Completed));
    assert(store.lookup(id,name,hash,output,sizeof(output),length)==DedupResult::ReplayAvailable);
    assert(std::strcmp(output,payload)==0);
    const size_t records=host::nvs.size();
    assert(store.saveTerminal(id,name,hash,payload,std::strlen(payload),ResponseStatus::Completed));
    assert(host::nvs.size()==records);
    assert(!store.saveTerminal(id,name,hash,"different terminal",18,ResponseStatus::Failed));
    assert(store.lookup(id,name,different,output,sizeof(output),length)==DedupResult::Conflict);
    DedupStore reboot;assert(reboot.begin());
    assert(reboot.lookup(id,name,hash,output,sizeof(output),length)==DedupResult::ReplayAvailable);
    for(unsigned i=1;i<=8;++i){char uuid[37];std::snprintf(uuid,sizeof(uuid),"12345678-1234-4234-8234-%012u",i);assert(reboot.saveTerminal(uuid,name,hash,payload,std::strlen(payload),ResponseStatus::Completed));}
    assert(reboot.lookup(id,name,hash,output,sizeof(output),length)==DedupResult::PayloadMissing);
    assert(host::nvs.size()==9);
    // Failed writes never create a tombstone for a terminal that did not commit.
    host::failFileWrite=true;
    const char*next="12345678-1234-4234-8234-123456789abd";
    assert(!reboot.saveTerminal(next,name,hash,payload,std::strlen(payload),ResponseStatus::Completed));
    host::failFileWrite=false;
    assert(reboot.lookup(next,name,hash,output,sizeof(output),length)==DedupResult::NotFound);
    host::failNvsWrite=true;
    assert(!reboot.saveTerminal(next,name,hash,payload,std::strlen(payload),ResponseStatus::Completed));
    host::failNvsWrite=false;
    assert(reboot.saveTerminal(next,name,hash,payload,std::strlen(payload),ResponseStatus::Completed));
    // Corrupt persisted metadata must fail closed rather than forget the ID.
    host::nvs.begin()->second[0]^=0xff;
    DedupStore corrupt;assert(!corrupt.begin());
    assert(corrupt.lookup(next,name,hash,output,sizeof(output),length)==DedupResult::PayloadMissing);
    // A payload corruption also blocks replay and new execution.
    host::files.clear();host::nvs.clear();DedupStore fresh;assert(fresh.begin());
    assert(fresh.saveTerminal(id,name,hash,payload,std::strlen(payload),ResponseStatus::Completed));
    host::files["/dedup/r00.bin"][0]^=0xff;
    assert(fresh.lookup(id,name,hash,output,sizeof(output),length)==DedupResult::PayloadMissing);
    assert(!fresh.healthy());
    std::cout<<"dedup: SHA-256, immutable replay, restart, eviction, failed writes, CRC corruption passed\n";
}
