#include "network/ota_manager.h"
#include "build_config.h"
#include "factory_credentials.h"
#include "app_version.h"
#include <Arduino.h>
#include <HTTPClient.h>
#include <WiFiClientSecure.h>
#include <Update.h>
#include <esp_app_format.h>
#include <esp_heap_caps.h>
#include <esp_ota_ops.h>
#include <mbedtls/sha256.h>
#include <algorithm>
#include <cstring>
#include <cstdio>

#ifndef OTA_ROOT_CA
#define OTA_ROOT_CA MQTT_ROOT_CA
#endif

namespace {
constexpr uint32_t OTA_NO_PROGRESS_TIMEOUT_MS=30000U;
constexpr uint32_t OTA_NETWORK_TIMEOUT_MS=10000U;
constexpr size_t IMAGE_SCAN_CHUNK_BYTES=256U;
// Arduino-ESP32 2.x ships a prebuilt IDF application descriptor whose
// project_name is "arduino-lib-builder" for every sketch.  It therefore
// cannot identify this product.  This marker is linked into every Nitrogen
// Purity image and is verified in the inactive partition before it may boot.
__attribute__((used)) const volatile char NITROPURITY_IMAGE_IDENTITY[]=
    "NITROPURITY_IMAGE|" FIRMWARE_PROJECT "|" FIRMWARE_VERSION;

bool targetContainsIdentity(const esp_partition_t*partition,const char*version){
    char compiledIdentity[sizeof(NITROPURITY_IMAGE_IDENTITY)]{};
    for(size_t index=0;index<sizeof(compiledIdentity);++index)
        compiledIdentity[index]=NITROPURITY_IMAGE_IDENTITY[index];
    const char*versionSeparator=std::strrchr(compiledIdentity,'|');
    if(!versionSeparator)return false;
    char expected[96]{};
    const int expectedLength=std::snprintf(expected,sizeof(expected),
        "%.*s|%s",static_cast<int>(versionSeparator-compiledIdentity),compiledIdentity,version);
    if(expectedLength<=0||static_cast<size_t>(expectedLength)>=sizeof(expected))return false;

    // Keep a small overlap so a marker split across two flash reads is found.
    constexpr size_t MAX_MARKER_BYTES=95U;
    uint8_t chunk[IMAGE_SCAN_CHUNK_BYTES+MAX_MARKER_BYTES]{};
    size_t carry=0;
    for(size_t offset=0;offset<partition->size;offset+=IMAGE_SCAN_CHUNK_BYTES){
        const size_t remaining=partition->size-offset;
        const size_t readLength=remaining<IMAGE_SCAN_CHUNK_BYTES?remaining:IMAGE_SCAN_CHUNK_BYTES;
        if(esp_partition_read(partition,offset,chunk+carry,readLength)!=ESP_OK)return false;
        const size_t available=carry+readLength;
        if(std::search(chunk,chunk+available,
                       reinterpret_cast<const uint8_t*>(expected),
                       reinterpret_cast<const uint8_t*>(expected)+expectedLength)!=chunk+available)
            return true;
        carry=available<MAX_MARKER_BYTES?available:MAX_MARKER_BYTES;
        std::memmove(chunk,chunk+available-carry,carry);
        taskYIELD();
    }
    return false;
}
}

