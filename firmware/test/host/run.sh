#!/usr/bin/env bash
set -euo pipefail
FIRMWARE_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
TEST_BUILD="$(mktemp -d -t nitropurity-host-XXXXXX)"
# Keep executables until the next OS temp cleanup to allow failure inspection.
printf 'Host test build: %s\n' "$TEST_BUILD"
g++ -std=c++17 -Wall -Wextra -Werror -I "$FIRMWARE_ROOT/include" -I "$FIRMWARE_ROOT/src" \
    "$FIRMWARE_ROOT/src/protocol/command_time.cpp" "$FIRMWARE_ROOT/test/host/test_command_time.cpp" \
    -o "$TEST_BUILD/command_time"
"$TEST_BUILD/command_time"
g++ -std=c++17 -Wall -Wextra -Werror -I "$FIRMWARE_ROOT/include" -I "$FIRMWARE_ROOT/src" \
    "$FIRMWARE_ROOT/test/host/test_command_feedback.cpp" -o "$TEST_BUILD/command_feedback"
"$TEST_BUILD/command_feedback"
g++ -std=c++17 -Wall -Wextra -Werror -I "$FIRMWARE_ROOT/include" -I "$FIRMWARE_ROOT/src" \
    "$FIRMWARE_ROOT/test/host/test_sample_event_cadence.cpp" -o "$TEST_BUILD/sample_event_cadence"
"$TEST_BUILD/sample_event_cadence"
g++ -std=c++17 -Wall -Wextra -Werror -I "$FIRMWARE_ROOT/include" -I "$FIRMWARE_ROOT/src" \
    "$FIRMWARE_ROOT/test/host/test_error_retry_policy.cpp" -o "$TEST_BUILD/error_retry_policy"
"$TEST_BUILD/error_retry_policy"
g++ -std=c++17 -Wall -Wextra -Werror -I "$FIRMWARE_ROOT/include" -I "$FIRMWARE_ROOT/src" \
    "$FIRMWARE_ROOT/src/control/measurement_engine.cpp" "$FIRMWARE_ROOT/src/control/stability_window.cpp" \
    "$FIRMWARE_ROOT/test/host/test_measurement_mean.cpp" -o "$TEST_BUILD/measurement_mean"
"$TEST_BUILD/measurement_mean"
g++ -std=c++17 -Wall -Wextra -Werror -I "$FIRMWARE_ROOT/src" \
    "$FIRMWARE_ROOT/test/host/test_lcd_boot_probe.cpp" -o "$TEST_BUILD/lcd_boot_probe"
"$TEST_BUILD/lcd_boot_probe"
g++ -std=c++17 -Wall -Wextra -Werror -D UNIT_TEST \
    -I "$FIRMWARE_ROOT/test/host/stubs" -I "$FIRMWARE_ROOT/include" -I "$FIRMWARE_ROOT/src" \
    "$FIRMWARE_ROOT/src/drivers/lcd_debug.cpp" "$FIRMWARE_ROOT/test/host/test_lcd_debug.cpp" \
    -o "$TEST_BUILD/lcd_debug"
"$TEST_BUILD/lcd_debug"
g++ -std=c++17 -Wall -Wextra -Werror -D UNIT_TEST \
    -I "$FIRMWARE_ROOT/include" "$FIRMWARE_ROOT/test/host/test_partition_contract.cpp" \
    -o "$TEST_BUILD/partition_contract"
"$TEST_BUILD/partition_contract" "$FIRMWARE_ROOT/partitions_ota.csv"
g++ -std=c++17 -Wall -Wextra -Werror -I "$FIRMWARE_ROOT/include" -I "$FIRMWARE_ROOT/src" \
    "$FIRMWARE_ROOT/src/ui/lcd_renderer.cpp" "$FIRMWARE_ROOT/test/host/test_lcd_renderer.cpp" \
    -o "$TEST_BUILD/lcd_renderer"
