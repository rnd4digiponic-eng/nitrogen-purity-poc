#!/usr/bin/env node
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const mqtt = join(root, 'mqtt');
const uuid = { type: 'string', pattern: '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' };
const datetime = { type: 'string', format: 'date-time', pattern: 'Z$' };
const nullableDatetime = { oneOf: [datetime, { type: 'null' }] };
const boundedString = (maxLength, minLength = 0) => ({ type: 'string', minLength, maxLength });
const number = (minimum, maximum) => ({ type: 'number', minimum, maximum });
const integer = (minimum, maximum) => ({ type: 'integer', minimum, maximum });
const object = (properties, required = Object.keys(properties)) => ({ type: 'object', properties, required, additionalProperties: false });
const enumString = (...values) => ({ type: 'string', enum: values });
const nullableUuid = { oneOf: [uuid, { type: 'null' }] };

const commandData = {
  'device.ping': object({}),
  'device.snapshot.read': object({ sections: { type: 'array', maxItems: 10, uniqueItems: true, items: enumString('identity','connectivity','fsm','sensor','last_measurement','calibration','config','firmware','memory','faults') } }, []),
  'device.restart': object({ delay_ms: integer(500, 10000), reason: boundedString(79, 1) }),
  'measurement.start': {
    ...object({ trigger: enumString('dashboard','schedule','api','maintenance'), timeout_ms: integer(10000,600000), emit_samples: {type:'boolean'}, sample_interval_ms: integer(1000,10000), request_context: boundedString(64) }, ['trigger','timeout_ms','emit_samples']),
    allOf: [
      { if: { properties: { emit_samples: { const: true } }, required: ['emit_samples'] }, then: { required: ['sample_interval_ms'] } },
      { if: { properties: { emit_samples: { const: false } }, required: ['emit_samples'] }, then: { not: { required: ['sample_interval_ms'] } } }
    ]
  },
  'measurement.cancel': object({ measurement_id: uuid, reason: boundedString(79,1) }),
  'sensor.read': object({ max_age_ms: integer(1000,10000) }),
  'sensor.stream.start': object({ interval_ms: integer(1000,10000), duration_ms: integer(1000,600000), max_samples: integer(1,600) }),
  'sensor.stream.stop': object({ stream_id: uuid }),
  'config.read': object({ sections: { type:'array', minItems:1, maxItems:8, uniqueItems:true, items: enumString('measurement','stability','calibration','sensor','pressure','buzzer','time','mqtt','all') } }, []),
  'config.update': object({ expected_revision: integer(0,4294967295), changes: { type:'array', minItems:1, maxItems:20, items: object({ path: boundedString(47,1), value: {} }) }, reason: boundedString(79,1) }),
  'wifi.config.read': object({ include_passwords: { const:true } }),
  'wifi.config.update': {
    ...object({ expected_revision: integer(0,4294967295), slot: enumString('primary','backup'), enabled: {type:'boolean'}, ssid: boundedString(32,1), password: boundedString(64,8), verify_timeout_ms: integer(10000,120000), reason: boundedString(79,1) }, ['expected_revision','slot','enabled','verify_timeout_ms','reason']),
    allOf: [
      { if:{properties:{enabled:{const:true}},required:['enabled']},then:{required:['ssid','password']} },
      { if:{properties:{enabled:{const:false}},required:['enabled']},then:{not:{anyOf:[{required:['ssid']},{required:['password']}]}} }
    ]
  },
  'calibration.auto.start': object({ target_oxygen_percent: {const:20.95}, timeout_ms: integer(10000,600000), acknowledge_ambient_assumption: {const:true}, reason: boundedString(79,1) }),
  'calibration.manual.apply': object({ factor: number(0.5,1.5), reason: boundedString(119,1) }),
  'fault.reset': object({ fault_codes: {type:'array',maxItems:10,uniqueItems:true,items:boundedString(39,1)}, reason: boundedString(79,1) }),
  'firmware.update': object({ firmware_id: uuid, version: {type:'string',maxLength:23,pattern:'^[0-9]+\\.[0-9]+\\.[0-9]+(?:[-+][0-9A-Za-z.-]+)?$'}, url: {type:'string',maxLength:511,pattern:'^https://'}, sha256:{type:'string',pattern:'^[0-9a-f]{64}$'}, size_bytes:integer(1,1900544), allow_downgrade:{type:'boolean'}, reboot_delay_ms:integer(1000,30000) })
};

