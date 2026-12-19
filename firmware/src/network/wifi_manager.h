#pragma once
#include <stdint.h>
#include "config_types.h"

enum class WifiManagerState : uint8_t { Init, Scan, Select, Connecting, Verifying, Online, Backoff };

class WifiManager {
public:
    void begin(const WifiConfigRecord& config,const WifiProfile& factoryProfile);
    void loop(uint32_t nowMs,bool operationBusy);
    bool connected() const;
    bool transitionConnected();
    bool transitionDisconnected();
    WifiSlot activeSlot() const { return activeSlot_; }
    WifiSlot displaySlot() const { return activeSlot_!=WifiSlot::None?activeSlot_:selectedSlot_; }
    WifiManagerState state() const { return state_; }
    uint8_t attempt() const { return selectedIndex_; }
    const char* activeSsid() const;
    const char* displaySsid() const;
    uint32_t retryInMs(uint32_t nowMs) const;
    uint32_t statusRemainingMs(uint32_t nowMs) const;
    static const char* slotName(WifiSlot slot);
private:
    void selectNext(uint32_t nowMs);
    const WifiProfile* profile(WifiSlot slot) const;
    WifiConfigRecord config_{};
    WifiProfile factory_{};
    WifiManagerState state_=WifiManagerState::Init;
    WifiSlot selectedSlot_=WifiSlot::None;
    WifiSlot activeSlot_=WifiSlot::None;
    uint8_t selectedIndex_=0;
    uint8_t cycle_=0;
    uint32_t stateStartedMs_=0;
    uint32_t backoffUntilMs_=0;
    bool lastConnected_=false;
    bool connectedEdge_=false;
    bool disconnectedEdge_=false;
};
