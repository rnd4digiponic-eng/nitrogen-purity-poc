#include "network/mqtt_transport.h"
#include "app/app_context.h"
#include "factory_credentials.h"
#include <Arduino.h>
#include <esp_system.h>
#include <cstring>
#include <cstdio>

MqttTransport* MqttTransport::instance_=nullptr;

void MqttTransport::begin(const char* hardwareId,const char* bootId){instance_=this;std::strncpy(hardwareId_,hardwareId,sizeof(hardwareId_)-1);std::strncpy(bootId_,bootId,sizeof(bootId_)-1);std::snprintf(commandTopic_,sizeof(commandTopic_),"nitropurity/%s/command",hardwareId_);std::snprintf(responseTopic_,sizeof(responseTopic_),"nitropurity/%s/response",hardwareId_);std::snprintf(eventTopic_,sizeof(eventTopic_),"nitropurity/%s/event",hardwareId_);
#if MQTT_USE_TLS
    secure_.setCACert(MQTT_ROOT_CA);
    secure_.setTimeout(SOCKET_TIMEOUT_SECONDS);
    secure_.setHandshakeTimeout(TLS_HANDSHAKE_TIMEOUT_SECONDS);
    client_.begin(MQTT_BROKER_HOST,MQTT_BROKER_PORT,secure_);
#else
    plain_.setTimeout(SOCKET_TIMEOUT_SECONDS);
    client_.begin(MQTT_BROKER_HOST,MQTT_BROKER_PORT,plain_);
#endif
    AppConfig config{};app.copyConfig(config);
    client_.setKeepAlive(config.mqtt_keepalive_seconds);
    client_.setCleanSession(true);
    client_.setTimeout(MQTT_IO_TIMEOUT_MS);
    client_.dropOverflow(true);
    client_.onMessageAdvanced(onMessage);
}

const char* MqttTransport::topic(TopicKind kind)const{return kind==TopicKind::Command?commandTopic_:(kind==TopicKind::Response?responseTopic_:eventTopic_);}
bool MqttTransport::justConnected(){bool v=connectedEdge_;connectedEdge_=false;return v;}bool MqttTransport::justDisconnected(){bool v=disconnectedEdge_;disconnectedEdge_=false;return v;}
uint32_t MqttTransport::retryInMs(uint32_t now)const{return static_cast<int32_t>(nextConnectMs_-now)>0?nextConnectMs_-now:0;}

void MqttTransport::handleUnexpectedDisconnect(uint32_t now){
    if(wasConnected_){
        // Bekukan connection_seq koneksi yang baru putus sebelum attempt berikutnya menaikkannya,
        // dan beri jeda backoff awal + jitter agar drop mendadak tidak memicu reconnect storm 0 ms.
        disconnectedConnectionSequence_=connectionSequence_;
        disconnectedEdge_=true;
        nextConnectMs_=now+mqtt_reconnect::applyJitterMs(mqtt_reconnect::INITIAL_BACKOFF_MS,esp_random());
        reconnectDelayMs_=mqtt_reconnect::nextBackoffMs(mqtt_reconnect::INITIAL_BACKOFF_MS);
    }
    wasConnected_=false;
    subscribed_=false;
}

void MqttTransport::requestConnect(uint32_t now){
    LwtBuildRequest request{};
    request.registeredUptimeMs=now;
    request.connectionSequence=connectionSequence_+1U;
    if(xQueueSend(app.lwtBuildRequestQueue,&request,0)!=pdTRUE)return;
    connectionSequence_=request.connectionSequence;
    waitingForLwt_=true;
}

void MqttTransport::connect(uint32_t now,const LwtPayload& will){
    client_.setWill(eventTopic_,will.json,true,1);
    char clientId[40];
    std::snprintf(clientId,sizeof(clientId),"nitropurity-%s",hardwareId_);
    const bool ok=client_.connect(clientId,MQTT_USERNAME,MQTT_PASSWORD);
    if(ok){
        subscribed_=client_.subscribe(commandTopic_,1);
        if(subscribed_){
            wasConnected_=true;
            connectedEdge_=true;
            reconnectDelayMs_=mqtt_reconnect::INITIAL_BACKOFF_MS;
            reconnectFailureCount_=0;
        }else{
            client_.disconnect();
        }
    }
    if(!ok||!subscribed_){
        if(reconnectFailureCount_<255)++reconnectFailureCount_;
        nextConnectMs_=now+mqtt_reconnect::applyJitterMs(reconnectDelayMs_,esp_random());
        reconnectDelayMs_=mqtt_reconnect::nextBackoffMs(reconnectDelayMs_);
    }
}