const responseData = {
  'device.ping': { pong:{type:'boolean'}, processing_ms:integer(0,4294967295) },
  'device.snapshot.read': { identity:{type:'object'},connectivity:{type:'object'},fsm:{type:'object'},sensor:{type:'object'},last_measurement:{oneOf:[{type:'object'},{type:'null'}]},calibration:{type:'object'},config:{type:'object'},firmware:{type:'object'},memory:{type:'object'},faults:{type:'object'} },
  'device.restart': { restart_in_ms:integer(500,10000),solenoid_open:{type:'boolean'},restart_reason:boundedString(79),firmware_version:boundedString(23) },
  'measurement.start': { measurement_id:uuid,fsm:boundedString(39),timeout_ms:integer(10000,600000),started_uptime_ms:integer(0,4294967295),started_at:nullableDatetime,completed_at:nullableDatetime,duration_ms:integer(0,4294967295),oxygen_raw_percent:{type:'number'},calibration_factor:{type:'number'},oxygen_calibrated_percent:{type:'number'},other_gases_percent:{type:'number'},nitrogen_percent_calculated:{type:'number'},pp_o2_mbar:{type:'number'},pressure_mbar:{type:'number'},temperature_celsius:{type:'number'},sample_count:integer(0,65535),window_range_percent:{type:'number'},window_stddev_percent:{type:'number'},window_slope_percent_per_s:{type:'number'},quality:{const:'stable'},solenoid_open:{type:'boolean'},last_window_range_percent:{type:'number'},last_pressure_mbar:{type:'number'},trip_pressure_mbar:integer(0,65535),cancelled_by_message_id:uuid,reason:boundedString(79) },
  'measurement.cancel': { measurement_id:uuid,cancelled:{type:'boolean'},solenoid_open:{type:'boolean'},fsm:boundedString(39) },
  'sensor.read': { sampled_at:nullableDatetime,age_ms:integer(0,4294967295),oxygen_raw_percent:{type:'number'},calibration_factor:{type:'number'},oxygen_calibrated_percent:{type:'number'},pp_o2_mbar:{type:'number'},pressure_mbar:{type:'number'},temperature_celsius:{type:'number'},sensor_status:{type:'string',maxLength:4} },
  'sensor.stream.start': { stream_id:uuid,interval_ms:integer(1000,10000),duration_ms:integer(1000,600000),started_uptime_ms:integer(0,4294967295),sent_samples:integer(0,65535),stop_reason:boundedString(39),stopped_by_message_id:uuid },
  'sensor.stream.stop': { stream_id:uuid,sent_samples:integer(0,65535),stop_reason:{const:'command'} },
  'config.read': { config_revision:integer(0,4294967295),measurement:{type:'object'},stability:{type:'object'},calibration:{type:'object'},sensor:{type:'object'},pressure:{type:'object'},buzzer:{type:'object'},time:{type:'object'},mqtt:{type:'object'} },
  'config.update': { previous_revision:integer(0,4294967295),config_revision:integer(0,4294967295),applied_paths:{type:'array',maxItems:20,items:boundedString(47)},persisted_to_nvs:{type:'boolean'},restart_required:{type:'boolean'} },
  'wifi.config.read': { wifi_revision:integer(0,4294967295),active_slot:enumString('primary','backup','factory','none'),profiles:{type:'array',minItems:3,maxItems:3,items:{type:'object'}} },
  'wifi.config.update': { slot:enumString('primary','backup'),phase:boundedString(31),previous_revision:integer(0,4294967295),verified:{type:'boolean'},committed:{type:'boolean'},wifi_revision:integer(0,4294967295),active_slot:enumString('primary','backup','factory','none') },
  'calibration.auto.start': { calibration_id:uuid,fsm:boundedString(39),last_measurement_age_hours:{type:'number'},method:{const:'auto'},target_oxygen_percent:{type:'number'},stable_raw_oxygen_percent:{type:'number'},previous_factor:{type:'number'},new_factor:{type:'number'},formula:boundedString(39),persisted_to_nvs:{type:'boolean'},config_revision:integer(0,4294967295) },
  'calibration.manual.apply': { calibration_id:uuid,method:{const:'manual'},previous_factor:{type:'number'},new_factor:{type:'number'},persisted_to_nvs:{type:'boolean'},config_revision:integer(0,4294967295) },
  'fault.reset': { cleared:{type:'array',maxItems:10,items:boundedString(39)},remaining:{type:'array',maxItems:10,items:boundedString(39)},fsm:boundedString(39),pressure_mbar:{type:'number'},clear_mbar:integer(500,1197),clear_duration_ms:integer(1000,60000),solenoid_open:{type:'boolean'} },
  'firmware.update': { firmware_id:uuid,from_version:boundedString(23),target_version:boundedString(23),version:boundedString(23),ota_state:boundedString(39),sha256_verified:{type:'boolean'},boot_validated:{type:'boolean'},rollback:{type:'boolean'} }
};

