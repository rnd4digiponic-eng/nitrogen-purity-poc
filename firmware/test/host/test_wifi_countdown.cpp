#include <WiFi.h>
#include "network/wifi_manager.h"

#include <cassert>
#include <cstring>
#include <iostream>

namespace {
WifiConfigRecord profiles(){
    WifiConfigRecord result{};
    result.primary.slot=WifiSlot::Primary;
    result.primary.enabled=true;
    std::strcpy(result.primary.ssid,"primary");
    std::strcpy(result.primary.password,"primary-pass");
    return result;
}

WifiProfile factoryProfile(){
    WifiProfile result{};
    result.slot=WifiSlot::Factory;
    result.enabled=true;
    std::strcpy(result.ssid,"factory");
    std::strcpy(result.password,"factory-pass");
    return result;
}
}

int main(){
    WiFi.reset();host::millisValue=0;
    WifiManager manager;
    manager.begin(profiles(),factoryProfile());

    manager.loop(0,false);
    assert(manager.state()==WifiManagerState::Scan);
    assert(manager.statusRemainingMs(0)==10000U);
    assert(manager.statusRemainingMs(9999)==1U);

    manager.loop(1,false);
    manager.loop(2,false);
    assert(manager.state()==WifiManagerState::Connecting);
    assert(manager.statusRemainingMs(2)==15000U);
    assert(manager.statusRemainingMs(15001)==1U);
    assert(manager.statusRemainingMs(15002)==0U);

    WiFi.statusValue=WL_CONNECTED;
    WiFi.ipAddress=INADDR_NONE;
    manager.loop(3,false);
    assert(manager.state()==WifiManagerState::Verifying);
    assert(manager.statusRemainingMs(3)==10000U);
    assert(manager.statusRemainingMs(10002)==1U);
    assert(manager.statusRemainingMs(10003)==0U);

    std::cout<<"wifi_countdown: scan/connect/verify countdown boundaries passed\n";
    return 0;
}