void MqttTransport::loop(bool network,uint32_t now){
    if(!network){
        // Tutup socket TCP lama secara eksplisit agar tidak menyisakan "socket hantu" saat Wi-Fi pulih.
        if(client_.connected()){
            client_.disconnect();
        }else{
#if MQTT_USE_TLS
            secure_.stop();
#else
            plain_.stop();
#endif
        }
        waitingForLwt_=false;
        handleUnexpectedDisconnect(now);
        return;
    }
    if(!client_.connected()){
        handleUnexpectedDisconnect(now);
        if(waitingForLwt_){
            LwtPayload will{};
            if(xQueueReceive(app.lwtPayloadQueue,&will,0)==pdTRUE){
                waitingForLwt_=false;
                if(will.connectionSequence==connectionSequence_&&will.length>0&&will.length<sizeof(will.json))connect(now,will);
                else nextConnectMs_=now+mqtt_reconnect::applyJitterMs(mqtt_reconnect::INITIAL_BACKOFF_MS,esp_random());
            }
        }else if(static_cast<int32_t>(now-nextConnectMs_)>=0)requestConnect(now);
        return;
    }
    client_.loop();
    const bool online=connected();
    if(!online){
        handleUnexpectedDisconnect(now);
        return;
    }
    wasConnected_=true;
    drainOutbound();
    // Deteksi langsung apabila publishDirect() di dalam drainOutbound() memutus koneksi (client_.close()).
    if(!connected()){
        handleUnexpectedDisconnect(now);
    }
}

void MqttTransport::onMessage(MQTTClient*,char topicValue[],char payload[],int length){
    if(!instance_||length<=0||length>buildcfg::MQTT_MAX_PAYLOAD||
       std::strcmp(topicValue,instance_->commandTopic_)!=0){
        return;
    }
    const int index=app.acquireInbound();
    if(index<0)return;
    char*target=app.inboundBuffer(index);
    std::memcpy(target,payload,length);
    target[length]='\0';
    InboundMqttMessage msg{static_cast<uint8_t>(index),static_cast<uint16_t>(length),TopicKind::Command};
    if(xQueueSend(app.inboundQueue,&msg,0)!=pdTRUE)app.releaseInbound(index);
}

bool MqttTransport::publishDirect(TopicKind kind,const char*payload,size_t length,uint8_t qos,bool retained){return connected()&&client_.publish(topic(kind),payload,static_cast<int>(length),retained,qos);}

void MqttTransport::drainOutbound(){
    // Persisted safety/terminal records always precede best-effort telemetry.
    char replay[buildcfg::MQTT_MAX_PAYLOAD+1];size_t len=0;uint8_t slot=0;OutboundMqttMessage stored{};
    if(app.outboxStore.peek(stored,replay,sizeof(replay),len,slot)){
        if(publishDirect(stored.kind,replay,len,stored.qos,stored.retained)&&app.outboxStore.acknowledge(slot))app.acknowledgeRecovery(stored.messageId);
        return;
    }
    if(hasRamRetry_){
        char*payload=app.outboundBuffer(ramRetry_.poolIndex);
        if(!publishDirect(ramRetry_.kind,payload,ramRetry_.length,ramRetry_.qos,ramRetry_.retained))return;
        if(ramRetry_.bootEvent)app.markBootEventAcknowledged();
        app.releaseOutbound(ramRetry_.poolIndex);
        ramRetry_={};hasRamRetry_=false;
        return;
    }
    OutboundMqttMessage msg{};
    if(xQueueReceive(app.outboundQueue,&msg,0)!=pdTRUE)return;
    char*payload=app.outboundBuffer(msg.poolIndex);
    const bool sent=publishDirect(msg.kind,payload,msg.length,msg.qos,msg.retained);
    if(!sent&&msg.retryInRam){ramRetry_=msg;hasRamRetry_=true;return;}
    if(!sent&&msg.mandatory)app.outboxStore.enqueue(msg.kind==TopicKind::Event?OutboxPriority::P0Safety:OutboxPriority::P1Terminal,msg,payload);
    if(sent&&msg.bootEvent)app.markBootEventAcknowledged();
    app.releaseOutbound(msg.poolIndex);
}