// Required response fields depend on lifecycle stage. Keeping this map beside
// the property catalogue prevents a permissive schema from accepting an empty
// "completed" result which the backend cannot safely project.
const responseRequired = {
  'device.ping': {completed:['pong','processing_ms']},
  'device.snapshot.read': {completed:[]},
  'device.restart': {accepted:['restart_in_ms','solenoid_open'],completed:['restart_reason','firmware_version']},
  'measurement.start': {accepted:['measurement_id','fsm','timeout_ms','started_uptime_ms'],completed:['measurement_id','started_at','completed_at','duration_ms','oxygen_raw_percent','calibration_factor','oxygen_calibrated_percent','other_gases_percent','nitrogen_percent_calculated','pp_o2_mbar','pressure_mbar','temperature_celsius','sample_count','window_range_percent','window_stddev_percent','window_slope_percent_per_s','quality']},
  'measurement.cancel': {completed:['measurement_id','cancelled','solenoid_open','fsm']},
  'sensor.read': {completed:['sampled_at','age_ms','oxygen_raw_percent','calibration_factor','oxygen_calibrated_percent','pp_o2_mbar','pressure_mbar','temperature_celsius','sensor_status']},
  'sensor.stream.start': {accepted:['stream_id','interval_ms','duration_ms','started_uptime_ms'],completed:['stream_id','sent_samples','stop_reason']},
  'sensor.stream.stop': {completed:['stream_id','sent_samples','stop_reason']},
  'config.read': {completed:['config_revision']},
  'config.update': {completed:['previous_revision','config_revision','applied_paths','persisted_to_nvs','restart_required']},
  'wifi.config.read': {completed:['wifi_revision','active_slot','profiles']},
  'wifi.config.update': {accepted:['slot','phase','previous_revision'],completed:['slot','verified','committed','wifi_revision','active_slot']},
  'calibration.auto.start': {accepted:['calibration_id','fsm','last_measurement_age_hours'],completed:['calibration_id','method','target_oxygen_percent','stable_raw_oxygen_percent','previous_factor','new_factor','formula','persisted_to_nvs','config_revision']},
  'calibration.manual.apply': {completed:['calibration_id','method','previous_factor','new_factor','persisted_to_nvs','config_revision']},
  'fault.reset': {completed:['cleared','remaining','fsm']},
  'firmware.update': {accepted:['firmware_id','from_version','target_version','ota_state'],completed:['firmware_id','from_version','version','sha256_verified','boot_validated','rollback']}
};

const eventData = {
  'device.connection': object({status:enumString('online','offline'),reason:boundedString(39,1)}),
  'device.booted': object({reset_reason:boundedString(31,1),firmware_version:boundedString(23,1),previous_firmware_version:{oneOf:[boundedString(23,1),{type:'null'}]},self_test_passed:{type:'boolean'},pending_ota_command_id:nullableUuid}),
  'wifi.connected': object({slot:enumString('primary','backup','factory'),ssid:boundedString(32,1),rssi_dbm:integer(-127,0),ip_address:{type:'string',maxLength:15}}),
  'wifi.disconnected': object({slot:enumString('primary','backup','factory','none'),reason:boundedString(39,1),retry_in_ms:integer(0,4294967295)}),
  'mqtt.connected': object({session_present:{type:'boolean'},active_wifi_slot:enumString('primary','backup','factory')}),
  'mqtt.disconnected': object({reason:boundedString(39,1),offline_duration_ms:integer(0,4294967295)}),
  'fsm.changed': object({from:boundedString(39,1),to:boundedString(39,1),reason:boundedString(63,1),command_id:nullableUuid}),
  'measurement.sample': object({measurement_id:uuid,sample_index:integer(0,65535),oxygen_raw_percent:{type:'number'},oxygen_calibrated_percent:{type:'number'},pp_o2_mbar:{type:'number'},pressure_mbar:{type:'number'},temperature_celsius:{type:'number'},stable_now:{type:'boolean'}}),
  'sensor.stream.sample': object({stream_id:uuid,sample_index:integer(0,65535),oxygen_raw_percent:{type:'number'},oxygen_calibrated_percent:{type:'number'},pp_o2_mbar:{type:'number'},pressure_mbar:{type:'number'},temperature_celsius:{type:'number'},sensor_status:{type:'string',maxLength:4}}),
  'sensor.connection_lost': object({last_frame_age_ms:integer(0,4294967295),frame_timeout_ms:integer(1000,10000)}),
  'sensor.connection_restored': object({downtime_ms:integer(0,4294967295),sensor_status:{type:'string',maxLength:4}}),
  'sensor.error': object({code:boundedString(39,1),raw_frame:boundedString(127),consecutive_count:integer(1,65535)}),
  'alarm.raised': object({alarm_id:uuid,code:boundedString(39,1),severity:enumString('warning','error','critical'),message:boundedString(159,1),latched:{type:'boolean'},details:{type:'object'}}),
  'alarm.cleared': object({alarm_id:uuid,code:boundedString(39,1),clear_reason:boundedString(79,1),details:{type:'object'}}),
  'firmware.update.progress': object({command_id:uuid,firmware_id:uuid,downloaded_bytes:integer(0,4294967295),total_bytes:integer(1,4294967295),percent:integer(0,100)}),
  'firmware.update.downloaded': object({command_id:uuid,firmware_id:uuid,sha256_verified:{const:true},reboot_in_ms:integer(1000,30000)})
};

