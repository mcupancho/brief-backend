const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createHandler, editorial } = require("../netlify/functions/brief.js");
const { dayOf, mergeHistory, clusterArticles, edition } = editorial;
const now = Date.parse("2026-12-23T23:00:00Z");
const feeds = require("../feeds.json");
const item = (id, feed, date, title, url) => ({
  id, title, source: feed.name, category: feed.category,
  url: url || "https://example.com/" + id, publishedAt: date || "",
  imageUrl: null, summary: "", sourceWeight: feed.weight, firstSeen: now
});
const story = (id, feed, hoursAgo, title, domain) =>
  item(id, feed, new Date(now-hoursAgo*3600000).toISOString(), title, "https://" + domain + "/" + id);
const football = feeds[0], motorsport = feeds[1], racing = feeds[3], argentina = feeds[9], local = feeds[11], science = feeds[14];
const headlines = {
  morning: "Inundaciones cierran rutas nacionales y autoridades anuncian evacuaciones",
  evening: "Nuevas mediciones revelan propiedades inesperadas del material"
};
test("Argentina's day boundary is 03:00 UTC", () => {
  assert.equal(dayOf(Date.parse("2026-12-23T02:59:00Z")), "2026-12-22");
  assert.equal(dayOf(Date.parse("2026-12-23T03:00:00Z")), "2026-12-23");
});
test("morning headline remains after it disappears from a feed; yesterday excluded from Hoy", () => {
  const a = story("a", argentina, 12, headlines.morning, "noticiasargentinas.com");
  const b = story("b", local, 11, headlines.morning + " preventivas", "quepasaweb.com.ar");
  const c = story("c", science, 0.2, headlines.evening, "phys.org");
  const yesterday = story("d", argentina, 25, "Noticia anterior a la jornada", "noticiasargentinas.com");
  const unknown = item("unknown", science, "", "Artículo sin fecha", "https://phys.org/unknown");
  const h = mergeHistory([a,b,yesterday,unknown],[c],now);
  const today = edition(h,now,"today",15);
  assert.equal(today.items.length,2);
  assert.equal(today.items[0].coverageCount,2);
  assert.ok(!today.items.some(x => x.id === "d" || x.id === "unknown"));
  assert.equal(edition(h,now,"latest",10).items[0].id,"c");
  assert.equal(edition(h,now,"ranked",30).items[0].coverageCount,2);
  assert.ok(!("sourceWeight" in today.items[0]));
  assert.ok(!("memberIds" in today.items[0]));
});
test("same-domain articles and aggregator do not create independent corroboration", () => {
  const a = story("a",motorsport,2,"Formula championship announces major calendar changes for season","autosport.com");
  const b = story("b",feeds[5],1,a.title,"motorsport.com");
  const c = story("c",football,0.5,a.title,"news.google.com");
  const d = story("d",motorsport,0.4,a.title,"autosport.com");
  const g = clusterArticles([a,b,c,d],now);
  assert.equal(g.length,1);
  assert.equal(g[0].coverageCount,1);
  assert.equal(g[0].memberIds.length,4);
});
test("canonical URL dedup, preservation and bounded memory", () => {
  const a = story("a",argentina,2,headlines.morning,"noticiasargentinas.com");
  a.summary="guardado"; a.imageUrl="https://example.com/a.jpg";
  const b={ ...a,url:a.url+"?utm_source=test#section",summary:"",imageUrl:null };
  const old=story("old",science,49,"Ancient news past retention","phys.org");
  const h=mergeHistory([a,old],[b],now);
  assert.equal(h.length,1);
  assert.equal(h[0].summary,"guardado");
  assert.equal(h[0].imageUrl,a.imageUrl);
});
test("soft diversity prevents sports from crowding out other topics", () => {
  const sport=Array.from({length:20},(_,i)=>story("s"+i,racing,0.2,"Piloto equipo campeonato noticia "+String(i).padStart(3,"0")+" palabra"+i,"gpfans.com"));
  // Avoid similarity collapsing synthetic sports titles.
  sport.forEach((s,i)=>s.title=["competicion","monoplaza","circuito","neumaticos","clasificacion","deportista","escuderia","entrenamiento","carrera","pruebas","ingenieros","parrilla","bandera","estrategia","motor","aerodinamica","turismo","campeon","pitlane","suspension"][i]+" detalle"+i+" unico"+i);
  const a=story("a",argentina,3,headlines.morning,"noticiasargentinas.com");
  const b=story("b",science,4,headlines.evening,"phys.org");
  const results=edition([...sport,a,b],now,"today",15).items;
  assert.equal(results.length,15);
  assert.ok(results.slice(0,5).some(x=>x.id==="a"));
  assert.ok(results.slice(0,5).some(x=>x.id==="b"));
});
function memoryStore() {
  let data=null, version=0;
  return {
    async getWithMetadata() { return data === null ? null : {data:structuredClone(data),etag:String(version)}; },
    async setJSON(key,next,opts) {
      if ((opts.onlyIfNew && data !== null) || (opts.onlyIfMatch && opts.onlyIfMatch !== String(version))) return {modified:false};
      data=structuredClone(next); version++; return {modified:true};
    }
  };
}
test("legacy client, cooldown, persistence across handlers and transient outage", async () => {
  const store=memoryStore();
  let clock=now-12*3600000, polls=0, failed=false;
  const a=story("a",argentina,12,headlines.morning,"noticiasargentinas.com");
  const b=story("b",science,0.2,headlines.evening,"phys.org");
  const run=()=>createHandler({openStore:async()=>store,clock:()=>clock,load:async f=>{
    polls++;
    return {ok:!failed,items:failed?[]:f===argentina&&clock<now?[a]:f===science&&clock===now?[b]:[]};
  }});
  const get=async (h,q={}) => JSON.parse((await h({queryStringParameters:q})).body);
  const first=await get(run(),{limit:"30"});
  assert.equal(first.items[0].id,"a");
  assert.equal(first.archive,"persistent");
  assert.equal(polls,16);
  await get(run(),{mode:"today"});
  assert.equal(polls,16);
  clock=now;
  const result=await get(run(),{mode:"today"});
  assert.equal(result.items.length,2);
  assert.equal(polls,32);
  const latest=await get(run(),{mode:"latest",limit:"1",offset:"1"});
  assert.equal(latest.items[0].id,"a");
  clock+=31*60000; failed=true;
  const stale=await get(run());
  assert.equal(stale.items.length,2);
  assert.equal(stale.stale,true);
  assert.equal(stale.generatedAt,result.generatedAt);
});
test("storage fault still returns live news and total outage returns non-2xx", async () => {
  const a=story("a",argentina,2,headlines.morning,"noticiasargentinas.com");
  const handler=createHandler({openStore:async()=>{throw Error("offline")},clock:()=>now,
    load:async f=>({ok:true,items:f===argentina?[a]:[]})});
  const res=await handler();
  assert.equal(res.statusCode,200);
  assert.equal(JSON.parse(res.body).archive,"unavailable");
  const broken=createHandler({openStore:async()=>memoryStore(),clock:()=>now,load:async()=>({ok:false,items:[]})});
  assert.equal((await broken()).statusCode,503);
  assert.equal((await broken({httpMethod:"OPTIONS"})).statusCode,204);
  assert.equal((await broken({httpMethod:"POST"})).statusCode,405);
});
test("RSS parser integration with representative XML; preserves bilingual titles and images", async () => {
  const oldFetch = global.fetch;
  global.fetch = async () => new Response(`<?xml version="1.0"?>
    <rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/"><channel>
    <title>Fixture</title><link>https://example.com/</link><description>Fixture</description>
    <item><title>El día de hoy &amp; news</title><link>https://example.com/story</link>
    <pubDate>Wed, 23 Dec 2026 15:00:00 GMT</pubDate><description>Noticia de prueba</description>
    <media:thumbnail url="https://example.com/image.jpg"/></item>
    </channel></rss>`);
  try {
    const result = await editorial.fetchFeed(argentina,now);
    assert.ok(result.ok);
    assert.equal(result.items.length,1);
    assert.equal(result.items[0].title,"El día de hoy & news");
    assert.equal(result.items[0].publishedAt,"2026-12-23T15:00:00.000Z");
    assert.equal(result.items[0].imageUrl,"https://example.com/image.jpg");
  } finally { global.fetch = oldFetch; }
});
test("concurrent updates merge both sets of articles instead of overwriting", async () => {
  const store = memoryStore();
  const a = story("a",argentina,3,headlines.morning,"noticiasargentinas.com");
  const b = story("b",science,2,headlines.evening,"phys.org");
  const create = (item, target) => createHandler({openStore:async()=>store,clock:()=>now,
    load:async f=>({ok:true,items:f===target?[item]:[]})});
  await Promise.all([create(a,argentina)(),create(b,science)()]);
  const saved=await store.getWithMetadata();
  assert.equal(saved.data.items.length,2);
});
test("native Request/Response adapter preserves URL parameters, status and CORS", async () => {
  const {toFetchHandler}=require("../netlify/functions/brief.js");
  const a=story("a",argentina,3,headlines.morning,"noticiasargentinas.com");
  const handler=toFetchHandler(createHandler({openStore:async()=>memoryStore(),clock:()=>now,
    load:async f=>({ok:true,items:f===argentina?[a]:[]})}));
  const res=await handler(new Request("https://test.invalid/.netlify/functions/brief?mode=today&limit=15"));
  assert.equal(res.status,200);
  assert.equal(res.headers.get("access-control-allow-origin"),"*");
  assert.equal((await res.json()).items[0].id,"a");
  const cors=await handler(new Request("https://test.invalid/.netlify/functions/brief",{method:"OPTIONS"}));
  assert.equal(cors.status,204);
});