"$TEST_BUILD/lcd_renderer"
g++ -std=c++17 -Wall -Wextra -Werror -I "$FIRMWARE_ROOT/test/host/stubs" \
    -I "$FIRMWARE_ROOT/include" -I "$FIRMWARE_ROOT/src" \
    "$FIRMWARE_ROOT/src/network/wifi_manager.cpp" "$FIRMWARE_ROOT/test/host/test_wifi_countdown.cpp" \
    -o "$TEST_BUILD/wifi_countdown"
"$TEST_BUILD/wifi_countdown"
g++ -std=c++17 -Wall -Wextra -Werror -I "$FIRMWARE_ROOT/src" \
    "$FIRMWARE_ROOT/test/host/test_mqtt_reconnect_policy.cpp" \
    -o "$TEST_BUILD/mqtt_reconnect_policy"
"$TEST_BUILD/mqtt_reconnect_policy"
g++ -std=c++17 -Wall -Wextra -Werror -I "$FIRMWARE_ROOT/test/host/stubs" \
    -I "$FIRMWARE_ROOT/include" -I "$FIRMWARE_ROOT/src" \
    "$FIRMWARE_ROOT/src/storage/runtime_store.cpp" "$FIRMWARE_ROOT/test/host/test_runtime_counter.cpp" \
    -o "$TEST_BUILD/runtime_counter"
"$TEST_BUILD/runtime_counter"
g++ -std=c++17 -Wall -Wextra -Werror -I "$FIRMWARE_ROOT/include" -I "$FIRMWARE_ROOT/src" \
    "$FIRMWARE_ROOT/test/host/test_runtime_contract.cpp" -o "$TEST_BUILD/runtime_contract"
"$TEST_BUILD/runtime_contract"
g++ -std=c++17 -Wall -Wextra -Werror -I "$FIRMWARE_ROOT/include" -I "$FIRMWARE_ROOT/src" \
    "$FIRMWARE_ROOT/src/control/buzzer_sequencer.cpp" \
    "$FIRMWARE_ROOT/test/host/test_buzzer_sequencer.cpp" -o "$TEST_BUILD/buzzer_sequencer"
"$TEST_BUILD/buzzer_sequencer"
g++ -std=c++17 -Wall -Wextra -Werror -I "$FIRMWARE_ROOT/test/host/stubs" \
    -I "$FIRMWARE_ROOT/src" "$FIRMWARE_ROOT/src/diagnostics/structured_log.cpp" \
    "$FIRMWARE_ROOT/test/host/test_structured_log.cpp" -o "$TEST_BUILD/structured_log"
"$TEST_BUILD/structured_log"
g++ -std=c++17 -Wall -Wextra -Werror -Wno-deprecated-declarations \
    -I "$FIRMWARE_ROOT/test/host/stubs" -I "$FIRMWARE_ROOT/include" -I "$FIRMWARE_ROOT/src" \
    "$FIRMWARE_ROOT/src/storage/dedup_store.cpp" "$FIRMWARE_ROOT/src/protocol/payload_hash.cpp" \
    "$FIRMWARE_ROOT/src/protocol/message_id.cpp" "$FIRMWARE_ROOT/test/host/test_dedup.cpp" \
    -lcrypto -o "$TEST_BUILD/dedup"
"$TEST_BUILD/dedup"
g++ -std=c++17 -Wall -Wextra -Werror -I "$FIRMWARE_ROOT/test/host/stubs" \
    -I "$FIRMWARE_ROOT/include" -I "$FIRMWARE_ROOT/src" \
    "$FIRMWARE_ROOT/src/storage/outbox_store.cpp" "$FIRMWARE_ROOT/src/protocol/message_id.cpp" \
    "$FIRMWARE_ROOT/test/host/test_outbox.cpp" -o "$TEST_BUILD/outbox"
"$TEST_BUILD/outbox"
