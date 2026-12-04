import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
const load=createRequire(import.meta.url), root=path.resolve(import.meta.dirname,'..');
load.cache[load.resolve('server-only')]={exports:{}};
load.extensions['.ts']=(mod,file)=>mod._compile(ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText,file);

const {parseBriefingNews}=load('../lib/briefing-news.ts');
test('RSS keeps only fresh valid articles, sorts newest first and decodes entities',()=>{
 const item=(title,date)=>`<item><title>${title}</title><source>Serwis</source><pubDate>${date}</pubDate><link>https://news.google.com/${title}</link></item>`;
 const xml='<rss><channel>'+item('Starszy','20 Nov 2026 10:00:00 GMT')+item('Nowy','01 Dec 2026 09:00:00 GMT')+item('Test&amp;','30 Nov 2026 09:00:00 GMT')+'</channel></rss>';
 const result=parseBriefingNews(xml,new Date('2026-12-01T10:00:00Z'));assert.equal(result.length,2);assert.equal(result[0].title,'Nowy');assert.equal(result[1].title,'Test&');
 assert.deepEqual(parseBriefingNews('<rss><channel></channel></rss>'),[]);
 assert.throws(()=>parseBriefingNews('<!DOCTYPE rss><rss/>'));
});
const Module=load('module'),resolve=Module._resolveFilename;
Module._resolveFilename=function(name,...args){return resolve.call(this,name.startsWith('@/')?path.join(root,name.slice(2)):name,...args)};
let calls=0;const triggers=[];
class BriefingError extends Error {}
load.cache[path.join(root,'lib/morning-briefing.ts')]={exports:{BriefingError,createMorningBriefing:async(trigger)=>{triggers.push(trigger);calls++;return {content:'Briefing'}}}};
const {GET}=load('../app/api/cron/morning/route.ts');
test('cron requires exact bearer secret before any work and successful calls are never cached',async()=>{
 delete process.env.CRON_SECRET;assert.equal((await GET(new Request('https://app.test/api/cron/morning'))).status,401);
 process.env.CRON_SECRET='test-only-secret';
 for(const authorization of ['', 'Bearer wrong', 'test-only-secret'])assert.equal((await GET(new Request('https://app.test/api/cron/morning',{headers:{authorization}}))).status,401);
 assert.equal(calls,0);
 const request=()=>new Request('https://app.test/api/cron/morning',{headers:{authorization:'Bearer test-only-secret'}});
 for(let i=0;i<2;i++){const response=await GET(request());assert.equal(response.status,200);assert.match(response.headers.get('cache-control'),/no-store/);}
 assert.equal(calls,2);delete process.env.CRON_SECRET;
});

test('cron schedule header selects cron, ordinary secret-authorized calls select manual',async()=>{
 process.env.CRON_SECRET='test-only-secret';
 for(const scheduled of [false,true]) await GET(new Request('https://app.test/api/cron/morning',{headers:{authorization:'Bearer test-only-secret',...(scheduled?{'x-vercel-cron-schedule':'0 5 * * *'}:{})}}));
 assert.deepEqual(triggers.slice(-2),['ręcznie','cron']);delete process.env.CRON_SECRET;
});
