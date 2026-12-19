#pragma once
#include <stdint.h>
#include <time.h>
#include "config_types.h"
#include "protocol_types.h"
#include "protocol/command_time.h"
#include <atomic>

class TimeSync {
public:
    void configure(const TimeConfig& config) { config_=config; }
    void begin();
    void loop(bool networkAvailable,uint32_t nowMs,bool urgentRequested);
    bool valid(uint32_t nowMs) const;
    bool formatNow(char output[30],uint32_t nowMs) const;
    bool formatAtUptime(char output[30],uint32_t nowMs,uint32_t targetUptimeMs) const;
    CommandTimeResult validateCommand(const ParsedCommand& command,uint32_t nowMs) const;
    bool requestAllowed(uint32_t nowMs) const;
    static bool parseUtc(const char* value,time_t& output);
private:
    bool performSync(uint32_t nowMs);
    TimeConfig config_{};
    std::atomic<uint32_t> lastSyncUptimeMs_{0};
    uint32_t lastAttemptUptimeMs_=0;
    std::atomic<bool> everSynced_{false};
    std::atomic<bool> inFlight_{false};
    bool attempted_=false;
};
