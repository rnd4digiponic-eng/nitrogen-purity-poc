#include "storage/dedup_store.h"
#include "storage/crc32.h"
#include "protocol/payload_hash.h"
#include "protocol/message_id.h"
#include <Preferences.h>
#include <LittleFS.h>
#include <mbedtls/sha256.h>
#include <cstdio>
#include <cstring>

namespace {
Preferences prefs;
void key(char* out, size_t n, uint8_t i) { std::snprintf(out, n, "d%02u", i); }
void path(char* out, size_t n, uint8_t i) { std::snprintf(out, n, "/dedup/r%02u.bin", i); }
bool binaryUuid(const char* text, uint8_t output[16]) {
    if (!MessageId::validUuidV4(text)) return false;
    uint8_t index = 0;
    auto nibble = [](char c) -> uint8_t { return c <= '9' ? c - '0' : c - 'a' + 10; };
    for (size_t i = 0; i < 36;) {
        if (text[i] == '-') { ++i; continue; }
        output[index++] = (nibble(text[i]) << 4) | nibble(text[i + 1]);
        i += 2;
    }
    return index == 16;
}
bool fileHash(const char* filename, size_t expectedLength, uint8_t output[32]) {
    File file = LittleFS.open(filename, "r");
    if (!file || file.size() != expectedLength) return false;
    mbedtls_sha256_context context;
    mbedtls_sha256_init(&context);
    bool ok = mbedtls_sha256_starts_ret(&context, 0) == 0;
    uint8_t buffer[256];
    size_t remaining = expectedLength;
    while (ok && remaining) {
        const size_t wanted = remaining < sizeof(buffer) ? remaining : sizeof(buffer);
        const size_t count = file.read(buffer, wanted);
        ok = count == wanted && mbedtls_sha256_update_ret(&context, buffer, count) == 0;
        remaining -= count;
    }
    ok = ok && mbedtls_sha256_finish_ret(&context, output) == 0;
    mbedtls_sha256_free(&context);
    file.close();
    return ok;
}
}

bool DedupStore::begin() {
    healthy_ = (LittleFS.exists("/dedup") || LittleFS.mkdir("/dedup")) && prefs.begin("dedup", false);
    if (!healthy_) return false;
    nextTombstone_=0;nextReplay_=0;nextGeneration_=1;
    for (uint8_t i = 0; i < buildcfg::DEDUP_TOMBSTONE_COUNT; ++i) {
        Tombstone entry{};
        if(readTombstone(i, entry)&&entry.generation>=nextGeneration_){
            if(entry.generation==UINT32_MAX){healthy_=false;return false;}
            nextGeneration_=entry.generation+1;
            nextTombstone_=(i+1)%buildcfg::DEDUP_TOMBSTONE_COUNT;
            if(entry.replaySlot!=NO_REPLAY_SLOT)nextReplay_=(entry.replaySlot+1)%buildcfg::DEDUP_EXACT_PAYLOAD_COUNT;
        }
    }
    return healthy_;
}

bool DedupStore::readTombstone(uint8_t slot, Tombstone& output) {
    char name[5]; key(name, sizeof(name), slot);
    if (!prefs.isKey(name)) return false;
    const size_t size = prefs.getBytesLength(name);
    if (size == 0) return false;
    if (size != sizeof(output) || prefs.getBytes(name, &output, sizeof(output)) != sizeof(output)) {
        healthy_ = false;
        return false;
    }
    const uint32_t expected = output.crc;
    output.crc = 0;
    const bool valid = expected == crc32(&output, sizeof(output)) && output.generation>0 &&
        output.length > 0 && output.length <= buildcfg::MQTT_MAX_PAYLOAD &&
        (output.replaySlot < buildcfg::DEDUP_EXACT_PAYLOAD_COUNT || output.replaySlot == NO_REPLAY_SLOT) &&
        output.terminalStatus >= static_cast<uint8_t>(ResponseStatus::Completed) &&
        output.terminalStatus <= static_cast<uint8_t>(ResponseStatus::Failed);
    output.crc = expected;
    if (!valid) healthy_ = false;
    return valid;
}

bool DedupStore::writeTombstone(uint8_t slot, Tombstone value) {
    char name[5]; key(name, sizeof(name), slot);
    value.crc = 0;
    value.crc = crc32(&value, sizeof(value));
    if (prefs.putBytes(name, &value, sizeof(value)) != sizeof(value)) return false;
    Tombstone check{};
    return readTombstone(slot, check) && std::memcmp(&check, &value, sizeof(value)) == 0;
}

