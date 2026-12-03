import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
const load=createRequire(import.meta.url), root=path.resolve(import.meta.dirname,'..');
load.cache[load.resolve('server-only')]={exports:{}};
load.extensions['.ts']=(mod,file)=>mod._compile(ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText,file);
const {missionInput,missions,realWebSources,validateMissionReport}=load('../lib/missions.ts');
const report={podsumowanie:['To pierwsze zdanie.','To drugie zdanie.','To trzecie zdanie.'],fakty:['Fakt A','Fakt B','Fakt C','Fakt D'].map(text=>({text,sourceNumbers:[1]})),braki:[],wnioski:['Wniosek A','Wniosek B']};
test('mission registry validates topic and rejects unknown fields and missions',()=>{
 assert.equal(missionInput({missionId:'raport',values:{temat:' Ceramika '}}).values.temat,'Ceramika');
 for(const input of [{missionId:'raport',values:{temat:'x'.repeat(201)}},{missionId:'raport',values:{temat:' '}},{missionId:'other',values:{}},{missionId:'raport',values:{temat:'test',user_id:'forged'}}])assert.throws(()=>missionInput(input));
});
test('only actual provider URL sources become links; duplicates and unsafe schemes are dropped',()=>{
 assert.deepEqual(realWebSources([{sourceType:'url',url:'https://example.org/article',title:'Artykuł'},{sourceType:'url',url:'https://example.org/article'},{sourceType:'url',url:'javascript:alert(1)'},{sourceType:'url',url:'https://password@example.org/'},{url:'https://invented.example'}]),[{title:'Artykuł',url:'https://example.org/article'}]);
});
test('report validates exact section sizes and rejects model-generated URLs',()=>{
 assert.deepEqual(validateMissionReport(report,1),report);
 assert.throws(()=>validateMissionReport({...report,podsumowanie:['Jedno. Drugie.','Test.','Test.']}));
 assert.throws(()=>validateMissionReport({...report,fakty:[{text:'Tylko jeden',sourceNumbers:[1]}]}));
 assert.throws(()=>validateMissionReport({...report,wnioski:['https://invented.example','Wniosek']}));
});
let calls=[],empty=false,limited=false;
const ai=load('ai');
load.cache[load.resolve('ai')]={exports:{...ai,generateText:async options=>{
 calls.push(options); if(options.instructions===missions.find(m=>m.id==='notatki').instructions)return {finishReason:'stop',output:{suitable:!options.prompt.includes('pogod'),missing:options.prompt.includes('pogod')?'Wklej notatki, zamiast pytania o pogodę.':'',notes:{ustalenia:[],zadania:[{kto:'osoba do ustalenia',co:'Weź krzesełko',doKiedy:'brak terminu'}],pytania:['Co oznacza Ike?']}}}; if (limited && options.tools) return { finishReason: 'tool-calls', steps: Array.from({length:5},()=>({sources:[]})) }; return options.tools?{finishReason:'stop',text:'Notatki ze źródła.',steps:[{sources:empty?[]:[{sourceType:'url',title:'Prawdziwy wynik',url:'https://example.org/returned'}]}]}:{finishReason:'stop',output:report};
}}};
load.cache[path.join(root,'lib/model.ts')]={exports:{getConversationModel:()=>({}),webSearchTool:()=>({type:'provider-defined'})}};
load.cache[path.join(root,'lib/stan-naturalny-capabilities.ts')]={exports:{requireStructuredOutputSupport:async()=>{}}};
const {runMission,MissionRunError}=load('../lib/mission-agent.ts');
test('mission researches before reporting and only returns provider sources; empty search never fabricates a report',async()=>{
 calls=[];empty=false;const result=await runMission(missions[0],{temat:'ceramika'},new AbortController().signal);
 assert.equal(calls.length,2);assert.ok(calls[0].tools.webSearch);assert.equal(calls[1].tools,undefined);
 assert.match(calls[1].prompt,/Notatki ze źródła/);assert.deepEqual(result.sources,[{title:'Prawdziwy wynik',url:'https://example.org/returned'}]);
 assert.equal(result.steps,2);
 calls=[];empty=true;const missing=await runMission(missions[0],{temat:'ceramika'},new AbortController().signal);
 assert.equal(calls.length,1);assert.equal(missing.status,'empty');assert.deepEqual(missing.sources,[]);
});
test('step limit produces an explicit Polish message instead of an invented report',async()=>{
 limited=true;calls=[];
 try { await assert.rejects(()=>runMission(missions[0],{temat:'test'},new AbortController().signal),/limicie kroków/);assert.equal(calls.length,1); }
 finally { limited=false; }
});
const Module=load('module'),resolve=Module._resolveFilename;
Module._resolveFilename=function(name,...args){return resolve.call(this,name.startsWith('@/')?path.join(root,name.slice(2)):name,...args)};
let logged=false,runs=0,failRun=true;
load.cache[path.join(root,'lib/auth.ts')]={exports:{authenticated:async()=>logged,sameOrigin:r=>r.headers.get('origin')===new URL(r.url).origin}};
load.cache[path.join(root,'lib/mission-agent.ts')]={exports:{MissionRunError,runMission:async()=>{runs++;if(!failRun)return {status:'empty',message:'Brak wyników',sources:[],steps:1};throw new Error("private provider details")}}};
const {POST}=load('../app/api/misje/route.ts');
test('mission endpoint returns 401 before parsing or model; invalid input never runs a mission',async()=>{
 assert.equal((await POST(new Request('https://chat.test/api/misje',{method:'POST',body:'bad json'}))).status,401);
 logged=true;assert.equal((await POST(new Request('https://chat.test/api/misje',{method:'POST'}))).status,403);
 const r=await POST(new Request('https://chat.test/api/misje',{method:'POST',headers:{origin:'https://chat.test'},body:JSON.stringify({missionId:'raport',values:{temat:'x'.repeat(201)}})}));assert.equal(r.status,400);assert.equal(runs,0);
});