OtaResultCode OtaManager::perform(const OtaRequest& request,OtaProgressCallback progress,
                                  OtaVerifyPhaseCallback verifying){
    targetPartitionLabel_[0]='\0';
    if(std::strncmp(request.url,"https://",8)!=0)return OtaResultCode::InvalidUrl;
    if(ESP.getFreeHeap()<buildcfg::MIN_NORMAL_FREE_HEAP||
       heap_caps_get_largest_free_block(MALLOC_CAP_8BIT)<buildcfg::MIN_OTA_LARGEST_BLOCK)
        return OtaResultCode::InsufficientMemory;

    const esp_partition_t*target=esp_ota_get_next_update_partition(nullptr);
    if(!target||request.sizeBytes==0||request.sizeBytes>buildcfg::OTA_SLOT_SIZE_BYTES||
       request.sizeBytes>target->size)return OtaResultCode::PartitionTooSmall;
    std::strncpy(targetPartitionLabel_,target->label,sizeof(targetPartitionLabel_)-1);

    WiFiClientSecure network;
    network.setCACert(OTA_ROOT_CA);
    network.setHandshakeTimeout(10);
    HTTPClient http;
    http.setConnectTimeout(OTA_NETWORK_TIMEOUT_MS);
    http.setTimeout(OTA_NETWORK_TIMEOUT_MS);
    if(!http.begin(network,request.url))return OtaResultCode::TlsVerifyFailed;
    const int status=http.GET();
    if(status<=0){http.end();return OtaResultCode::TlsVerifyFailed;}
    if(status!=HTTP_CODE_OK){http.end();return OtaResultCode::HttpError;}
    const int contentLength=http.getSize();
    if(contentLength<=0||static_cast<uint32_t>(contentLength)!=request.sizeBytes){
        http.end();return OtaResultCode::SizeMismatch;
    }
    if(!Update.begin(request.sizeBytes,U_FLASH)){
        http.end();return OtaResultCode::WriteFailed;
    }

    mbedtls_sha256_context sha;
    mbedtls_sha256_init(&sha);
    mbedtls_sha256_starts(&sha,0);
    WiFiClient*stream=http.getStreamPtr();
    uint8_t buffer[1024]{};
    uint32_t downloaded=0;
    uint32_t lastProgressBytes=0;
    uint32_t lastByteAt=millis();
    OtaResultCode transferResult=OtaResultCode::Success;
    while(downloaded<request.sizeBytes){
        const int available=stream->available();
        if(available<=0){
            if(!http.connected()){transferResult=OtaResultCode::SizeMismatch;break;}
            if(static_cast<uint32_t>(millis()-lastByteAt)>=OTA_NO_PROGRESS_TIMEOUT_MS){
                transferResult=OtaResultCode::DownloadTimeout;break;
            }
            vTaskDelay(pdMS_TO_TICKS(10));continue;
        }
        const size_t wanted=static_cast<size_t>(available)<sizeof(buffer)?
            static_cast<size_t>(available):sizeof(buffer);
        const size_t amount=stream->readBytes(buffer,wanted);
        if(amount==0)continue;
        lastByteAt=millis();
        if(downloaded+amount>request.sizeBytes||Update.write(buffer,amount)!=amount){
            transferResult=OtaResultCode::WriteFailed;break;
        }
        mbedtls_sha256_update(&sha,buffer,amount);
        downloaded+=static_cast<uint32_t>(amount);
        const uint32_t progressStep=request.sizeBytes/20U;
        if(progress&&(downloaded-lastProgressBytes>=progressStep||downloaded==request.sizeBytes)){
            lastProgressBytes=downloaded;progress(downloaded,request.sizeBytes);
        }
        taskYIELD();
    }
    http.end();
    if(transferResult!=OtaResultCode::Success||downloaded!=request.sizeBytes){
        Update.abort();mbedtls_sha256_free(&sha);
        return transferResult==OtaResultCode::Success?OtaResultCode::SizeMismatch:transferResult;
    }
    if(verifying&&!verifying()){
        Update.abort();mbedtls_sha256_free(&sha);return OtaResultCode::StatePersistFailed;
    }

    unsigned char digest[32]{};
    mbedtls_sha256_finish(&sha,digest);
    mbedtls_sha256_free(&sha);
    char digestHex[65]{};
    for(uint8_t i=0;i<32;++i)std::snprintf(digestHex+i*2,3,"%02x",digest[i]);
    if(std::strcmp(digestHex,request.sha256)!=0){Update.abort();return OtaResultCode::HashMismatch;}

    esp_app_desc_t descriptor{};
    if(esp_ota_get_partition_description(target,&descriptor)!=ESP_OK||
       std::strcmp(descriptor.project_name,"arduino-lib-builder")!=0||
       !targetContainsIdentity(target,request.version)){
        Update.abort();return OtaResultCode::ImageInvalid;
    }
    if(!Update.end(true)||!Update.isFinished())return OtaResultCode::ImageInvalid;
    if(esp_ota_get_boot_partition()!=target){
        esp_ota_set_boot_partition(esp_ota_get_running_partition());
        return OtaResultCode::ImageInvalid;
    }
    return OtaResultCode::Success;
}
