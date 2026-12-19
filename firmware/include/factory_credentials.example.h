#pragma once

#define FACTORY_WIFI_SSID "replace-me"
#define FACTORY_WIFI_PASSWORD "replace-with-8-or-more-characters"
#define MQTT_BROKER_HOST "broker.example.com"
#define MQTT_BROKER_PORT 8883
#define MQTT_USERNAME "provision-per-device"
#define MQTT_PASSWORD "replace-me"
#define MQTT_USE_TLS 1
#define MQTT_ROOT_CA R"PEM(-----BEGIN CERTIFICATE-----
REPLACE_WITH_BROKER_ROOT_CA
-----END CERTIFICATE-----)PEM"

// May differ from MQTT_ROOT_CA when firmware downloads use another CA.
#define OTA_ROOT_CA MQTT_ROOT_CA
