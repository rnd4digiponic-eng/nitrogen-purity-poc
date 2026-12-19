#include "storage/outbox_store.h"
#include <LittleFS.h>
#include <cassert>
#include <cstring>
#include <iostream>

int main(){
    OutboxStore store;assert(store.begin());assert(store.admissionAvailable());
    OutboundMqttMessage meta{};meta.kind=TopicKind::Response;meta.qos=1;meta.mandatory=true;meta.length=4;
    std::strcpy(meta.messageId,"12345678-1234-4234-8234-123456789abc");
    assert(store.enqueue(OutboxPriority::P1Terminal,meta,"TERM"));
    meta.kind=TopicKind::Event;assert(store.enqueue(OutboxPriority::P0Safety,meta,"SAFE"));
    char payload[4097];size_t length=0;uint8_t slot=0;OutboundMqttMessage stored{};
    assert(store.peek(stored,payload,sizeof(payload),length,slot));assert(std::strcmp(payload,"SAFE")==0);
    assert(store.count()==2); // Merely reading is not an ACK.
    assert(store.acknowledge(slot));assert(store.count()==1);
    assert(store.peek(stored,payload,sizeof(payload),length,slot));assert(std::strcmp(payload,"TERM")==0);
    assert(std::strcmp(stored.messageId,meta.messageId)==0);
    // A failed write preserves old data; a retry can commit normally.
    host::failFileWrite=true;assert(!store.enqueue(OutboxPriority::P1Terminal,meta,"NEXT"));host::failFileWrite=false;
    assert(store.count()==1);assert(store.enqueue(OutboxPriority::P1Terminal,meta,"NEXT"));
    // Corrupt the first record. Keep it for maintenance and replay the next readable one.
    host::files["/outbox/q00.bin"].back()^=0xff;
    assert(store.peek(stored,payload,sizeof(payload),length,slot));assert(std::strcmp(payload,"NEXT")==0);
    assert(!store.healthy());assert(!store.admissionAvailable());
    assert(host::files.count("/outbox/q00.bin")==1);
    assert(!store.acknowledge(0));assert(store.acknowledge(slot));
    // Record and byte reserve independently close admission without deleting terminals.
    host::files.clear();OutboxStore bytes;assert(bytes.begin());
    char full[4097];std::memset(full,'x',4096);full[4096]='\0';meta.length=4096;
    unsigned count=0;while(bytes.admissionAvailable()){assert(bytes.enqueue(OutboxPriority::P1Terminal,meta,full));++count;}
    assert(count<56);assert(bytes.count()==count);
    assert(bytes.enqueue(OutboxPriority::P0Safety,meta,full));
    std::cout<<"outbox: priority/FIFO, ACK, failed write, corruption quarantine, reserve passed\n";
}
