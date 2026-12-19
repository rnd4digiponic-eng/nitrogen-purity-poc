#pragma once

#include <cstdint>
#include <cstring>

constexpr int WIFI_STA = 1;
constexpr int WIFI_SCAN_FAILED = -2;
constexpr int WL_DISCONNECTED = 6;
constexpr int WL_CONNECTED = 3;
constexpr uint32_t INADDR_NONE = 0U;

namespace host {
inline uint32_t millisValue = 0;
}

inline uint32_t millis(){return host::millisValue;}

class HostWiFi {
public:
    void reset(){
        statusValue=WL_DISCONNECTED;
        scanResult=0;
        ipAddress=INADDR_NONE;
        beginCount=0;
        disconnectCount=0;
        scanCount=0;
        sleepEnabled=true;
        lastSsid[0]='\0';
        lastPassword[0]='\0';
    }
    void mode(int){}
    bool setSleep(bool enabled){sleepEnabled=enabled;return true;}
    void setAutoReconnect(bool){}
    void persistent(bool){}
    void begin(const char*ssid,const char*password){
        ++beginCount;
        std::strncpy(lastSsid,ssid?ssid:"",sizeof(lastSsid)-1);
        std::strncpy(lastPassword,password?password:"",sizeof(lastPassword)-1);
        statusValue=WL_DISCONNECTED;
        ipAddress=INADDR_NONE;
    }
    void disconnect(bool,bool){++disconnectCount;statusValue=WL_DISCONNECTED;ipAddress=INADDR_NONE;}
    int status()const{return statusValue;}
    uint32_t localIP()const{return ipAddress;}
    int scanNetworks(bool){++scanCount;return -1;}
    int scanComplete()const{return scanResult;}
    void scanDelete(){}

    int statusValue=WL_DISCONNECTED;
    int scanResult=0;
    uint32_t ipAddress=INADDR_NONE;
    unsigned beginCount=0;
    unsigned disconnectCount=0;
    unsigned scanCount=0;
    bool sleepEnabled=true;
    char lastSsid[33]{};
    char lastPassword[65]{};
};

inline HostWiFi WiFi;
