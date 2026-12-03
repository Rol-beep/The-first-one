import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
const load=createRequire(import.meta.url), root=path.resolve(import.meta.dirname,'..');
load.cache[load.resolve('server-only')]={exports:{}};
load.extensions['.ts']=(mod,file)=>mod._compile(ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText,file);


let mode='all-fail',generated=0,saved;
const rootPath=root;
load.cache[path.join(rootPath,'lib/agent-tools.ts')]={exports:{
 fetchWeather:async()=>mode==='all-fail'?{blad:'fail'}:{minC:1,maxC:2,prawdopodobienstwoOpadowProcent:3,data:'2026-12-01',pobrano:'2026-12-01T10:00:00Z'},
 fetchCurrency:async({waluta})=>mode==='all-fail'||mode==='partial'&&waluta==='USD'?{blad:'fail'}:{waluta,kursPLN:4,dataKursu:'2026-11-30',pobrano:'2026-12-01T10:00:00Z'},
 fetchBriefingNews:async()=>{if(mode==='all-fail')throw Error('offline');return {items:[],fetchedAt:'2026-12-01T10:00:00Z'};},
}};
load.cache[path.join(rootPath,'lib/model.ts')]={exports:{getBriefingModel:()=>({})}};
let rows=[], nextId=1;
load.cache[path.join(rootPath,'lib/supabase.ts')]={exports:{getSupabase:()=>({from:()=>{
 let filters=[], mutation;
 const query={
 select:()=>query, eq:(key,value)=>{filters.push(row=>row[key]===value);return query;},
 gte:(key,value)=>{filters.push(row=>row[key]>=value);return query;},
 lte:(key,value)=>{filters.push(row=>row[key]<=value);return query;},
 insert:value=>{mutation={...value,id:nextId++};return query;},
 upsert:value=>{mutation=value;return query;}, abortSignal:()=>query,
 then:(resolve)=>resolve({data:rows.filter(row=>filters.every(filter=>filter(row))),error:null}),
 maybeSingle:async()=>{
  if(rows.some(row=>row.id===mutation.id))return {data:null,error:null};
  saved=mutation;rows.push(mutation);return {data:mutation,error:null};
 },
 single:async()=>({data:rows.find(row=>filters.every(filter=>filter(row))),error:null}),
 };return query;
}})}};
load.cache[load.resolve('ai')]={exports:{generateText:async()=>{generated++;return {finishReason:'stop',text:'Dane pogodowe są dostępne. Kurs euro został pobrany. Brakuje danych prasówki. Część źródeł nie dostarczyła informacji.'};}}};
const {createMorningBriefing}=load('../lib/morning-briefing.ts');
for(const key of ['SUPABASE_URL','SUPABASE_SECRET_KEY','OPENROUTER_API_KEY','OPENROUTER_MODEL'])process.env[key]='test-only';
test('all failed sources save an error row without invoking model or requiring AI config',async()=>{
 delete process.env.OPENROUTER_API_KEY;await createMorningBriefing('cron',new AbortController().signal);
 assert.equal(saved.status,'błąd');assert.equal(generated,0);assert.equal(saved.sources.dataSources.length,4);
 process.env.OPENROUTER_API_KEY='test-only';
});
test('partial briefing separates summary from source metadata and preserves NBP publication date',async()=>{
 rows=[];mode='partial';await createMorningBriefing('cron',new AbortController().signal);
 assert.equal(saved.status,'częściowy');assert.equal(generated,1);
 assert.equal(saved.sources.dataSources[1].dataDate,'2026-11-30');assert.equal(saved.sources.dataSources[1].provider,'NBP');
 assert.equal(saved.sources.dataSources[1].fetchedAt,'2026-12-01T10:00:00Z');assert.ok(saved.content.includes('Brak danych'));
 assert.equal(saved.sources.dataSources[2].status,'brak danych');
});

test('cron skips existing day before model, manual calls always create rows',async()=>{
 const before=generated;
 const duplicate=await createMorningBriefing('cron',new AbortController().signal);
 assert.equal(duplicate.alreadyExists,true);assert.equal(generated,before);
 await createMorningBriefing('ręcznie',new AbortController().signal);
 await createMorningBriefing('ręcznie',new AbortController().signal);
 assert.equal(rows.length,3);assert.equal(generated,before+2);
 assert.ok(saved.created_at.endsWith('Z'));assert.match(saved.content,/Europe\/Warsaw/);
});
test('parallel cron calls insert only one row',async()=>{
 rows=[];
 const results=await Promise.all([createMorningBriefing('cron',new AbortController().signal),createMorningBriefing('cron',new AbortController().signal)]);
 assert.equal(rows.length,1);assert.equal(results.filter(row=>row.alreadyExists).length,1);
});
test('Warsaw calendar date and time respect winter, summer and midnight',()=>{
 const {briefingDay,briefingTime}=load('../lib/morning-briefing.ts');
 assert.equal(briefingDay(new Date('2026-12-01T23:30:00Z')),'2026-12-02');
 assert.match(briefingTime(new Date('2026-12-01T05:00:00Z')),/06:00:00/);
 assert.match(briefingTime(new Date('2026-07-01T05:00:00Z')),/07:00:00/);
});
