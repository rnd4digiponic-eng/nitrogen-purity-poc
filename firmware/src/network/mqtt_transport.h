#pragma once
#include <MQTT.h>
#include <WiFiClient.h>
#include <WiFiClientSecure.h>
#include "build_config.h"
#include "network/mqtt_reconnect_policy.h"
#include "protocol_types.h"

class MqttTransport {
public:
    static constexpr int MQTT_PACKET_BUFFER_BYTES = buildcfg::MQTT_MAX_PAYLOAD + 128; // 4224 B: 4096 payload + header/topic/packetId
    static constexpr int MQTT_IO_TIMEOUT_MS = 5000;
    static constexpr uint32_t SOCKET_TIMEOUT_SECONDS = 5U;
    static constexpr unsigned long TLS_HANDSHAKE_TIMEOUT_SECONDS = 10UL;

    void begin(const char* hardwareId,const char* bootId);
    void loop(bool networkAvailable,uint32_t nowMs);
    bool connected() { return client_.connected()&&subscribed_; }
    uint32_t connectionSequence() const { return connectionSequence_; }
    uint32_t disconnectedConnectionSequence() const { return disconnectedConnectionSequence_; }
    bool justConnected();
    bool justDisconnected();
    uint32_t retryInMs(uint32_t nowMs) const;
    uint8_t activeRetryNumber() const { return mqtt_reconnect::activeRetryNumber(reconnectFailureCount_); }
    uint32_t backoffIfFailureMs() const { return reconnectDelayMs_; }
    bool connecting() const { return waitingForLwt_; }
    bool publishDirect(TopicKind kind,const char*payload,size_t length,uint8_t qos,bool retained);
    void setKeepAlive(uint16_t seconds) { client_.setKeepAlive(seconds); }
private:
    static void onMessage(MQTTClient* client,char topic[],char payload[],int length);
    void requestConnect(uint32_t nowMs);
    void connect(uint32_t nowMs,const LwtPayload& will);
    void handleUnexpectedDisconnect(uint32_t nowMs);
    void drainOutbound();
    const char* topic(TopicKind kind) const;
    MQTTClient client_{MQTT_PACKET_BUFFER_BYTES};
    WiFiClient plain_{};
    WiFiClientSecure secure_{};
    char hardwareId_[13]{};
    char bootId_[37]{};
    char commandTopic_[64]{};
    char responseTopic_[64]{};
    char eventTopic_[64]{};
    uint32_t connectionSequence_=0;
    uint32_t disconnectedConnectionSequence_=0;
    uint32_t nextConnectMs_=0;
    uint32_t reconnectDelayMs_=mqtt_reconnect::INITIAL_BACKOFF_MS;
    uint8_t reconnectFailureCount_=0;
    bool subscribed_=false;
    bool connectedEdge_=false;
    bool disconnectedEdge_=false;
    bool wasConnected_=false;
    bool waitingForLwt_=false;
    bool hasRamRetry_=false;
    OutboundMqttMessage ramRetry_{};
    static MqttTransport* instance_;
};
