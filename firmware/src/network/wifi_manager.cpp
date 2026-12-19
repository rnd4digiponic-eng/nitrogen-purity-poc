#include "network/wifi_manager.h"
#include <WiFi.h>
#include <esp_system.h>

namespace {
constexpr uint32_t WIFI_SCAN_TIMEOUT_MS=10000U;
constexpr uint32_t WIFI_CONNECT_TIMEOUT_MS=15000U;
constexpr uint32_t WIFI_VERIFY_TIMEOUT_MS=10000U;
constexpr uint32_t BACKOFFS[]={1000,2000,5000,10000,30000,60000};

uint32_t phaseRemainingMs(uint32_t now,uint32_t started,uint32_t timeout){
    const uint32_t elapsed=static_cast<uint32_t>(now-started);
    return elapsed>=timeout?0U:timeout-elapsed;
}
}

void WifiManager::begin(const WifiConfigRecord& c,const WifiProfile& factory){config_=c;factory_=factory;WiFi.mode(WIFI_STA);WiFi.setSleep(false);WiFi.setAutoReconnect(false);WiFi.persistent(false);state_=WifiManagerState::Init;stateStartedMs_=millis();}
const WifiProfile* WifiManager::profile(WifiSlot slot)const{if(slot==WifiSlot::Primary)return &config_.primary;if(slot==WifiSlot::Backup)return &config_.backup;if(slot==WifiSlot::Factory)return &factory_;return nullptr;}
const char* WifiManager::slotName(WifiSlot slot){switch(slot){case WifiSlot::Primary:return "primary";case WifiSlot::Backup:return "backup";case WifiSlot::Factory:return "factory";default:return "none";}}
const char* WifiManager::activeSsid()const{const auto*p=profile(activeSlot_);return p?p->ssid:"";}
const char* WifiManager::displaySsid()const{const auto*p=profile(displaySlot());return p?p->ssid:"";}
bool WifiManager::connected()const{return state_==WifiManagerState::Online&&WiFi.status()==WL_CONNECTED;}
bool WifiManager::transitionConnected(){const bool value=connectedEdge_;connectedEdge_=false;return value;}
bool WifiManager::transitionDisconnected(){const bool value=disconnectedEdge_;disconnectedEdge_=false;return value;}
uint32_t WifiManager::retryInMs(uint32_t now)const{return state_==WifiManagerState::Backoff&&static_cast<int32_t>(backoffUntilMs_-now)>0?backoffUntilMs_-now:0;}
uint32_t WifiManager::statusRemainingMs(uint32_t now)const{
    switch(state_){
        case WifiManagerState::Scan:return phaseRemainingMs(now,stateStartedMs_,WIFI_SCAN_TIMEOUT_MS);
        case WifiManagerState::Connecting:return phaseRemainingMs(now,stateStartedMs_,WIFI_CONNECT_TIMEOUT_MS);
        case WifiManagerState::Verifying:return phaseRemainingMs(now,stateStartedMs_,WIFI_VERIFY_TIMEOUT_MS);
        case WifiManagerState::Backoff:return retryInMs(now);
        default:return 0U;
    }
}

void WifiManager::selectNext(uint32_t now){
    static constexpr WifiSlot order[]={WifiSlot::Primary,WifiSlot::Backup,WifiSlot::Factory};
    while(selectedIndex_<3){selectedSlot_=order[selectedIndex_++];const auto*p=profile(selectedSlot_);if(p&&p->enabled&&p->ssid[0]){WiFi.begin(p->ssid,p->password);state_=WifiManagerState::Connecting;stateStartedMs_=now;return;}}
    const uint8_t b=cycle_<6?cycle_:5;const uint32_t jitter=esp_random()%501U;backoffUntilMs_=now+BACKOFFS[b]+jitter;if(cycle_<255)++cycle_;selectedIndex_=0;selectedSlot_=WifiSlot::None;state_=WifiManagerState::Backoff;stateStartedMs_=now;
}

void WifiManager::loop(uint32_t now,bool operationBusy){
    const bool physical=WiFi.status()==WL_CONNECTED;if(lastConnected_&&!physical){disconnectedEdge_=true;activeSlot_=WifiSlot::None;state_=WifiManagerState::Backoff;backoffUntilMs_=now+1000;stateStartedMs_=now;}lastConnected_=physical;
    switch(state_){
        case WifiManagerState::Init:selectedIndex_=0;state_=WifiManagerState::Scan;stateStartedMs_=now;WiFi.scanNetworks(true);break;
        case WifiManagerState::Scan:{const int result=WiFi.scanComplete();if(result>=0||result==WIFI_SCAN_FAILED||static_cast<uint32_t>(now-stateStartedMs_)>=WIFI_SCAN_TIMEOUT_MS){if(result>=0)WiFi.scanDelete();state_=WifiManagerState::Select;}}break;
        case WifiManagerState::Select:selectNext(now);break;
        case WifiManagerState::Connecting:if(physical){state_=WifiManagerState::Verifying;stateStartedMs_=now;}else if(static_cast<uint32_t>(now-stateStartedMs_)>=WIFI_CONNECT_TIMEOUT_MS){WiFi.disconnect(false,false);state_=WifiManagerState::Select;}break;
        case WifiManagerState::Verifying:if(!physical){state_=WifiManagerState::Select;}else if(WiFi.localIP()!=INADDR_NONE){state_=WifiManagerState::Online;activeSlot_=selectedSlot_;cycle_=0;lastConnected_=true;connectedEdge_=true;}else if(static_cast<uint32_t>(now-stateStartedMs_)>=WIFI_VERIFY_TIMEOUT_MS){WiFi.disconnect(false,false);state_=WifiManagerState::Select;}break;
        case WifiManagerState::Online:if(!operationBusy&&activeSlot_!=WifiSlot::Primary&&static_cast<uint32_t>(now-stateStartedMs_)>=300000){stateStartedMs_=now;/* Re-evaluation is deferred; do not disrupt a usable link automatically. */}break;
        case WifiManagerState::Backoff:if(static_cast<int32_t>(now-backoffUntilMs_)>=0){state_=WifiManagerState::Scan;stateStartedMs_=now;WiFi.scanNetworks(true);}break;
    }
}