DedupResult DedupStore::lookup(const char* id, const char* name, const CommandPayloadHash& hash,
                             char* payload, size_t capacity, size_t& length) {
    length = 0;
    uint8_t binaryId[16];
    if (!healthy_ || !binaryUuid(id, binaryId)) return DedupResult::PayloadMissing;
    for (uint8_t i = 0; i < buildcfg::DEDUP_TOMBSTONE_COUNT; ++i) {
        Tombstone entry{};
        if (!readTombstone(i, entry)) {
            if (!healthy_) return DedupResult::PayloadMissing;
            continue;
        }
        if (std::memcmp(entry.messageId, binaryId, 16) != 0) continue;
        if (entry.nameHash != crc32(name, std::strlen(name)) ||
            std::memcmp(entry.commandHash, hash.bytes, 32) != 0) return DedupResult::Conflict;
        if (entry.replaySlot == NO_REPLAY_SLOT || entry.length >= capacity) return DedupResult::PayloadMissing;
        char filename[24]; path(filename, sizeof(filename), entry.replaySlot);
        File file = LittleFS.open(filename, "r");
        if (!file || file.size() != entry.length) return DedupResult::PayloadMissing;
        length = file.readBytes(payload, entry.length);
        file.close();
        CommandPayloadHash actual{};
        if (length != entry.length || !computeCommandPayloadHash(payload, length, actual) ||
            std::memcmp(actual.bytes, entry.terminalHash, 32) != 0) {
            length = 0;
            healthy_ = false;
            return DedupResult::PayloadMissing;
        }
        payload[length] = '\0';
        return DedupResult::ReplayAvailable;
    }
    return DedupResult::NotFound;
}

bool DedupStore::saveTerminal(const char* id, const char* name, const CommandPayloadHash& hash,
                             const char* payload, size_t length, ResponseStatus status) {
    Tombstone entry{};
    if (!healthy_ || !name || !payload || length == 0 || length > buildcfg::MQTT_MAX_PAYLOAD ||
        status == ResponseStatus::Accepted || !binaryUuid(id, entry.messageId)) return false;
    CommandPayloadHash terminalHash{};
    if (!computeCommandPayloadHash(payload, length, terminalHash)) return false;
    entry.nameHash = crc32(name, std::strlen(name));
    std::memcpy(entry.commandHash, hash.bytes, 32);
    std::memcpy(entry.terminalHash, terminalHash.bytes, 32);
    entry.length = static_cast<uint16_t>(length);
    entry.generation=nextGeneration_;
    entry.terminalStatus = static_cast<uint8_t>(status);
    // Idempotent commit: never replace an existing terminal for the same ID.
    for (uint8_t i = 0; i < buildcfg::DEDUP_TOMBSTONE_COUNT; ++i) {
        Tombstone old{};
        if (!readTombstone(i, old)) { if (!healthy_) return false; continue; }
        if (std::memcmp(old.messageId, entry.messageId, 16) != 0) continue;
        if (old.nameHash != entry.nameHash || std::memcmp(old.commandHash, hash.bytes, 32) != 0 ||
            std::memcmp(old.terminalHash, terminalHash.bytes, 32) != 0 || old.replaySlot == NO_REPLAY_SLOT) return false;
        char filename[24]; path(filename, sizeof(filename), old.replaySlot);
        uint8_t actual[32];
        return fileHash(filename, length, actual) && std::memcmp(actual, terminalHash.bytes, 32) == 0;
    }
    // Eight payloads + one temporary payload fit the 36 KiB journal bound.
    constexpr const char* temporary = "/dedup/pending.tmp";
    File file = LittleFS.open(temporary, "w");
    if (!file || file.write(reinterpret_cast<const uint8_t*>(payload), length) != length) return false;
    file.flush(); file.close();
    uint8_t actual[32];
    if (!fileHash(temporary, length, actual) || std::memcmp(actual, terminalHash.bytes, 32) != 0) return false;
    // Evict only after the replacement verifies. A reset can lose replay
    // availability here but must never allow the old command to execute again.
    for (uint8_t i = 0; i < buildcfg::DEDUP_TOMBSTONE_COUNT; ++i) {
        Tombstone old{};
        if (!readTombstone(i, old)) { if (!healthy_) return false; continue; }
        if (old.replaySlot != nextReplay_) continue;
        old.replaySlot = NO_REPLAY_SLOT;
        if (!writeTombstone(i, old)) return false;
    }
    char filename[24]; path(filename, sizeof(filename), nextReplay_);
    if (!LittleFS.rename(temporary, filename)) return false;
    entry.replaySlot = nextReplay_;
    if (!writeTombstone(nextTombstone_, entry)) return false;
    nextReplay_ = (nextReplay_ + 1) % buildcfg::DEDUP_EXACT_PAYLOAD_COUNT;
    nextTombstone_ = (nextTombstone_ + 1) % buildcfg::DEDUP_TOMBSTONE_COUNT;
    ++nextGeneration_;
    // Cursor recovery derives from the committed record generation, avoiding
    // a separate NVS cursor write/power-loss window.
    if(nextGeneration_==0)healthy_=false;
    return true;
}
