#include "network/time_sync.h"
#include "protocol/schema_validator.h"
#include <Arduino.h>
#include <esp_sntp.h>
#include <sys/time.h>
#include <cstdio>
#include <atomic>

namespace {
std::atomic<bool> syncNotification{false};
void onTimeSynchronized(struct timeval*){syncNotification=true;}
int64_t utcNowMs(){struct timeval current{};gettimeofday(&current,nullptr);return static_cast<int64_t>(current.tv_sec)*1000+current.tv_usec/1000;}
bool formatUtcMs(int64_t value,char output[30]){
    if(value<0)return false;
    const time_t seconds=static_cast<time_t>(value/1000);
    struct tm broken{};
    if(!gmtime_r(&seconds,&broken))return false;
    char prefix[24]{};
    if(!::strftime(prefix,sizeof(prefix),"%Y-%m-%dT%H:%M:%S",&broken))return false;
    return std::snprintf(output,30,"%s.%03uZ",prefix,static_cast<unsigned>(value%1000))==24;
}
}
void TimeSync::begin(){sntp_set_time_sync_notification_cb(onTimeSynchronized);}
bool TimeSync::performSync(uint32_t nowMs){
    if(inFlight_)return false;
    syncNotification=false;lastAttemptUptimeMs_=nowMs;attempted_=true;inFlight_=true;
    // Non-blocking SNTP request. ControlTask deadlines remain monotonic.
    configTime(0,0,"pool.ntp.org","time.cloudflare.com","time.google.com");
    return true;
}
void TimeSync::loop(bool network,uint32_t nowMs,bool urgent){
    // Automatic SNTP callbacks also refresh validity, not only urgent requests.
    if(syncNotification.exchange(false)){
        lastSyncUptimeMs_=nowMs;everSynced_=true;inFlight_=false;
    }else if(inFlight_&&static_cast<uint32_t>(nowMs-lastAttemptUptimeMs_)>=config_.ntp_sync_timeout_ms){
        inFlight_=false;
    }
    if(!network||inFlight_)return;
    const uint32_t periodicMs=static_cast<uint32_t>(config_.ntp_resync_hours)*3600000UL;
    const bool periodic=!everSynced_||static_cast<uint32_t>(nowMs-lastSyncUptimeMs_.load())>=periodicMs;
    const bool cooldown=!attempted_||static_cast<uint32_t>(nowMs-lastAttemptUptimeMs_)>=config_.ntp_urgent_cooldown_ms;
    const bool recent=everSynced_&&static_cast<uint32_t>(nowMs-lastSyncUptimeMs_.load())<config_.ntp_recent_sync_guard_ms;
    if(cooldown&&(periodic||(urgent&&(!recent||!valid(nowMs)))))performSync(nowMs);
}
bool TimeSync::valid(uint32_t nowMs)const{
    return everSynced_&&static_cast<uint32_t>(nowMs-lastSyncUptimeMs_.load())<=
        static_cast<uint32_t>(config_.ntp_max_valid_age_hours)*3600000UL;
}
bool TimeSync::formatNow(char output[30],uint32_t nowMs)const{
    output[0]='\0';return valid(nowMs)&&formatUtcMs(utcNowMs(),output);
}
bool TimeSync::formatAtUptime(char output[30],uint32_t nowMs,uint32_t target)const{
    output[0]='\0';
    return valid(nowMs)&&formatUtcMs(utcNowMs()-static_cast<uint32_t>(nowMs-target),output);
}
bool TimeSync::parseUtc(const char* value,time_t& output){
    int64_t millis=0;if(!CommandTime::parseUtcMs(value,millis))return false;
    output=static_cast<time_t>(millis/1000);return static_cast<int64_t>(output)==millis/1000;
}
CommandTimeResult TimeSync::validateCommand(const ParsedCommand& command,uint32_t nowMs)const{
    const bool limited=SchemaValidator::isReadOnly(command.type)||SchemaValidator::isSafeStop(command.type);
    return CommandTime::validate(command.issuedAt,command.expiresAt,limited,valid(nowMs),
                                 utcNowMs(),config_.command_clock_skew_tolerance_ms);
}
bool TimeSync::requestAllowed(uint32_t nowMs)const{
    return !inFlight_&&(!attempted_||static_cast<uint32_t>(nowMs-lastAttemptUptimeMs_)>=config_.ntp_urgent_cooldown_ms);
}
