#include "protocol/error_retry_policy.h"
#include <cassert>
#include <iostream>

int main(){
    assert(!controlErrorRetryable(errors::OPERATION_ID_MISMATCH));
    assert(controlErrorRetryable(errors::OPERATION_NOT_ACTIVE));
    assert(controlErrorRetryable(errors::DEVICE_BUSY));
    assert(controlErrorRetryable(errors::MEASUREMENT_CANCELLED));
    assert(controlErrorRetryable(errors::MEASUREMENT_STABILITY_TIMEOUT));
    assert(controlErrorRetryable(errors::PRESSURE_NOT_SAFE_TO_START));
    assert(controlErrorRetryable(errors::PRESSURE_NOT_SAFE_TO_RESET));
    assert(!controlErrorRetryable(errors::PRESSURE_OVER_LIMIT));
    assert(!controlErrorRetryable(errors::PRESSURE_SENSOR_INVALID_DURING_FLOW));
    assert(!controlErrorRetryable(errors::DEVICE_REBOOTED_DURING_OPERATION));
    assert(!controlErrorRetryable("INTERNAL_ERROR"));
    std::cout<<"error_retry_policy: V2.4 control mappings passed\n";
}