const commandNames = Object.keys(commandData);
const eventNames = Object.keys(eventData);
const asynchronous = new Set(['device.restart','measurement.start','sensor.stream.start','wifi.config.update','calibration.auto.start','firmware.update']);

const errorSchema = object({
  code: boundedString(39,1), message: boundedString(159,1), details:{type:'object'}, retryable:{type:'boolean'}
});

const commandEnvelope = {
  $schema:'https://json-schema.org/draft/2020-12/schema', $id:'https://nitropurity.local/schemas/mqtt/command-envelope.schema.json',
  title:'Nitrogen Purity MQTT command envelope',type:'object',
  properties:{message_id:uuid,name:{type:'string',enum:commandNames},issued_at:datetime,expires_at:datetime,data:{type:'object'}},
  required:['message_id','name','issued_at','expires_at','data'],additionalProperties:false
};
const responseEnvelope = {
  $schema:'https://json-schema.org/draft/2020-12/schema',$id:'https://nitropurity.local/schemas/mqtt/response-envelope.schema.json',
  title:'Nitrogen Purity MQTT response envelope',type:'object',
  properties:{message_id:uuid,name:{type:'string',enum:commandNames},status:enumString('accepted','completed','rejected','failed'),occurred_at:nullableDatetime,time_valid:{type:'boolean'},uptime_ms:integer(0,4294967295),boot_id:uuid,data:{type:'object'},error:{oneOf:[errorSchema,{type:'null'}]}},
  required:['message_id','name','status','occurred_at','time_valid','uptime_ms','boot_id','data','error'],additionalProperties:false,
  allOf:[
    {if:{properties:{status:{enum:['accepted','completed']}},required:['status']},then:{properties:{error:{type:'null'}}}},
    {if:{properties:{status:{enum:['rejected','failed']}},required:['status']},then:{properties:{error:errorSchema}}}
  ]
};
const eventEnvelope = {
  $schema:'https://json-schema.org/draft/2020-12/schema',$id:'https://nitropurity.local/schemas/mqtt/event-envelope.schema.json',
  title:'Nitrogen Purity MQTT event envelope',type:'object',
  properties:{message_id:uuid,name:{type:'string',enum:eventNames},occurred_at:nullableDatetime,time_valid:{type:'boolean'},uptime_ms:integer(0,4294967295),boot_id:uuid,sequence:integer(0,4294967295),connection_seq:integer(1,4294967295),data:{type:'object'}},
  required:['message_id','name','occurred_at','time_valid','uptime_ms','boot_id','sequence','connection_seq','data'],additionalProperties:false
};

const writeJson = (path, value) => {
  mkdirSync(dirname(path), {recursive:true});
  writeFileSync(path, `${JSON.stringify(value,null,2)}\n`, 'utf8');
};

writeJson(join(mqtt,'command-envelope.schema.json'),commandEnvelope);
writeJson(join(mqtt,'response-envelope.schema.json'),responseEnvelope);
writeJson(join(mqtt,'event-envelope.schema.json'),eventEnvelope);

