import fs from 'node:fs';import path from 'node:path';import Ajv2020 from 'ajv/dist/2020.js';import addFormats from 'ajv-formats';import SwaggerParser from '@apidevtools/swagger-parser';
const root=path.resolve(import.meta.dirname,'mqtt');const ajv=new Ajv2020({allErrors:true,strict:false});addFormats(ajv);
const schemas=[];for(const dir of['.', 'commands','responses','events'])for(const file of fs.readdirSync(path.join(root,dir)).filter(x=>x.endsWith('.schema.json')))schemas.push(JSON.parse(fs.readFileSync(path.join(root,dir,file),'utf8')));
for(const schema of schemas)ajv.addSchema(schema,schema.$id);
const kindFor=name=>name.startsWith('command.')?'commands':name.startsWith('event.')?'events':'responses';
let failures=0;for(const group of['valid','invalid'])for(const file of fs.readdirSync(path.join(root,'fixtures',group)).filter(x=>x.endsWith('.json'))){const payload=JSON.parse(fs.readFileSync(path.join(root,'fixtures',group,file),'utf8'));const type=kindFor(file);const id=`https://nitropurity.local/schemas/mqtt/${type}/${payload.name}.schema.json`;const validate=ajv.getSchema(id);if(!validate){console.error('schema missing',id);failures++;continue;}const valid=validate(payload);if((group==='valid'&&!valid)||(group==='invalid'&&valid)){console.error(group,file,validate.errors);failures++;}}
await SwaggerParser.validate(path.resolve(import.meta.dirname,'http/openapi.yaml'));
if(failures)process.exit(1);console.log(`Contract OK: ${schemas.length} schemas, OpenAPI valid.`);
