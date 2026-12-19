<?php

namespace App\Application;

use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

final class CommandDataValidator
{
    private const UUID_V4 = 'regex:/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/';

    /** Validate the MQTT data object before a command can enter the publisher queue. */
    public function validate(string $name, array $data): array
    {
        [$rules, $allowed] = match ($name) {
            'device.ping' => [[], []],
            'device.snapshot.read' => [[
                'sections'=>['sometimes','array','max:10'],
                'sections.*'=>['string','distinct',Rule::in(['identity','connectivity','fsm','sensor','last_measurement','calibration','config','firmware','memory','faults'])],
            ], ['sections']],
            'device.restart' => [[
                'delay_ms'=>['required','integer','between:500,10000'], 'reason'=>['required','string','between:1,79'],
            ], ['delay_ms','reason']],
            'measurement.start' => [[
                'trigger'=>['required',Rule::in(['dashboard','schedule','api','maintenance'])],
                'timeout_ms'=>['required','integer','between:10000,600000'],
                'emit_samples'=>['required','boolean'],
                'sample_interval_ms'=>['required_if:emit_samples,true','prohibited_if:emit_samples,false','integer','between:1000,10000'],
                'request_context'=>['sometimes','string','max:64'],
            ], ['trigger','timeout_ms','emit_samples','sample_interval_ms','request_context']],
            'measurement.cancel' => [[
                'measurement_id'=>['required','string',self::UUID_V4], 'reason'=>['required','string','between:1,79'],
            ], ['measurement_id','reason']],
            'sensor.read' => [['max_age_ms'=>['required','integer','between:1000,10000']], ['max_age_ms']],
            'sensor.stream.start' => [[
                'interval_ms'=>['required','integer','between:1000,10000'],
                'duration_ms'=>['required','integer','between:1000,600000'],
                'max_samples'=>['required','integer','between:1,600'],
            ], ['interval_ms','duration_ms','max_samples']],
            'sensor.stream.stop' => [['stream_id'=>['required','string',self::UUID_V4]], ['stream_id']],
            'config.read' => [[
                'sections'=>['sometimes','array','min:1','max:8'],
                'sections.*'=>['string','distinct',Rule::in(['measurement','stability','calibration','sensor','pressure','buzzer','time','mqtt','all'])],
            ], ['sections']],
            'config.update' => [[
                'expected_revision'=>['required','integer','between:0,4294967295'],
                'changes'=>['required','array','min:1','max:20'],
                'changes.*'=>['array:'.implode(',', ['path','value'])],
                'changes.*.path'=>['required','string','between:1,47'],
                'changes.*.value'=>['present'],
                'reason'=>['required','string','between:1,79'],
            ], ['expected_revision','changes','reason']],
            'wifi.config.read' => [['include_passwords'=>['required','accepted']], ['include_passwords']],
            'wifi.config.update' => [[
                'expected_revision'=>['required','integer','between:0,4294967295'],
                'slot'=>['required',Rule::in(['primary','backup'])],
                'enabled'=>['required','boolean'],
                'ssid'=>['required_if:enabled,true','prohibited_if:enabled,false','string','between:1,32'],
                'password'=>['required_if:enabled,true','prohibited_if:enabled,false','string','between:8,64'],
                'verify_timeout_ms'=>['required','integer','between:10000,120000'],
                'reason'=>['required','string','between:1,79'],
            ], ['expected_revision','slot','enabled','ssid','password','verify_timeout_ms','reason']],
            'calibration.auto.start' => [[
                'target_oxygen_percent'=>['required','numeric',Rule::in([20.95])],
                'timeout_ms'=>['required','integer','between:10000,600000'],
                'acknowledge_ambient_assumption'=>['required','accepted'],
                'reason'=>['required','string','between:1,79'],
            ], ['target_oxygen_percent','timeout_ms','acknowledge_ambient_assumption','reason']],
            'calibration.manual.apply' => [[
                'factor'=>['required','numeric','between:0.5,1.5'], 'reason'=>['required','string','between:1,119'],
            ], ['factor','reason']],
            'fault.reset' => [[
                'fault_codes'=>['required','array','max:10'],
                'fault_codes.*'=>['string','distinct',Rule::in(['PRESSURE_OVER_LIMIT','PRESSURE_SENSOR_INVALID_DURING_FLOW','SENSOR_FRAME_TIMEOUT','LUMINOX_INVALID_FRAME','LUMINOX_STATUS_ERROR','LUMINOX_VALUE_OUT_OF_RANGE'])],
                'reason'=>['required','string','between:1,79'],
            ], ['fault_codes','reason']],
            default => throw ValidationException::withMessages(['name'=>['Command tidak dikenal.']]),
        };

        $unexpected = array_values(array_diff(array_keys($data), $allowed));
        if ($unexpected !== []) throw ValidationException::withMessages(['data'=>['Key tidak dikenal: '.implode(', ', $unexpected)]]);
        $validated = Validator::make($data, $rules)->validate();
        if ($name === 'config.read' && in_array('all', $validated['sections'] ?? [], true) && count($validated['sections']) !== 1) {
            throw ValidationException::withMessages(['sections'=>['Nilai all harus berdiri sendiri.']]);
        }
        if ($name === 'config.update') $this->validateConfigChanges($validated['changes']);
        return $validated;
    }

