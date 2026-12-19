#include "storage/runtime_store.h"
#include <Preferences.h>

#include <cassert>
#include <iostream>

int main(){
    host::nvs.clear();host::failNvsWrite=false;
    RuntimeStore store;assert(store.begin());
    uint32_t count=99;assert(store.measurementCount(count)&&count==0);
    assert(store.recordMeasurement("11111111-1111-4111-8111-111111111111","boot",1000,nullptr,false,99.7F,"stable"));
    assert(store.measurementCount(count)&&count==1);
    assert(store.recordMeasurement("11111111-1111-4111-8111-111111111111","boot",1000,nullptr,false,99.7F,"stable"));
    assert(store.measurementCount(count)&&count==1);
    const auto counterBeforeSecond=host::nvs["runtime/meas_count"];
    assert(store.recordMeasurement("22222222-2222-4222-8222-222222222222","boot",2000,nullptr,false,99.8F,"stable"));
    assert(store.measurementCount(count)&&count==2);
    // Model power loss after the measurement record was committed but before
    // its counter update. begin() must reconcile the last measurement ID.
    host::nvs["runtime/meas_count"]=counterBeforeSecond;
    RuntimeStore afterRestart;assert(afterRestart.begin());
    assert(afterRestart.measurementCount(count)&&count==2);
    std::cout<<"runtime_counter: persistent and idempotent scenarios passed\n";
    return 0;
}
