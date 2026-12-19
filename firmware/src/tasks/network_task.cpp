#include "tasks/network_task.h"
#include "app/app_context.h"
#include "task_config.h"
#include "network/wifi_manager.h"
#include "network/mqtt_transport.h"
#include "factory_credentials.h"
#include <Arduino.h>
#include <WiFi.h>
#include <cstring>

namespace {
WifiManager wifi;
MqttTransport mqtt;
TimeSync timeSync;

constexpr uint8_t NETWORK_EVENT_CAPACITY=8;
EventRequest pendingEvents[NETWORK_EVENT_CAPACITY]{};
uint8_t pendingHead=0;
uint8_t pendingCount=0;
bool bootEventRequested=false;
WifiSlot lastWifiSlot=WifiSlot::None;
char lastWifiSsid[33]{};

bool wifiUpdateActive=false;
WifiUpdateRequest wifiRequest{};
WifiConfigRecord previousWifi{};
WifiSlot previousActiveSlot=WifiSlot::None;
uint32_t wifiUpdateStarted=0;
uint32_t appliedConfigGeneration=0;

WifiProfile factoryProfile(){
    WifiProfile profile{};
    profile.slot=WifiSlot::Factory;profile.enabled=true;profile.priority=3;profile.immutable=true;
    std::strncpy(profile.ssid,FACTORY_WIFI_SSID,32);
    std::strncpy(profile.password,FACTORY_WIFI_PASSWORD,64);
    return profile;
}

bool rememberEvent(const EventRequest& request){
    if(pendingCount>=NETWORK_EVENT_CAPACITY){
        Serial.println("NETWORK_EVENT_QUEUE_FULL: noncritical connectivity event dropped");
        return false;
    }
    const uint8_t tail=static_cast<uint8_t>((pendingHead+pendingCount)%NETWORK_EVENT_CAPACITY);
    pendingEvents[tail]=request;++pendingCount;return true;
}

void flushPendingEvents(){
    while(mqtt.connected()&&pendingCount>0){
        EventRequest request=pendingEvents[pendingHead];
        if(request.connectionSequence==0)request.connectionSequence=mqtt.connectionSequence();
        if(request.type==EventRequestType::MqttDisconnected)
            request.valueA=static_cast<uint32_t>(millis()-request.occurredUptimeMs);
        if(xQueueSend(app.eventRequestQueue,&request,0)!=pdTRUE)return;
        pendingHead=static_cast<uint8_t>((pendingHead+1U)%NETWORK_EVENT_CAPACITY);--pendingCount;
    }
}

void rememberWifiConnected(uint32_t now){
    EventRequest request{};request.type=EventRequestType::WifiConnected;request.occurredUptimeMs=now;
    std::strncpy(request.slot,WifiManager::slotName(wifi.activeSlot()),sizeof(request.slot)-1);
    std::strncpy(request.ssid,wifi.activeSsid(),sizeof(request.ssid)-1);
    request.signedValue=WiFi.RSSI();
    const String ip=WiFi.localIP().toString();
    std::strncpy(request.ipAddress,ip.c_str(),sizeof(request.ipAddress)-1);
    rememberEvent(request);lastWifiSlot=wifi.activeSlot();
    std::strncpy(lastWifiSsid,wifi.activeSsid(),sizeof(lastWifiSsid)-1);
}

void rememberWifiDisconnected(uint32_t now){
    EventRequest request{};request.type=EventRequestType::WifiDisconnected;
    request.occurredUptimeMs=now;request.connectionSequence=mqtt.connectionSequence();
    std::strncpy(request.slot,WifiManager::slotName(lastWifiSlot),sizeof(request.slot)-1);
    std::strncpy(request.ssid,lastWifiSsid,sizeof(request.ssid)-1);
    std::strncpy(request.reason,"link_lost",sizeof(request.reason)-1);
    request.valueA=wifi.retryInMs(now);rememberEvent(request);
}

void rememberMqttDisconnected(uint32_t now){
    EventRequest request{};request.type=EventRequestType::MqttDisconnected;
    request.occurredUptimeMs=now;
    request.connectionSequence=mqtt.disconnectedConnectionSequence()!=0U?mqtt.disconnectedConnectionSequence():mqtt.connectionSequence();
    std::strncpy(request.reason,"tcp_connection_lost",sizeof(request.reason)-1);rememberEvent(request);
}

void rememberMqttConnected(uint32_t now){
    EventRequest connected{};connected.type=EventRequestType::MqttConnected;
    connected.occurredUptimeMs=now;connected.connectionSequence=mqtt.connectionSequence();
    std::strncpy(connected.slot,WifiManager::slotName(wifi.activeSlot()),sizeof(connected.slot)-1);
    rememberEvent(connected);
    EventRequest online{};online.type=EventRequestType::DeviceOnline;
    online.occurredUptimeMs=now;online.connectionSequence=mqtt.connectionSequence();rememberEvent(online);
}

void requestBootEventIfReady(uint32_t now){
    if(bootEventRequested||app.bootEventAcknowledged()||pendingCount!=0)return;
    RuntimeSnapshot snapshot{};
    if(!app.copySnapshot(snapshot)||snapshot.recoveryPending)return;
    EventRequest request{};request.type=EventRequestType::DeviceBooted;
    request.occurredUptimeMs=now;request.connectionSequence=mqtt.connectionSequence();
    if(xQueueSend(app.eventRequestQueue,&request,0)==pdTRUE)bootEventRequested=true;
}

void controlResultForWifi(bool success,const char*code,const char*reason){
    ControlResult result{};result.type=success?ControlResultType::Completed:ControlResultType::Failed;
    std::strncpy(result.messageId,wifiRequest.commandId,36);std::strncpy(result.name,"wifi.config.update",39);
    std::strncpy(result.slot,wifiRequest.slot,11);if(code)std::strncpy(result.code,code,39);
    if(reason)std::strncpy(result.reason,reason,119);
    result.commandHash=wifiRequest.commandHash;
    // This is a terminal lifecycle result. Losing it would leave both the
    // command and the persisted active-operation record unresolved.
    xQueueSend(app.controlResultQueue,&result,portMAX_DELAY);
}

void restorePreviousWifi(){
    app.wifiStore.rollbackStaged();WiFi.disconnect(false,false);wifi.begin(previousWifi,factoryProfile());
}

void beginWifiUpdate(const WifiUpdateRequest& request){
    wifiUpdateActive=true;wifiRequest=request;previousActiveSlot=wifi.activeSlot();
    if(!app.copyWifiConfig(previousWifi)){controlResultForWifi(false,"NVS_WRITE_FAILED","Snapshot Wi-Fi aktif tidak tersedia.");wifiUpdateActive=false;return;}wifiUpdateStarted=millis();
    if(!app.wifiStore.stage(request.candidate)){
        controlResultForWifi(false,"NVS_WRITE_FAILED","Candidate Wi-Fi gagal ditulis ke staging.");
        wifiUpdateActive=false;return;
    }
    const WifiSlot expected=std::strcmp(request.slot,"primary")==0?WifiSlot::Primary:WifiSlot::Backup;
    const WifiProfile&candidate=expected==WifiSlot::Primary?request.candidate.primary:request.candidate.backup;

    // Disabling an inactive profile does not require disrupting the healthy
    // connection. The staged record can be committed immediately.
    if(!candidate.enabled&&previousActiveSlot!=expected){
        if(app.wifiStore.commitStaged()){
            app.replaceWifiConfig(request.candidate);
            controlResultForWifi(true,nullptr,"disabled_and_committed");
        }else{
            app.wifiStore.rollbackStaged();
            controlResultForWifi(false,"NVS_WRITE_FAILED","Perubahan disable gagal di-commit; profil lama tetap aktif.");
        }
        wifiUpdateActive=false;return;
    }

    WifiConfigRecord verification=request.candidate;
    if(candidate.enabled){
        // Force the requested slot to be exercised. Without this, updating
        // backup while primary is healthy would merely reconnect to primary
        // and could never prove that the new backup credential works.
        if(expected==WifiSlot::Primary)verification.backup.enabled=false;
        else verification.primary.enabled=false;
    }
    WiFi.disconnect(false,false);wifi.begin(verification,factoryProfile());
}

void pollWifiUpdate(){
    if(!wifiUpdateActive)return;
    const WifiSlot expected=std::strcmp(wifiRequest.slot,"primary")==0?WifiSlot::Primary:WifiSlot::Backup;
    const WifiProfile&candidate=expected==WifiSlot::Primary?wifiRequest.candidate.primary:wifiRequest.candidate.backup;
    const bool intendedProfile=wifi.activeSlot()==expected&&std::strcmp(wifi.activeSsid(),candidate.ssid)==0;
    if(candidate.enabled&&wifi.connected()&&mqtt.connected()&&intendedProfile){
        if(app.wifiStore.commitStaged()){
            app.replaceWifiConfig(wifiRequest.candidate);
            // Return to the normal primary -> backup -> factory policy after
            // the forced candidate test. The terminal response is durable and
            // may be delivered after this short reconnect.
            WiFi.disconnect(false,false);wifi.begin(wifiRequest.candidate,factoryProfile());
            controlResultForWifi(true,nullptr,"verified_and_committed");
        }else{
            restorePreviousWifi();
            controlResultForWifi(false,"NVS_WRITE_FAILED","Candidate terhubung tetapi commit NVS gagal; profil lama dipulihkan.");
        }
        wifiUpdateActive=false;return;
    }
    if(!candidate.enabled){
        if(wifi.connected()&&mqtt.connected()&&wifi.activeSlot()!=expected){
            if(app.wifiStore.commitStaged()){
                app.replaceWifiConfig(wifiRequest.candidate);
                WiFi.disconnect(false,false);wifi.begin(wifiRequest.candidate,factoryProfile());
                controlResultForWifi(true,nullptr,"disabled_active_slot_and_failed_over");
            }else{
                restorePreviousWifi();
                controlResultForWifi(false,"NVS_WRITE_FAILED","Failover berhasil tetapi commit NVS gagal; profil lama dipulihkan.");
            }
            wifiUpdateActive=false;return;
        }
    }
    if(static_cast<uint32_t>(millis()-wifiUpdateStarted)>=wifiRequest.verifyTimeoutMs){
        restorePreviousWifi();
        controlResultForWifi(false,"WIFI_VERIFY_TIMEOUT","Candidate gagal join/IP/MQTT sebelum timeout dan telah di-rollback.");
        wifiUpdateActive=false;
    }
}

void updateSnapshot(){
    RuntimeSnapshot snapshot{};app.copySnapshot(snapshot);
    const uint32_t now=millis();
    snapshot.wifiConnected=wifi.connected();snapshot.mqttConnected=mqtt.connected();
    const WifiManagerState wifiState=wifi.state();
    snapshot.wifiConnecting=!snapshot.wifiConnected&&wifiState!=WifiManagerState::Backoff;
    snapshot.mqttConnecting=snapshot.wifiConnected&&!snapshot.mqttConnected&&mqtt.connecting();
    snapshot.wifiRetryMs=wifi.statusRemainingMs(now);snapshot.mqttRetryMs=mqtt.backoffIfFailureMs();
    snapshot.wifiAttempt=wifi.attempt();snapshot.mqttAttempt=mqtt.activeRetryNumber();
    snapshot.timeValid=timeSync.valid(now);snapshot.connectionSequence=mqtt.connectionSequence();
    snapshot.rssiDbm=wifi.connected()?static_cast<int8_t>(WiFi.RSSI()):0;
    std::strncpy(snapshot.activeWifiSlot,WifiManager::slotName(wifi.displaySlot()),sizeof(snapshot.activeWifiSlot)-1);
    std::strncpy(snapshot.activeWifiSsid,wifi.displaySsid(),sizeof(snapshot.activeWifiSsid)-1);
    if(snapshot.wifiConnected){const String ip=WiFi.localIP().toString();std::strncpy(snapshot.ipAddress,ip.c_str(),sizeof(snapshot.ipAddress)-1);}
    else std::strncpy(snapshot.ipAddress,"0.0.0.0",sizeof(snapshot.ipAddress)-1);
    app.updateNetworkSnapshot(snapshot);
}

void task(void*){
    WifiConfigRecord initialWifi{};AppConfig initialConfig{};
    app.copyWifiConfig(initialWifi);app.copyConfig(initialConfig);
    wifi.begin(initialWifi,factoryProfile());timeSync.configure(initialConfig.time);timeSync.begin();
    appliedConfigGeneration=app.configGeneration();
    mqtt.begin(app.hardwareId,app.bootId);
    for(;;){
        const uint32_t now=millis();RuntimeSnapshot snapshot{};app.copySnapshot(snapshot);
        const uint32_t generation=app.configGeneration();
        if(generation!=appliedConfigGeneration){AppConfig changed{};if(app.copyConfig(changed)){timeSync.configure(changed.time);mqtt.setKeepAlive(changed.mqtt_keepalive_seconds);appliedConfigGeneration=generation;}}
        wifi.loop(now,snapshot.operation.type!=OperationType::None);
        if(wifi.transitionConnected()){
            rememberWifiConnected(now);BuzzerRequest buzzer{BuzzerPattern::WifiConnected,30};xQueueSend(app.buzzerQueue,&buzzer,0);
        }
        if(wifi.transitionDisconnected()){
            rememberWifiDisconnected(now);BuzzerRequest buzzer{BuzzerPattern::WifiDisconnected,60};xQueueSend(app.buzzerQueue,&buzzer,0);
        }
        uint8_t urgent=0;const bool urgentRequested=xQueueReceive(app.ntpRequestQueue,&urgent,0)==pdTRUE;
        timeSync.loop(wifi.connected(),now,urgentRequested);mqtt.loop(wifi.connected(),now);
        if(mqtt.justDisconnected()){
            rememberMqttDisconnected(now);BuzzerRequest buzzer{BuzzerPattern::MqttDisconnected,55};xQueueSend(app.buzzerQueue,&buzzer,0);
        }
        if(mqtt.justConnected()){
            rememberMqttConnected(now);BuzzerRequest buzzer{BuzzerPattern::MqttConnected,35};xQueueSend(app.buzzerQueue,&buzzer,0);
        }
        if(mqtt.connected()){flushPendingEvents();requestBootEventIfReady(now);}
        WifiUpdateRequest request{};
        if(!wifiUpdateActive&&xQueueReceive(app.wifiUpdateQueue,&request,0)==pdTRUE)beginWifiUpdate(request);
        pollWifiUpdate();updateSnapshot();vTaskDelay(pdMS_TO_TICKS(10));
    }
}
}

TimeSync& networkTimeSync(){return timeSync;}
bool startNetworkTask(){TaskHandle_t handle=nullptr;return xTaskCreatePinnedToCore(task,"NetworkTask",taskcfg::NETWORK_STACK,nullptr,taskcfg::NETWORK_PRIORITY,&handle,taskcfg::NETWORK_CORE)==pdPASS;}
