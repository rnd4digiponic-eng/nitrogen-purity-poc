#pragma once
#include "protocol_types.h"

enum class OtaResultCode : uint8_t {
    Success,
    InvalidUrl,
    InsufficientMemory,
    TlsVerifyFailed,
    HttpError,
    DownloadTimeout,
    SizeMismatch,
    PartitionTooSmall,
    WriteFailed,
    HashMismatch,
    ImageInvalid,
    StatePersistFailed
};
using OtaProgressCallback=void(*)(uint32_t downloaded,uint32_t total);
using OtaVerifyPhaseCallback=bool(*)();

class OtaManager {
public:
    OtaResultCode perform(const OtaRequest& request,OtaProgressCallback progress,OtaVerifyPhaseCallback verifying);
    const char* targetPartitionLabel() const { return targetPartitionLabel_; }
private:
    char targetPartitionLabel_[17]{};
};