for (const [name,data] of Object.entries(commandData)) {
  writeJson(join(mqtt,'commands',`${name}.schema.json`),{
    $schema:'https://json-schema.org/draft/2020-12/schema',$id:`https://nitropurity.local/schemas/mqtt/commands/${name}.schema.json`,
    title:`Command ${name}`,allOf:[{$ref:'../command-envelope.schema.json'},{properties:{name:{const:name},data},required:['name','data']}]
  });
  const statuses = asynchronous.has(name) ? ['accepted','completed','rejected','failed'] : ['completed','rejected','failed'];
  const stageRules = Object.entries(responseRequired[name]??{}).map(([status,required])=>({
    if:{properties:{status:{const:status}},required:['status']},
    then:{properties:{data:{required}}}
  }));
  writeJson(join(mqtt,'responses',`${name}.schema.json`),{
    $schema:'https://json-schema.org/draft/2020-12/schema',$id:`https://nitropurity.local/schemas/mqtt/responses/${name}.schema.json`,
    title:`Response ${name}`,allOf:[{$ref:'../response-envelope.schema.json'},{properties:{name:{const:name},status:{enum:statuses},data:{type:'object',properties:responseData[name],additionalProperties:false}},required:['name','status','data']},...stageRules]
  });
}
for (const [name,data] of Object.entries(eventData)) {
  writeJson(join(mqtt,'events',`${name}.schema.json`),{
    $schema:'https://json-schema.org/draft/2020-12/schema',$id:`https://nitropurity.local/schemas/mqtt/events/${name}.schema.json`,
    title:`Event ${name}`,allOf:[{$ref:'../event-envelope.schema.json'},{properties:{name:{const:name},data},required:['name','data']}]
  });
}

const commandFixtures = {
  'device.ping':{},
  'device.snapshot.read':{sections:['identity','connectivity','fsm']},
  'device.restart':{delay_ms:1500,reason:'maintenance_remote'},
  'measurement.start':{trigger:'dashboard',timeout_ms:120000,emit_samples:true,sample_interval_ms:1000,request_context:'contract-test'},
  'measurement.cancel':{measurement_id:'10000000-0000-4000-8000-000000000004',reason:'operator_cancelled'},
  'sensor.read':{max_age_ms:2000},
  'sensor.stream.start':{interval_ms:1000,duration_ms:30000,max_samples:30},
  'sensor.stream.stop':{stream_id:'10000000-0000-4000-8000-000000000007'},
  'config.read':{sections:['measurement','pressure']},
  'config.update':{expected_revision:7,changes:[{path:'stability.window_samples',value:12}],reason:'contract_test'},
  'wifi.config.read':{include_passwords:true},
  'wifi.config.update':{expected_revision:3,slot:'backup',enabled:true,ssid:'Outlet-Backup',password:'password-backup',verify_timeout_ms:45000,reason:'contract_test'},
  'calibration.auto.start':{target_oxygen_percent:20.95,timeout_ms:120000,acknowledge_ambient_assumption:true,reason:'ambient_assumed'},
  'calibration.manual.apply':{factor:1.0525,reason:'reference_analyzer'},
  'fault.reset':{fault_codes:['SENSOR_FRAME_TIMEOUT'],reason:'sensor_repaired'},
  'firmware.update':{firmware_id:'f0000000-0000-4000-8000-000000000001',version:'1.1.0',url:'https://api.example.test/device-firmware-download/token',sha256:'4f4c92f83bba8a5a8df6a2eb2f2eb079f4196c508a690b8b8baafcbf10bc0011',size_bytes:1089536,allow_downgrade:false,reboot_delay_ms:3000}
};
let index=1;
for (const [name,data] of Object.entries(commandFixtures)) {
  const id=`10000000-0000-4000-8000-${String(index).padStart(12,'0')}`;
  writeJson(join(mqtt,'fixtures','valid',`command.${name}.json`),{message_id:id,name,issued_at:'2026-08-31T10:00:00.000Z',expires_at:'2026-08-31T10:01:00.000Z',data});
  index+=1;
}

