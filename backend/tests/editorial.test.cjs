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
const legacyCategories = [...new Set(feeds.map(f=>f.category))].map((name,i)=>({id:"cat"+i,name,priority:"normal",widget:true}));
const legacyConfig={revision:0,radarEnabled:false,categories:legacyCategories,sources:feeds.map((f,i)=>({...f,id:"source"+i,enabled:true,categoryId:legacyCategories.find(c=>c.name===f.category).id}))};
const oldHandler = args => createHandler({...args,readConfig:async()=>legacyConfig,secret:()=>undefined});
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
  const run=()=>oldHandler({openStore:async()=>store,clock:()=>clock,load:async f=>{
    polls++;
    return {ok:!failed,items:failed?[]:f.name===argentina.name&&clock<now?[a]:f.name===science.name&&clock===now?[b]:[]};
  }});
  const get=async (h,q={}) => JSON.parse((await h({queryStringParameters:q})).body);
  const first=await get(run(),{limit:"30"});
  assert.equal(first.items[0].id,"a");
  assert.equal(first.archive,"persistent");
  assert.equal(polls,feeds.length);
  await get(run(),{mode:"today"});
  assert.equal(polls,feeds.length);
  clock=now;
  const result=await get(run(),{mode:"today"});
  assert.equal(result.items.length,2);
  assert.equal(polls,2*feeds.length);
  const latest=await get(run(),{mode:"latest",limit:"1",offset:"1"});
  assert.equal(latest.items[0].id,"a");
  clock+=31*60000; failed=true;
  const stale=await get(run());
  assert.equal(stale.items.length,2);
  assert.equal(stale.stale,true);
  assert.equal(stale.generatedAt,result.generatedAt);
});
test("storage fault and total outage return non-2xx", async () => {
  const a=story("a",argentina,2,headlines.morning,"noticiasargentinas.com");
  const handler=oldHandler({openStore:async()=>{throw Error("offline")},clock:()=>now,
    load:async f=>({ok:true,items:f.name===argentina.name?[a]:[]})});
  const res=await handler();
  assert.equal(res.statusCode,503);
  const broken=oldHandler({openStore:async()=>memoryStore(),clock:()=>now,load:async()=>({ok:false,items:[]})});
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
  const create = (item, target) => oldHandler({openStore:async()=>store,clock:()=>now,
    load:async f=>({ok:true,items:f.name===target.name?[item]:[]})});
  await Promise.all([create(a,argentina)(),create(b,science)()]);
  const saved=await store.getWithMetadata();
  assert.equal(saved.data.items.length,2);
});
test("native Request/Response adapter preserves URL parameters, status and CORS", async () => {
  const {toFetchHandler}=require("../netlify/functions/brief.js");
  const a=story("a",argentina,3,headlines.morning,"noticiasargentinas.com");
  const handler=toFetchHandler(oldHandler({openStore:async()=>memoryStore(),clock:()=>now,
    load:async f=>({ok:true,items:f.name===argentina.name?[a]:[]})}));
  const res=await handler(new Request("https://test.invalid/.netlify/functions/brief?mode=today&limit=15"));
  assert.equal(res.status,200);
  assert.equal(res.headers.get("access-control-allow-origin"),"*");
  assert.equal((await res.json()).items[0].id,"a");
  const cors=await handler(new Request("https://test.invalid/.netlify/functions/brief",{method:"OPTIONS"}));
  assert.equal(cors.status,204);
});