test('failed mission returns a readable error without provider details',async()=>{
 logged=true;
 const response=await POST(new Request('https://chat.test/api/misje',{method:'POST',headers:{origin:'https://chat.test'},body:JSON.stringify({missionId:'raport',values:{temat:'ceramika'}})}));
 assert.equal(response.status,503);const message=await response.text();assert.match(message,/Spróbuj ponownie/);assert.ok(!message.includes('private provider'));
});

const {comparisonCriteria,validateComparison}=load('../lib/missions.ts');
test('comparison accepts 2–5 distinct criteria and all three company fields',()=>{
 assert.deepEqual(comparisonCriteria('cena, funkcje'),['cena','funkcje']);
 for(const value of ['cena','cena,','cena, Cena','a,b,c,d,e,f'])assert.throws(()=>comparisonCriteria(value));
 assert.equal(missionInput({missionId:'porownanie',values:{firma1:'A',firma2:'B',firma3:'C',kryteria:'cena, funkcje'}}).mission.output,'comparison');
 assert.throws(()=>missionInput({missionId:'porownanie',values:{firma1:'A',firma2:'B',kryteria:'cena, funkcje'}}));
});
test('comparison enforces identical rows, per-company sources and literal brak danych instead of invented zero',()=>{
 const companies=['A','B','C'],criteria=['cena','funkcje'];
 const research=companies.map((company,index)=>({company,notes:'Notes',sources:index===0?[{id:'C1S1',title:'Official A',url:'https://example.org/a'}]:[]}));
 const output={rows:criteria.map(criterion=>({criterion,cells:[{value:'Bezpłatny plan',sourceIds:['C1S1']},{value:'0',sourceIds:[]},{value:'Fikcyjna cecha',sourceIds:['C1S1']}]})),recommendation:{condition:null,evidence:[],companyIndex:1,justification:'Firma B ma najlepsze dane.'}};
 const result=validateComparison(output,companies,criteria,research);
 assert.equal(result.rows[0].cells[1].value,'brak danych');assert.equal(result.rows[0].cells[2].value,'brak danych');
 assert.equal(result.recommendation.companyIndex,null);assert.deepEqual(result.sources,research[0].sources);
 assert.throws(()=>validateComparison({...output,rows:[output.rows[0],output.rows[0]]},companies,criteria,research));
 const empty=validateComparison({...output,recommendation:{condition:null,evidence:[],companyIndex:null,justification:'Firma A wygrywa.'}},companies,criteria,research.map(item=>({...item,sources:[]})));
 assert.equal(empty.recommendation.companyIndex,null);assert.match(empty.recommendation.justification,/Nie ma podstaw/);
});