index=1;
for (const [name,dataSchema] of Object.entries(eventData)) {
  const sampleValue=(schema,key)=>{
    if (schema.const!==undefined) return schema.const;
    if (schema.enum) return schema.enum[0];
    if (schema.oneOf) return sampleValue(schema.oneOf[0],key);
    if (schema.type==='boolean') return true;
    if (schema.type==='integer') return Math.max(schema.minimum??0, key==='rssi_dbm'?-58:1);
    if (schema.type==='number') return key==='pressure_mbar'?970.0:1.0;
    if (schema.type==='null') return null;
    if (schema.type==='object') return {};
    if (key?.endsWith('_id')||key==='command_id'||key==='alarm_id') return 'a0000000-0000-4000-8000-000000000001';
    if (key==='ip_address') return '192.168.1.70';
    if (key==='sensor_status') return '0000';
    if (key==='firmware_version') return '1.0.0';
    if (key==='sha256_verified') return true;
    return 'fixture';
  };
  const data={};
  for (const key of dataSchema.required??[]) data[key]=sampleValue(dataSchema.properties[key],key);
  const id=`20000000-0000-4000-8000-${String(index).padStart(12,'0')}`;
  writeJson(join(mqtt,'fixtures','valid',`event.${name}.json`),{message_id:id,name,occurred_at:'2026-08-31T11:00:00.000Z',time_valid:true,uptime_ms:5000,boot_id:'bbce8c2f-1111-4d93-9000-123456789abc',sequence:index,connection_seq:1,data});
  index+=1;
}

const sampleValue=(schema,key)=>{
  if (schema?.const!==undefined) return schema.const;
  if (schema?.enum) return schema.enum[0];
  if (schema?.oneOf) return sampleValue(schema.oneOf[0],key);
  if (schema?.type==='boolean') return true;
  if (schema?.type==='integer') return Math.max(schema.minimum??0,key==='rssi_dbm'?-58:1);
  if (schema?.type==='number') return key==='pressure_mbar'?970.0:1.0;
  if (schema?.type==='array') return Array.from({length:schema.minItems??0},()=>sampleValue(schema.items));
  if (schema?.type==='object') return {};
  if (key?.endsWith('_id')) return 'a0000000-0000-4000-8000-000000000001';
  if (key==='started_at'||key==='completed_at'||key==='sampled_at') return '2026-08-31T11:00:00.000Z';
  if (key==='sensor_status') return '0000';
  if (key?.includes('version')) return '1.0.0';
  if (key==='quality') return 'stable';
  return 'fixture';
};
index=1;
for (const name of commandNames) {
  const statuses=asynchronous.has(name)?['accepted','completed','rejected','failed']:['completed','rejected','failed'];
  for (const status of statuses) {
    const data={};
    for (const key of responseRequired[name]?.[status]??[]) data[key]=sampleValue(responseData[name][key],key);
    const failed=status==='rejected'||status==='failed';
    const id=`30000000-0000-4000-8000-${String(index).padStart(12,'0')}`;
    writeJson(join(mqtt,'fixtures','valid',`response.${name}.${status}.json`),{message_id:id,name,status,occurred_at:'2026-08-31T11:00:00.000Z',time_valid:true,uptime_ms:5000,boot_id:'bbce8c2f-1111-4d93-9000-123456789abc',data,error:failed?{code:'FIXTURE_ERROR',message:'Contract fixture error.',details:{},retryable:false}:null});
    index+=1;
  }
}

writeJson(join(mqtt,'fixtures','invalid','command.unknown-root-key.json'),{message_id:'10000000-0000-4000-8000-000000000099',name:'device.ping',issued_at:'2026-08-31T10:00:00.000Z',expires_at:'2026-08-31T10:01:00.000Z',data:{},unexpected:true});
writeJson(join(mqtt,'fixtures','invalid','command.invalid-message-id.json'),{message_id:'not-a-uuid',name:'device.ping',issued_at:'2026-08-31T10:00:00.000Z',expires_at:'2026-08-31T10:01:00.000Z',data:{}});
writeJson(join(mqtt,'fixtures','invalid','event.missing-sequence.json'),{message_id:'20000000-0000-4000-8000-000000000099',name:'device.connection',occurred_at:null,time_valid:false,uptime_ms:5000,boot_id:'bbce8c2f-1111-4d93-9000-123456789abc',connection_seq:1,data:{status:'offline',reason:'mqtt_lwt'}});
writeJson(join(mqtt,'fixtures','invalid','response.error-null-on-failed.json'),{message_id:'10000000-0000-4000-8000-000000000099',name:'measurement.start',status:'failed',occurred_at:null,time_valid:false,uptime_ms:5000,boot_id:'bbce8c2f-1111-4d93-9000-123456789abc',data:{measurement_id:'10000000-0000-4000-8000-000000000099'},error:null});

console.log(`Generated ${commandNames.length} command schemas, ${commandNames.length} response schemas, and ${eventNames.length} event schemas.`);