    public static function configRules(): array
    {
        return [
            'measurement.default_timeout_ms'=>['integer',10000,600000], 'measurement.other_gases_percent'=>['number',0,20], 'measurement.sample_event_interval_ms'=>['integer',1000,10000],
            'stability.window_samples'=>['integer',5,60], 'stability.min_stable_duration_ms'=>['integer',5000,120000], 'stability.max_range_percent'=>['number',0.001,5], 'stability.max_stddev_percent'=>['number',0.001,2], 'stability.max_abs_slope_percent_per_s'=>['number',0.0001,1],
            'calibration.min_idle_hours'=>['integer',10,720], 'calibration.ambient_min_percent'=>['number',15,20.95], 'calibration.ambient_max_percent'=>['number',20,23], 'calibration.auto_timeout_ms'=>['integer',10000,600000],
            'sensor.max_frame_age_ms'=>['integer',1000,10000], 'sensor.frame_timeout_ms'=>['integer',1000,10000], 'sensor.read_timeout_ms'=>['integer',1000,10000],
            'pressure.warning_mbar'=>['integer',501,1198], 'pressure.trip_mbar'=>['integer',502,1199], 'pressure.clear_mbar'=>['integer',500,1197], 'pressure.trip_consecutive_samples'=>['integer',1,3], 'pressure.clear_duration_ms'=>['integer',1000,60000],
            'buzzer.enabled'=>['boolean',0,1], 'time.ntp_resync_hours'=>['integer',1,24], 'time.ntp_sync_timeout_ms'=>['integer',3000,60000], 'time.ntp_max_valid_age_hours'=>['integer',1,168], 'time.ntp_urgent_cooldown_ms'=>['integer',10000,600000], 'time.ntp_recent_sync_guard_ms'=>['integer',60000,3600000], 'time.command_clock_skew_tolerance_ms'=>['integer',1000,30000], 'mqtt.keepalive_seconds'=>['integer',15,120],
        ];
    }

    private function validateConfigChanges(array $changes): void
    {
        $rules = self::configRules();
        $seen = [];
        $values = [];
        foreach ($changes as $index=>$change) {
            $path = $change['path'];
            if (isset($seen[$path])) throw ValidationException::withMessages(["changes.{$index}.path"=>['Path duplikat.']]);
            $seen[$path] = true;
            if (!isset($rules[$path])) throw ValidationException::withMessages(["changes.{$index}.path"=>['Path config tidak didukung.']]);
            [$type,$minimum,$maximum] = $rules[$path]; $value = $change['value'];
            $typeValid = $type === 'boolean' ? is_bool($value) : ($type === 'integer' ? is_int($value) : (is_int($value)||is_float($value)));
            if (!$typeValid || ($type !== 'boolean' && ($value < $minimum || $value > $maximum))) throw ValidationException::withMessages(["changes.{$index}.value"=>['Tipe atau range value tidak valid.']]);
            $values[$path] = $value;
        }
        $warning = $values['pressure.warning_mbar'] ?? null; $trip = $values['pressure.trip_mbar'] ?? null; $clear = $values['pressure.clear_mbar'] ?? null;
        if (($warning !== null && $trip !== null && $warning >= $trip) || ($clear !== null && $warning !== null && $clear >= $warning)) throw ValidationException::withMessages(['changes'=>['Relasi pressure harus clear < warning < trip.']]);
    }
}