test('fact citations must refer to returned sources and the gaps section is mandatory',()=>{
 assert.throws(()=>validateMissionReport({...report,fakty:report.fakty.map(fact=>({...fact,sourceNumbers:[2]}))},1),/źródła/);
 const missing={...report};delete missing.braki;assert.throws(()=>validateMissionReport(missing,1));
});
test('recommendation needs table evidence, a condition and adequate coverage',()=>{
 const companies=['A','B','C'],criteria=['cena','funkcje'];
 const research=companies.map((company,i)=>({company,notes:'',sources:[{id:`C${i+1}S1`,title:company,url:`https://example.org/${i}`}]}));
 const rows=criteria.map(criterion=>({criterion,cells:companies.map((_,i)=>({value:`wartość ${i}`,sourceIds:[`C${i+1}S1`]}))}));
 const recommendation={companyIndex:0,condition:'cenie',justification:'Firma A najlepiej odpowiada kryterium ceny.',evidence:[{criterion:'cena',winnerValue:'wartość 0',alternativeCompanyIndex:1,alternativeValue:'wartość 1'}]};
 const valid=validateComparison({rows,recommendation},companies,criteria,research);assert.equal(valid.recommendation.companyIndex,0);
 const sparse=validateComparison({rows:rows.map(row=>({...row,cells:row.cells.map((cell,i)=>i===0?cell:{value:null,sourceIds:[]})})),recommendation},companies,criteria,research);
 assert.equal(sparse.recommendation.companyIndex,null);assert.match(sparse.recommendation.justification,/Nie ma podstaw/);
 const forged=validateComparison({rows,recommendation:{...recommendation,evidence:[{...recommendation.evidence[0],winnerValue:'zmyślona zaleta'}]}},companies,criteria,research);
 assert.equal(forged.recommendation.companyIndex,null);
});
test('completion time is supplied by the server for empty results too',async()=>{
 logged=true;failRun=false;
 const response=await POST(new Request('https://chat.test/api/misje',{method:'POST',headers:{origin:'https://chat.test'},body:JSON.stringify({missionId:'raport',values:{temat:'test'}})}));
 assert.equal(response.status,200);const data=await response.json();assert.ok(Number.isFinite(Date.parse(data.completedAt)));
 failRun=true;
});

test('meeting notes use a single model call without tools and require owner and deadline fields',async()=>{
 const mission=missions.find(m=>m.id==='notatki');
 const input=missionInput({missionId:'notatki',values:{notatki:'Weź krzesełko na spotkanie. Ike do wyjaśnienia.'}});
 calls=[];const result=await runMission(mission,input.values,new AbortController().signal);
 assert.equal(calls.length,1);assert.equal(calls[0].tools,undefined);assert.equal(result.status,'notes');
 assert.equal(result.notes.zadania[0].doKiedy,'brak danych — brak terminu');assert.deepEqual(result.sources,[]);
 const {notesOutputSchema}=load('../lib/missions.ts');assert.equal(notesOutputSchema.safeParse({ustalenia:[],zadania:[{co:'Zadanie'}],pytania:[]}).success,false);
});

test('notes reject empty and short input before the model, and ask for relevant input',async()=>{
 const {notesInputIssue}=load('../lib/missions.ts');assert.ok(notesInputIssue(''));assert.ok(notesInputIssue('Ike'));assert.equal(notesInputIssue('Faktury Miśka, krzesełko weź, czynsz do sprawdzenia.'),null);
 const mission=missions.find(m=>m.id==='notatki');calls=[];
 assert.equal((await runMission(mission,{notatki:''},new AbortController().signal)).status,'needs_input');assert.equal(calls.length,0);
 const result=await runMission(mission,{notatki:'Opowiedz mi o pogodzie na najbliższy weekend.'},new AbortController().signal);
 assert.equal(result.status,'needs_input');assert.match(result.message,/Wklej notatki/);assert.equal(calls[0].tools,undefined);
});
