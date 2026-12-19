#include <unity.h>
#include <WiFi.h>
#include "network/wifi_manager.h"

void setUp(){WiFi.reset();host::millisValue=0;}
void tearDown(){}

namespace {
WifiConfigRecord profiles(){
    WifiConfigRecord result{};
    result.primary.slot=WifiSlot::Primary;
    result.primary.enabled=true;
    result.primary.priority=1;
    std::strncpy(result.primary.ssid,"primary",sizeof(result.primary.ssid)-1);
    std::strncpy(result.primary.password,"primary-pass",sizeof(result.primary.password)-1);
    result.backup.slot=WifiSlot::Backup;
    result.backup.enabled=true;
    result.backup.priority=2;
    std::strncpy(result.backup.ssid,"backup",sizeof(result.backup.ssid)-1);
    std::strncpy(result.backup.password,"backup-pass",sizeof(result.backup.password)-1);
    return result;
}

WifiProfile factoryProfile(){
    WifiProfile result{};
    result.slot=WifiSlot::Factory;
    result.enabled=true;
    result.priority=3;
    result.immutable=true;
    std::strncpy(result.ssid,"factory",sizeof(result.ssid)-1);
    std::strncpy(result.password,"factory-pass",sizeof(result.password)-1);
    return result;
}

void advanceToFirstConnection(WifiManager&manager){
    manager.loop(0,false); // Init -> Scan
    manager.loop(1,false); // Scan -> Select
    manager.loop(2,false); // Select -> primary Connecting
}

void test_primary_is_selected_first_and_connected_edge_is_one_shot(){
    WifiManager manager;
    manager.begin(profiles(),factoryProfile());
    TEST_ASSERT_FALSE(WiFi.sleepEnabled);
    advanceToFirstConnection(manager);
    TEST_ASSERT_EQUAL_STRING("primary",WiFi.lastSsid);
    TEST_ASSERT_EQUAL_INT(static_cast<int>(WifiManagerState::Connecting),static_cast<int>(manager.state()));
    WiFi.statusValue=WL_CONNECTED;
    WiFi.ipAddress=0x01020304U;
    manager.loop(3,false);
    manager.loop(4,false);
    TEST_ASSERT_TRUE(manager.connected());
    TEST_ASSERT_EQUAL_INT(static_cast<int>(WifiSlot::Primary),static_cast<int>(manager.activeSlot()));
    TEST_ASSERT_TRUE(manager.transitionConnected());
    TEST_ASSERT_FALSE(manager.transitionConnected());
}

void test_timeout_fails_over_primary_backup_then_factory(){
    WifiManager manager;
    manager.begin(profiles(),factoryProfile());
    advanceToFirstConnection(manager);
    manager.loop(15003,false); // primary timeout -> Select
    manager.loop(15004,false); // backup connect
    TEST_ASSERT_EQUAL_STRING("backup",WiFi.lastSsid);
    manager.loop(30005,false); // backup timeout -> Select
    manager.loop(30006,false); // factory connect
    TEST_ASSERT_EQUAL_STRING("factory",WiFi.lastSsid);
    TEST_ASSERT_EQUAL_UINT32(3,WiFi.beginCount);
}

void test_all_profiles_failed_enters_bounded_backoff(){
    WifiManager manager;
    manager.begin(profiles(),factoryProfile());
    advanceToFirstConnection(manager);
    manager.loop(15003,false);manager.loop(15004,false);
    manager.loop(30005,false);manager.loop(30006,false);
    manager.loop(45007,false); // factory timeout -> Select
    manager.loop(45008,false); // no profile left -> Backoff
    TEST_ASSERT_EQUAL_INT(static_cast<int>(WifiManagerState::Backoff),static_cast<int>(manager.state()));
    TEST_ASSERT_EQUAL_UINT32(1000,manager.retryInMs(45008));
    TEST_ASSERT_EQUAL_UINT32(1000,manager.statusRemainingMs(45008));
}

void test_status_countdown_tracks_scan_connect_and_verify_phases(){
    WifiManager manager;
    manager.begin(profiles(),factoryProfile());
    manager.loop(0,false); // Init -> Scan
    TEST_ASSERT_EQUAL_UINT32(10000,manager.statusRemainingMs(0));
    TEST_ASSERT_EQUAL_UINT32(1,manager.statusRemainingMs(9999));
    TEST_ASSERT_EQUAL_UINT32(0,manager.statusRemainingMs(10000));
    manager.loop(1,false); // Scan -> Select
    manager.loop(2,false); // Select -> Connecting
    TEST_ASSERT_EQUAL_UINT32(15000,manager.statusRemainingMs(2));
    TEST_ASSERT_EQUAL_UINT32(1,manager.statusRemainingMs(15001));
    TEST_ASSERT_EQUAL_UINT32(0,manager.statusRemainingMs(15002));
    WiFi.statusValue=WL_CONNECTED;
    WiFi.ipAddress=INADDR_NONE;
    manager.loop(3,false); // Connecting -> Verifying
    TEST_ASSERT_EQUAL_UINT32(10000,manager.statusRemainingMs(3));
    TEST_ASSERT_EQUAL_UINT32(1,manager.statusRemainingMs(10002));
    TEST_ASSERT_EQUAL_UINT32(0,manager.statusRemainingMs(10003));
}
}

int main(int,char**){
    UNITY_BEGIN();
    RUN_TEST(test_primary_is_selected_first_and_connected_edge_is_one_shot);
    RUN_TEST(test_timeout_fails_over_primary_backup_then_factory);
    RUN_TEST(test_all_profiles_failed_enters_bounded_backoff);
    RUN_TEST(test_status_countdown_tracks_scan_connect_and_verify_phases);
    return UNITY_END();
}
