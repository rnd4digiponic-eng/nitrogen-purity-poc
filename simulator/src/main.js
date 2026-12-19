import fs from 'node:fs';
import path from 'node:path';
import mqtt from 'mqtt';
import { SimulatedDevice } from './device.js';
import { lwt,topic } from './protocol.js';

const hardwareId=process.env.HARDWARE_ID??'a1b2c3d4e5f6';if(!/^[0-9a-f]{12}$/.test(hardwareId))throw new Error('HARDWARE_ID harus 12 lowercase hex.');
const scenarioPath=path.resolve(process.cwd(),process.env.SIM_SCENARIO??'scenarios/normal-measurement.json');const scenario=JSON.parse(fs.readFileSync(scenarioPath,'utf8'));
let client=null;let reconnectTimer=null;let stopping=false;
const publish=(kind,payload,qos=1,retain=false)=>new Promise((resolve,reject)=>{if(!client?.connected)return reject(new Error('MQTT_DISCONNECTED'));client.publish(topic(hardwareId,kind),JSON.stringify(payload),{qos,retain},error=>error?reject(error):resolve());});
const device=new SimulatedDevice({hardwareId,scenario,publish});

function scheduleReconnect(){if(stopping||reconnectTimer)return;reconnectTimer=setTimeout(()=>{reconnectTimer=null;connect();},1000);}
function connect(){
 device.connectionSeq+=1;const will=lwt(device);
 client=mqtt.connect(process.env.MQTT_URL??'mqtt://localhost:1883',{username:process.env.MQTT_USERNAME,password:process.env.MQTT_PASSWORD,clientId:`nitropurity-sim-${hardwareId}`,clean:true,keepalive:30,reconnectPeriod:0,will:{topic:topic(hardwareId,'event'),payload:JSON.stringify(will),qos:1,retain:true}});
 client.once('connect',async()=>{try{await new Promise((resolve,reject)=>client.subscribe(topic(hardwareId,'command'),{qos:1},error=>error?reject(error):resolve()));if(device.sequence===0)await device.emit('wifi.connected',{slot:'primary',ssid:'Simulator-Primary',rssi_dbm:-50,ip_address:'127.0.0.1'});await device.emit('mqtt.connected',{session_present:false,active_wifi_slot:'primary'});await device.emit('device.connection',{status:'online',reason:'mqtt_connected'},1,true);await device.boot();console.log(`Simulator ${hardwareId} online, connection_seq=${device.connectionSeq}, scenario=${scenario.name}`);}catch(error){console.error(error);client.end(true);}});
 client.on('message',(_topic,payload)=>device.handle(payload.toString()).catch(error=>console.error(error)));
 client.once('close',scheduleReconnect);client.on('error',error=>console.error('mqtt',error.message));
}

async function shutdown(){if(stopping)return;stopping=true;if(reconnectTimer)clearTimeout(reconnectTimer);try{if(client?.connected)await device.emit('device.connection',{status:'offline',reason:'graceful_disconnect'},1,true);}catch{}client?.end(false,()=>process.exit(0));setTimeout(()=>process.exit(0),1000).unref();}
process.on('SIGINT',shutdown);process.on('SIGTERM',shutdown);connect();