test("generalist article sections fix archived Argentina mislabels without discarding articles", () => {
  const a = story("a", argentina, 3, "Noticia sobre Rusia", "noticiasargentinas.com/internacionales");
  const b = story("b", argentina, 2, "Noticia sobre Crimea", "noticiasargentinas.com/internacionales");
  const c = story("c", argentina, 1, "Medida del Gobierno argentino", "noticiasargentinas.com/politica");
  const d = story("d", argentina, 1, "Una noticia de sección desconocida", "noticiasargentinas.com/otros");
  for (const x of [a,b,c,d]) x.category="Argentina";
  const result=mergeHistory([a,b,c,d],[],now);
  assert.equal(result.find(x=>x.id==="a").category,"Internacional");
  assert.equal(result.find(x=>x.id==="b").category,"Internacional");
  assert.equal(result.find(x=>x.id==="c").category,"Argentina");
  assert.equal(result.find(x=>x.id==="d").category,"Actualidad");
});
test("news sitemap retrieves direct URLs, dates, titles and images; ignores non-news and wrong hosts", async () => {
  const f=feeds.find(x=>x.name==="La Nación");
  const row=(path,title,time)=>`<url><loc>${path}</loc><news:news><news:publication_date>${time}</news:publication_date><news:title>${title}</news:title></news:news><image:image><image:loc>https://example.com/photo.jpg</image:loc></image:image></url>`;
  const xml=`<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:news="http://www.google.com/schemas/sitemap-news/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
  ${row("https://www.lanacion.com.ar/el-mundo/a","Noticias internacionales","2026-12-23T22:00:00Z")}
  ${row("https://www.lanacion.com.ar/politica/b","Noticias nacionales","2026-12-23T21:00:00Z")}
  ${row("https://www.lanacion.com.ar/horoscopo/z","Ruido","2026-12-23T22:00:00Z")}
  ${row("https://other.invalid/politica/z","Otro host","2026-12-23T22:00:00Z")}
  ${row("https://www.lanacion.com.ar/politica/old","Fecha antigua","2026-12-20T22:00:00Z")}
  </urlset>`;
  const items=await editorial.parseSitemap(f,xml,now);
  assert.deepEqual(items.map(x=>x.category),["Internacional","Argentina"]);
  assert.equal(items[0].source,"La Nación");
  assert.equal(items[0].imageUrl,"https://example.com/photo.jpg");
  assert.equal(items[0].summary,"");
});
test("Google search displays actual publisher, no invented summary, prefers same-title direct link",async()=>{
  const f=feeds.find(x=>x.name==="Google News – Internacional");
  const direct=feeds.find(x=>x.name==="La Nación");
  const old=global.fetch;
  global.fetch=async()=>new Response(`<rss version="2.0"><channel><title>Google News</title>
    <item><title>Noticia internacional de prueba - La Nación</title><link>https://news.google.com/rss/articles/abc</link><pubDate>Wed, 23 Dec 2026 22:30:00 GMT</pubDate>
    <source url="https://www.lanacion.com.ar/">La Nación</source><description>Otro título</description></item>
    </channel></rss>`);
  try {
    const res=await editorial.fetchFeed(f,now);
    const x=res.items[0];
    assert.equal(x.source,"La Nación");
    assert.equal(x.sourceDomain,"lanacion.com.ar");
    assert.equal(x.title,"Noticia internacional de prueba");
    assert.equal(x.feed,f.name);
    assert.equal(x.summary,"");
    const a=story("a",direct,1,x.title,"www.lanacion.com.ar/el-mundo");
    const h=mergeHistory([], [x,a],now);
    assert.deepEqual(h.map(v=>v.id),["a"]);
    const publicItems=edition(mergeHistory([], [x],now),now,"today",15).items;
    assert.equal(publicItems[0].feed,f.name);
    assert.ok(!("sourceDomain" in publicItems[0]));
    assert.equal(publicItems[0].coverageCount,0);
  } finally {global.fetch=old;}
});
test("manual consultation refreshes after 5 min, automatic stays at 30 min, and manual HTTP is not cached",async()=>{
  const store=memoryStore();
  let t=now, polls=0;
  const a=story("a",argentina,1,"Noticia nacional","noticiasargentinas.com/politica");
  const h=oldHandler({openStore:async()=>store,clock:()=>t,load:async f=>{
    polls++; return {ok:true,items:f.name===argentina.name?[a]:[]};
  }});
  const get=async(q={})=>h({queryStringParameters:q});
  const first=await get();
  t+=4*60000;
  const early=await get({mode:"today",refresh:"1"});
  assert.equal(early.headers["Cache-Control"],"no-store");
  assert.equal(polls,feeds.length);
  assert.equal(JSON.parse(early.body).generatedAt,JSON.parse(first.body).generatedAt);
  t+=2*60000;
  await get({mode:"today"});
  assert.equal(polls,feeds.length);
  const forced=await get({mode:"today",refresh:"1"});
  assert.equal(polls,2*feeds.length);
  assert.notEqual(JSON.parse(forced.body).generatedAt,JSON.parse(first.body).generatedAt);
  await get({mode:"today",refresh:"1"});
  assert.equal(polls,2*feeds.length);
});
