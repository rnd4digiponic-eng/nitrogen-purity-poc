import { randomUUID } from 'node:crypto';

const UUID_V4=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export const COMMAND_NAMES=new Set(['device.ping','device.snapshot.read','device.restart','measurement.start','measurement.cancel','sensor.read','sensor.stream.start','sensor.stream.stop','config.read','config.update','wifi.config.read','wifi.config.update','calibration.auto.start','calibration.manual.apply','fault.reset','firmware.update']);
export const topic=(hardwareId,kind)=>`nitropurity/${hardwareId}/${kind}`;

export function response(command,status,data={},error=null,clock=new Date()){
 return{message_id:command.message_id,name:command.name,status,occurred_at:clock.toISOString(),time_valid:true,uptime_ms:Math.floor(process.uptime()*1000),boot_id:command.__bootId,data,error:error?{details:{},...error}:null};
}
export function event(device,name,data={},options={}){
 return{message_id:options.messageId??randomUUID(),name,occurred_at:new Date().toISOString(),time_valid:true,uptime_ms:Math.floor(process.uptime()*1000),boot_id:device.bootId,sequence:options.sequence??++device.sequence,connection_seq:options.connectionSeq??device.connectionSeq,data};
}
export function lwt(device){
 return{message_id:randomUUID(),name:'device.connection',occurred_at:null,time_valid:false,uptime_ms:Math.floor(process.uptime()*1000),boot_id:device.bootId,sequence:0,connection_seq:device.connectionSeq,data:{status:'offline',reason:'mqtt_lwt'}};
}

export function validateCommand(command){
 if(!command||typeof command!=='object'||Array.isArray(command))throw new Error('INVALID_JSON');
 const keys=Object.keys(command).sort();const expected=['data','expires_at','issued_at','message_id','name'];
 if(keys.length!==expected.length||keys.some((key,index)=>key!==expected[index]))throw new Error('SCHEMA_VALIDATION_FAILED');
 if(!UUID_V4.test(command.message_id??'')||!COMMAND_NAMES.has(command.name)||!command.data||typeof command.data!=='object'||Array.isArray(command.data))throw new Error('SCHEMA_VALIDATION_FAILED');
 const issued=Date.parse(command.issued_at);const expires=Date.parse(command.expires_at);if(!Number.isFinite(issued)||!Number.isFinite(expires)||expires<=issued)throw new Error('SCHEMA_VALIDATION_FAILED');
 const span=(expires-issued)/1000;const limited=['device.ping','device.snapshot.read','sensor.read','config.read','wifi.config.read','measurement.cancel','sensor.stream.stop'].includes(command.name);if(span>600||(!limited&&span<30))throw new Error('SCHEMA_VALIDATION_FAILED');
 const now=Date.now();if(issued>now+5000)throw new Error('COMMAND_ISSUED_IN_FUTURE');if(now>=expires)throw new Error('COMMAND_EXPIRED');
}
