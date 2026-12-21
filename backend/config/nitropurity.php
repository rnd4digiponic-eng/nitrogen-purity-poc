<?php
return [
 'pos_measurement_freshness_seconds'=>(int)env('POS_MEASUREMENT_FRESHNESS_SECONDS',86400),
 'command_default_ttl_seconds'=>60,
 'command_terminal_timeout_seconds'=>900,
 'command_terminal_grace_seconds'=>(int)env('COMMAND_TERMINAL_GRACE_SECONDS',120),
 'ota_terminal_timeout_seconds'=>(int)env('OTA_TERMINAL_TIMEOUT_SECONDS',1800),
 'issued_at_future_tolerance_seconds'=>5,
 'hardware_id_pattern'=>'/^[0-9a-f]{12}$/',
 'uuid_v4_pattern'=>'/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/',
 'mqtt_payload_max_bytes'=>4096,
 'mqtt_contract_dir'=>env('MQTT_CONTRACT_DIR',base_path('../contracts/mqtt')),
 'command_names'=>['device.ping','device.snapshot.read','device.restart','measurement.start','measurement.cancel','sensor.read','sensor.stream.start','sensor.stream.stop','config.read','config.update','wifi.config.read','wifi.config.update','calibration.auto.start','calibration.manual.apply','fault.reset','firmware.update'],
 'exclusive_operation_names'=>['device.restart','measurement.start','sensor.stream.start','config.update','wifi.config.update','calibration.auto.start','calibration.manual.apply','fault.reset','firmware.update'],
 'event_names'=>['device.connection','device.booted','wifi.connected','wifi.disconnected','mqtt.connected','mqtt.disconnected','fsm.changed','measurement.sample','sensor.stream.sample','sensor.connection_lost','sensor.connection_restored','sensor.error','alarm.raised','alarm.cleared','firmware.update.progress','firmware.update.downloaded'],
];
