const {test}=require("node:test");
const assert=require("node:assert/strict");
const {createConfigHandler}=require("../netlify/functions/config.js");
const {createHandler,editorial}=require("../netlify/functions/brief.js");
const {defaultConfig,validateConfig,activeFeeds,discover,CONFIG_KEY}=require("../netlify/lib/configuration.js");
const {publicUrl,publicIPv4}=require("../netlify/lib/network.js");
const token="local-test-only-abcdefghijklmnopqrstuvwxyz";
const now=Date.parse("2026-12-26T20:00:00Z");
function store(){
 const entries=new Map();
 return {async getWithMetadata(k){return entries.has(k)?structuredClone(entries.get(k)):null;},
 async setJSON(k,data,opts){const old=entries.get(k);if(opts?.onlyIfNew&&old||opts?.onlyIfMatch&&opts.onlyIfMatch!==old?.etag)return {modified:false};
 entries.set(k,{data:structuredClone(data),etag:String(Number(old?.etag||0)+1)});return {modified:true};}};
}
function request(method="GET",body,auth=true){
 return new Request("https://brief.example.org/config",{method,headers:auth?{authorization:"Bearer "+token}:{},...(body?{body:JSON.stringify(body)}:{})});
}
test("owner only, persistent config, revision conflicts, invalid operations",async()=>{
 const db=store(), h=createConfigHandler({storeFactory:async()=>db,secret:()=>token});
 assert.equal((await h(request("GET",null,false))).status,401);
 const c=(await (await h(request())).json()).config;
 assert.equal(c.sources.length,37);
 c.categories[0].name="Argentina";
 c.sources[0].enabled=false;
 c.sources.push({id:"new",categoryId:"arg",name:"Test",website:"https://example.org/",url:"https://bad.org/",kind:"search",enabled:true});
 const res=await h(request("PUT",c));assert.equal(res.status,200);
 const saved=(await res.json()).config;assert.equal(saved.revision,1);assert.equal(saved.sources[0].enabled,false);
 assert.match(saved.sources.at(-1).url,/site%3Aexample.org/);
 assert.equal((await h(request("PUT",c))).status,409);
 const invalid={...saved,categories:[...saved.categories,saved.categories[0]]};
 assert.equal((await h(request("PUT",invalid))).status,400);
 assert.equal((await (await h(request())).json()).config.categories[0].name,"Argentina");
});
test("restricted scopes distinguish Infobae Argentine and world sections",()=>{
 const c=defaultConfig(),ar=c.sources.find(s=>s.id==="infobae-ar"),world=c.sources.find(s=>s.id==="infobae-world");
 const article=(path,title)=>({url:"https://www.infobae.com"+path,title,summary:""});
 assert.equal(editorial.matchesScope(ar,article("/politica/a","Política nacional")),true);
 assert.equal(editorial.matchesScope(ar,article("/america/mundo/a","Rusia")),false);
 assert.equal(editorial.matchesScope(ar,article("/economia/a","Mercado de China")),false);
 assert.equal(editorial.matchesScope(ar,article("/economia/a","Inflación en Argentina")),true);
 assert.equal(editorial.matchesScope(world,article("/america/mundo/a","Rusia")),true);
 assert.equal(editorial.matchesScope(world,article("/politica/a","Política argentina")),false);
});
test("public URL and IP checks reject internal destinations",()=>{
 for(const url of ["http://example.org","https://localhost","https://127.0.0.1","https://[::1]","https://a.internal","https://user:pass@example.org","https://example.org:444"])assert.throws(()=>publicUrl(url));
 for(const ip of ["127.0.0.1","10.0.0.5","169.254.169.254","192.168.1.1","172.20.8.9","100.64.0.1","::1"])assert.equal(publicIPv4(ip),false);
 assert.equal(publicIPv4("8.8.8.8"),true);
});
test("discovery validates RSS before accepting and preserves direct supplied URL",async()=>{
 const fixture='<rss version="2.0"><channel><title>Test News</title><link>https://example.org</link><item><title>First story</title><link>https://example.org/a</link></item></channel></rss>';
 const result=await discover("https://example.org/feed/","en",async url=>({text:url.endsWith("/feed/")?fixture:""}));
 assert.equal(result.kind,"rss");assert.equal(result.name,"Test News");
 assert.equal(result.url,"https://example.org/feed/");
});
test("config controls polling, archived results, widget, priorities, radar and category pagination",async()=>{
 const db=store(), c=defaultConfig(); c.sources=c.sources.filter(s=>["na","bbcworld","nasa"].includes(s.id));c.radarEnabled=true;
 await db.setJSON(CONFIG_KEY,c,{onlyIfNew:true});
 let polls=[], t=now, radar=0;
 const h=createHandler({openStore:async()=>db,clock:()=>t,secret:()=>token,load:async f=>{
 polls.push(f.id);return {ok:true,items:[{id:f.id,sourceId:f.id,feed:f.name,source:f.name,categoryId:f.categoryId,category:f.category,title:"Unique story about "+({na:"Argentina government",bbcworld:"international negotiations",nasa:"astronomical discovery"}[f.id]),summary:"",url:({na:"https://noticiasargentinas.com/politica/a",bbcworld:"https://www.bbc.com/news/a",nasa:"https://www.nasa.gov/a"}[f.id]),publishedAt:new Date(now-3600000).toISOString(),firstSeen:now,sourceWeight:1}]};
 },radarLoad:async()=>{radar++;return {ok:true,items:[{id:"trend",title:"Trending test",url:"https://trends.google.com/trends/",publishedAt:new Date(now).toISOString()}]};}});
 const get=async(q={})=>JSON.parse((await h({queryStringParameters:{mode:"today",...q}})).body);
 const initial=await get();assert.equal(initial.items.length,3);assert.equal(initial.radarItems.length,1);assert.equal(polls.length,3);assert.equal(radar,1);
 const changed=structuredClone(c);
 changed.sources.find(s=>s.id==="na").enabled=false;
 changed.categories.find(s=>s.id==="space").widget=false;
 changed.categories.find(s=>s.id==="world").priority="category";
 changed.categories.find(s=>s.id==="space").name="Espacio";
 changed.radarEnabled=false;
 await db.setJSON(CONFIG_KEY,validateConfig(changed,c),{});
 const next=await get();assert.equal(polls.length,3);assert.equal(next.items.length,1);assert.equal(next.items[0].category,"Espacio");
 assert.deepEqual(next.widgetItems.map(x=>x.id),["bbcworld"]);assert.equal(next.radarItems.length,0);
 const page=await get({mode:"latest",categoryId:"world"});assert.deepEqual(page.items.map(x=>x.id),["bbcworld"]);
 t+=31*60000;await get();assert.deepEqual(polls.slice(3),["bbcworld","nasa"]);assert.equal(radar,1);
});
