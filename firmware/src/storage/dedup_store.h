#pragma once
#include <stddef.h>
#include <stdint.h>
#include "build_config.h"
#include "protocol_types.h"

enum class DedupResult : uint8_t { NotFound, ReplayAvailable, PayloadMissing, Conflict };
class DedupStore {
public:
    bool begin();
    bool healthy() const { return healthy_; }
    DedupResult lookup(const char* id, const char* name, const CommandPayloadHash& hash,
                       char* payload, size_t capacity, size_t& length);
    bool saveTerminal(const char* id, const char* name, const CommandPayloadHash& hash,
                      const char* payload, size_t length, ResponseStatus status);
private:
    static constexpr uint8_t NO_REPLAY_SLOT = 0xFF;
    struct __attribute__((packed)) Tombstone {
        uint32_t generation;
        uint8_t messageId[16];
        uint32_t nameHash;
        uint8_t commandHash[32];
        uint8_t terminalHash[32];
        uint16_t length;
        uint8_t replaySlot;
        uint8_t terminalStatus;
        uint32_t crc;
    };
    static_assert(sizeof(Tombstone) * buildcfg::DEDUP_TOMBSTONE_COUNT <= 4096,
                  "Dedup tombstones exceed V2.4 4 KiB budget");
    bool readTombstone(uint8_t slot, Tombstone& output);
    bool writeTombstone(uint8_t slot, Tombstone value);
    uint8_t nextTombstone_ = 0;
    uint8_t nextReplay_ = 0;
    bool healthy_ = false;
    uint32_t nextGeneration_ = 1;
};
