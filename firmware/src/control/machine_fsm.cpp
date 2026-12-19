#include "control/machine_fsm.h"

bool MachineFsm::allowed(MachineState from, MachineState to) const {
    if (to == MachineState::Error) return true;
    switch (from) {
        case MachineState::Booting: return to == MachineState::Idle;
        case MachineState::Idle: return to==MachineState::MeasurementPrecheck || to==MachineState::CalibrationPrecheck || to==MachineState::OtaPrecheck || to==MachineState::Restarting;
        case MachineState::MeasurementPrecheck: return to==MachineState::MeasurementSampling || to==MachineState::MeasurementFinalizing;
        case MachineState::MeasurementSampling: return to==MachineState::MeasurementFinalizing;
        case MachineState::MeasurementFinalizing: return to==MachineState::Idle;
        case MachineState::CalibrationPrecheck: return to==MachineState::CalibrationSampling || to==MachineState::Idle;
        case MachineState::CalibrationSampling: return to==MachineState::Idle;
        case MachineState::OtaPrecheck: return to==MachineState::OtaDownloading || to==MachineState::Idle;
        case MachineState::OtaDownloading: return to==MachineState::OtaVerifying || to==MachineState::Idle;
        case MachineState::OtaVerifying: return to==MachineState::Restarting || to==MachineState::Idle;
        case MachineState::Restarting: return false;
        case MachineState::Error: return to==MachineState::Idle;
    }
    return false;
}

bool MachineFsm::transition(MachineState next) {
    if (next==state_) return true;
    if (!allowed(state_,next)) return false;
    state_=next; return true;
}

const char* MachineFsm::name(MachineState state) {
    switch(state) {
        case MachineState::Booting:return "booting";
        case MachineState::Idle:return "idle";
        case MachineState::MeasurementPrecheck:return "measurement_precheck";
        case MachineState::MeasurementSampling:return "measurement_sampling";
        case MachineState::MeasurementFinalizing:return "measurement_finalizing";
        case MachineState::CalibrationPrecheck:return "calibration_precheck";
        case MachineState::CalibrationSampling:return "calibration_sampling";
        case MachineState::OtaPrecheck:return "ota_precheck";
        case MachineState::OtaDownloading:return "ota_downloading";
        case MachineState::OtaVerifying:return "ota_verifying";
        case MachineState::Restarting:return "restarting";
        case MachineState::Error:return "error";
    }
    return "error";
}
