#include "storage/calibration_store.h"
#include "storage/crc32.h"
#include "config_types.h"
#include <Preferences.h>
namespace { Preferences prefs; constexpr uint32_t MAGIC=0x4E504341U; struct Stored{uint32_t magic;CalibrationRecord value;uint32_t crc;}; }
bool CalibrationStore::begin(){return prefs.begin("calibration",false);}
bool CalibrationStore::load(CalibrationRecord& out){Stored s{};if(!prefs.isKey("record")||prefs.getBytesLength("record")!=sizeof(s)||prefs.getBytes("record",&s,sizeof(s))!=sizeof(s)){out={};return false;}auto expected=s.crc;s.crc=0;if(s.magic!=MAGIC||expected!=crc32(&s,sizeof(s))||!validCalibrationFactor(s.value.factor)){out={};return false;}s.crc=expected;out=s.value;return true;}
bool CalibrationStore::save(const CalibrationRecord& value){if(!validCalibrationFactor(value.factor))return false;Stored s{MAGIC,value,0};s.crc=crc32(&s,sizeof(s));if(prefs.putBytes("record",&s,sizeof(s))!=sizeof(s))return false;CalibrationRecord verify{};return load(verify)&&verify.revision==value.revision&&verify.factor==value.factor;}
