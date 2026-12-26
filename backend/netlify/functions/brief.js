import FEEDS from "../../feeds.json" with { type: "json" };
import Parser from "rss-parser";
import xml2js from "xml2js";
import { safeGet, sameSite } from "../lib/network.js";
import { getConfig, activeFeeds, signature, openStore, SNAPSHOT_KEY, authorized, tokenConfigured, defaultConfig, configEntry } from "../lib/configuration.js";
const HOUR = 3600000;
const RETENTION = 48 * HOUR;
const CACHE = 30 * 60000;
const MANUAL_CACHE = 5 * 60000;
const KEY = SNAPSHOT_KEY;
const COLLECTOR_VERSION = 3;
const MAX_HISTORY = 2500;
const TZ = "America/Argentina/Buenos_Aires";
const dayFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit"
});
const dayOf = ms => dayFormat.format(ms);
const timestamp = s => {
  const ms = Date.parse(s || "");
  return Number.isFinite(ms) ? ms : null;
};
const clean = s => String(s || "").replace(/<[^>]*>/g, " ")
  .replace(/&nbsp;|&#160;/gi, " ").replace(/&amp;/gi, "&")
  .replace(/\s+/g, " ").trim();
function httpUrl(raw) {
  try {
    const u = new URL(raw);
    return ["http:", "https:"].includes(u.protocol) ? u.href : "";
  } catch { return ""; }
}
function canonical(raw) {
  const u = new URL(raw);
  u.hash = "";
  for (const key of [...u.searchParams.keys()]) {
    if (/^(utm_.*|fbclid|gclid|mc_cid|mc_eid)$/i.test(key)) u.searchParams.delete(key);
  }
  u.searchParams.sort();
  return u.href;
}
const normalized = value => clean(value).toLowerCase().normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "");
const sectionMap = new Map(Object.entries({
  internacional: "Internacional", internacionales: "Internacional", mundo: "Internacional",
  "el-mundo": "Internacional", exterior: "Internacional", "estados-unidos": "Internacional", usa: "Internacional",
  argentina: "Argentina", politica: "Argentina", economia: "Argentina", sociedad: "Argentina",
  seguridad: "Argentina", policiales: "Argentina", cordoba: "Argentina", nea: "Argentina",
  "ambito-nacional": "Argentina", deportes: "Deportes", futbol: "Fútbol",
  automovilismo: "Automovilismo", "formula-1": "Automovilismo",
  ciencia: "Ciencia y tecnología", tecnologia: "Ciencia y tecnología",
  "ciencia-y-tecnologia": "Ciencia y tecnología", espacio: "Ciencia y espacio",
  espectaculos: "Cultura y espectáculos", entretenimiento: "Cultura y espectáculos",
  cultura: "Cultura y espectáculos", "arte-cultura": "Cultura y espectáculos", musica: "Música",
  finanzas: "Actualidad", negocios: "Actualidad", energia: "Actualidad"
}));
function categoryFor(feed, article) {
  if (feed.categoryId) return feed.category;
  if (!feed.generalist) return feed.category;
  let section = "";
  try { section = normalized(decodeURIComponent(new URL(article.url).pathname.split("/")[1] || "")); } catch {}
  // Explicit article section wins over the origin of the newspaper.
  if (sectionMap.has(section)) return sectionMap.get(section);
  for (const label of article.feedCategories || []) {
    const key = normalized(label).replace(/\s+/g, "-");
    if (sectionMap.has(key)) return sectionMap.get(key);
  }
  return "Actualidad";
}
function matchesScope(feed, article) {
  const host = new URL(article.url).hostname.replace(/^www\./,"");
  const isSearch = host === "news.google.com";
  if ((feed.domains || []).length) {
    const publisherHost = isSearch ? article.sourceDomain : host;
    if(!publisherHost || !feed.domains.some(d=>sameSite(publisherHost,d))) return false;
  }
  if(isSearch) return feed.kind === "search";
  const path = new URL(article.url).pathname.toLowerCase();
  const matches = prefix => path === prefix.replace(/\/$/,"") || path.startsWith(prefix.endsWith("/")?prefix:prefix+"/");
  if((feed.includePaths||[]).length&&!feed.includePaths.some(matches))return false;
  if((feed.excludePaths||[]).some(matches))return false;
  if((feed.requireLocalPaths||[]).some(matches)){
    const local=normalized(article.title+" "+article.summary+" "+path).replace(/[-_]/g," ");
    // Don't equate Spanish or the outlet's nationality with Argentine relevance.
    if(!/\b(argentin[ao]s?|amba|caba|buenos aires|mendoza|cordoba|rosario|santa fe|entre rios|chaco|misiones|formosa|neuquen|chubut|rio negro|santa cruz|tierra del fuego|salta|jujuy|tucuman|santiago del estero|san juan|san luis|la pampa|la rioja|catamarca|corrientes|la plata|mar del plata|comodoro rivadavia|villa gesell|milei|ansv|anses|ar ca|arca|afip|bcra|sarmiento|maradona|gobierno nacional|provincias|congreso nacional|casa rosada|subsidios a la luz|aguinaldo|inflacion argentina|dolar blue|instituto nacional de estadistica|indec)\b/.test(local))return false;
  }
  return true;
}
const identity=feed=>feed.legacyNames?.[0]||feed.name;
function decorate(feed,article){
  return {...article,sourceId:feed.id||article.sourceId,categoryId:feed.categoryId||article.categoryId,
    category:categoryFor(feed,article),feed:feed.name,
    source:feed.kind==="search"?article.source:feed.name,
    priority:feed.priority||"normal",widget:feed.widget!==false};
}
function publisherLabel(value) {
  return normalized(value).replace(/\.com(?:\.ar)?$/,"").replace(/[^a-z0-9]/g, "");
}
function titleKey(value) {
  return normalized(value).replace(/[^a-z0-9]+/g," ").trim();
}
function searchTitle(title, source) {
  const suffix = " - " + source;
  return source && title.endsWith(suffix) ? title.slice(0, -suffix.length).trim() : title;
}
function publisher(item) {
  // Aggregated search results do not prove independent corroboration.
  const host = new URL(item.url).hostname.replace(/^www\./, "");
  if (host === "news.google.com") return null;
  if (/(^|\.)autosport\.com$|(^|\.)motorsport\.com$/.test(host)) return "motorsport-network";
  return host;
}
const STOP = new Set(("the a an of to in on for from at with by as and is are was were it that this new how why what after before over will can its their says " +
  "el la los las de del en con por para un una unos unas y o es son fue fueron se su sus que como más mas al tras ante sobre desde hasta hoy nuevo nueva dice").split(" "));
function words(title) {
  return new Set(clean(title).toLowerCase().normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "").split(/[^a-z0-9]+/)
    .filter(w => w.length >= 3 && !STOP.has(w)));
}
function overlap(a, b) {
  let count = 0;
  for (const w of a) if (b.has(w)) count++;
  return { count, jaccard: count / (a.size + b.size - count || 1) };
}
function topic(category) {
  if (["Fútbol", "Deportes", "Automovilismo"].includes(category)) return "Deportes";
  if (category.startsWith("Ciencia")) return "Ciencia";
  return category;
}
const articleTime = x => timestamp(x.publishedAt) ?? 0;
const byTime = (a, b) => articleTime(b) - articleTime(a) || a.id.localeCompare(b.id);
function getImage(item) {
  const media = x => Array.isArray(x) ? x[0]?.$?.url : x?.$?.url;
  const html = String(item["content:encoded"] || item.content || item.summary || "");
  const candidates = [
    item.enclosure?.type?.startsWith("image/") ? item.enclosure.url : null,
    media(item["media:thumbnail"]), media(item["media:content"]),
    html.match(/<img[^>]+src=["']([^"']+)["']/i)?.[1]
  ];
  return candidates.map(httpUrl).find(Boolean) || null;
}
const validDate = (raw, now) => {
  const date = timestamp(raw);
  return date !== null && date <= now + 5 * 60000
    ? new Date(Math.min(date, now)).toISOString() : "";
};
const list = value => value == null ? [] : Array.isArray(value) ? value : [value];
const xmlText = value => typeof value === "string" ? value : value?._ || "";
async function parseSitemap(feed, xml, now) {
  if (/<!DOCTYPE/i.test(xml.replace(/<!\[CDATA\[[\s\S]*?\]\]>/g,""))) throw Error("Unsupported XML document");
  const parsed = await xml2js.parseStringPromise(xml, {
    explicitArray: false, trim: true, tagNameProcessors: [xml2js.processors.stripPrefix]
  });
  if (!parsed.urlset) throw Error("Not a news sitemap");
  const host = new URL(feed.url).hostname.replace(/^www\./,"");
  const entries = list(parsed.urlset.url).flatMap(row => {
    const news = row.news;
    const url = httpUrl(xmlText(row.loc));
    const title = clean(xmlText(news?.title)).slice(0, 500);
    const rawDate = xmlText(news?.publication_date);
    // Date-only values cannot establish an exact chronology; no fabricated timestamp.
    const publishedAt = /T/.test(rawDate) ? validDate(rawDate,now) : "";
    if (!url || !title || !publishedAt || now - timestamp(publishedAt) > RETENTION ||
      (!feed.categoryId && new URL(url).hostname.replace(/^www\./,"") !== host)) return [];
    const section = normalized(new URL(url).pathname.split("/")[1] || "");
    // Only editorial sections relevant to Brief; avoid horoscopes, games, recipes, listings etc.
    if (!feed.categoryId && (!sectionMap.has(section) || ["usa", "estados-unidos"].includes(section))) return [];
    const article = {
      id: Buffer.from(identity(feed) + "|" + canonical(url)).toString("base64url"),
      title, source: feed.name, feed: feed.name, url, publishedAt,
      imageUrl: httpUrl(xmlText(list(row.image)[0]?.loc)) || null,
      summary: "", sourceWeight: feed.weight, firstSeen: now
    };
    return matchesScope(feed,article) ? [decorate(feed,article)] : [];
  }).sort(byTime);
  const counts = new Map();
  return entries.filter(x => {
    const count = counts.get(x.category) || 0;
    if (count >= (feed.categoryId ? 25 : 10)) return false;
    counts.set(x.category,count + 1); return true;
  }).slice(0,25);
}
async function fetchFeed(feed, now, get = async (url,options) => {
  // Legacy helper tests inject global.fetch; production handler always injects safeGet.
  const res = await fetch(url, {signal: AbortSignal.timeout(6500)});
  if(!res.ok) throw Error("HTTP "+res.status);
  return {text:await res.text(),url};
}) {
  const parser = new Parser({customFields:{item:["media:content","media:thumbnail",["source","publisherInfo",{keepArray:true}]]}});
  async function single(url) {
    try {
      const {text:xml}=await get(url,{timeout:6500,maxBytes:4*1024*1024});
      if(Buffer.byteLength(xml)>4*1024*1024||/<!DOCTYPE/i.test(xml.replace(/<!\[CDATA\[[\s\S]*?\]\]>/g,"")))throw Error("XML inválido o demasiado grande");
      if(feed.kind==="sitemap")return {ok:true,items:await parseSitemap(feed,xml,now)};
      const parsed=await parser.parseString(xml);
      const sourceCounts=new Map();
      const items=(parsed.items||[]).slice(0,feed.kind==="search"?80:50).flatMap(item=>{
        const link=httpUrl(item.link||item.guid);
        const publisherInfo=list(item.publisherInfo)[0];
        const actualPublisher=feed.kind==="search"?clean(xmlText(publisherInfo)):"";
        const publisherURL=feed.kind==="search"?httpUrl(publisherInfo?.$?.url):"";
        const sourceDomain=publisherURL?new URL(publisherURL).hostname.replace(/^www\./,""):"";
        const title=searchTitle(clean(item.title),actualPublisher).slice(0,500);
        if(!link||!title)return [];
        const publishedAt=validDate(item.isoDate||item.pubDate,now);
        if(feed.kind==="search"){
          if(!publishedAt||now-timestamp(publishedAt)>RETENTION||/^(novedades|inicio|home|noticias|news|latest news)$/i.test(title))return [];
          const key=sourceDomain||publisherLabel(actualPublisher)||feed.name;
          const count=sourceCounts.get(key)||0;
          if(count>=(feed.categoryId?18:4))return [];
          sourceCounts.set(key,count+1);
        }
        const article={
          id:Buffer.from(identity(feed)+"|"+(item.guid||item.link||title)).toString("base64url"),
          title,source:actualPublisher||feed.name,feed:feed.name,sourceDomain,url:link,imageUrl:getImage(item),publishedAt,
          summary:feed.kind==="search"?"":clean(item.contentSnippet||item.summary||item.content).slice(0,420),
          feedCategories:Array.isArray(item.categories)?item.categories.filter(x=>typeof x==="string").slice(0,12):[],
          sourceWeight:feed.weight,firstSeen:now
        };
        return matchesScope(feed,article)?[decorate(feed,article)]:[];
      });
      return {ok:true,items:items.slice(0,feed.kind==="search"?18:35)};
    }catch(e){console.warn("Feed unavailable:",feed.name,e.message);return {ok:false,items:[]};}
  }
  const results=await Promise.all([feed.url,...(feed.extraUrls||[])].map(single));
  const items=[...new Map(results.flatMap(r=>r.items).map(x=>[canonical(x.url),x])).values()].sort(byTime).slice(0,35);
  return {ok:results.some(r=>r.ok),partial:results.some(r=>r.ok)&&results.some(r=>!r.ok),items};
}
async function fetchRadar(now,get=safeGet){
  try{
    const xml=(await get("https://trends.google.com/trending/rss?geo=AR",{timeout:6500,maxBytes:512*1024})).text;
    if(/<!DOCTYPE/i.test(xml.replace(/<!\[CDATA\[[\s\S]*?\]\]>/g,"")))throw Error("XML no permitido");
    const parser=new Parser({customFields:{item:["ht:approx_traffic"]}});
    const parsed=await parser.parseString(xml);
    const items=(parsed.items||[]).slice(0,10).flatMap(item=>{
      const title=clean(item.title).slice(0,180);if(!title)return [];
      const at=validDate(item.isoDate||item.pubDate,now);
      const url="https://trends.google.com/trends/explore?geo=AR&q="+encodeURIComponent(title);
      return [{id:Buffer.from("radar|"+title).toString("base64url"),title,source:"Google Trends · Argentina",category:"Radar",url,
        publishedAt:at,summary:clean(item["ht:approx_traffic"])?clean(item["ht:approx_traffic"])+" búsquedas estimadas":"Tema en tendencia",imageUrl:null}];
    });
    return {ok:true,items};
  }catch(e){console.warn("Radar unavailable:",e.message);return {ok:false,items:[]};}
}
function mergeHistory(old, incoming, now, feeds=FEEDS) {
  const map = new Map();
  const allowed = new Map(feeds.flatMap(f=>[f.id,f.name,...(f.legacyNames||[])].filter(Boolean).map(k=>[k,f])));
  for (const it of [...old, ...incoming]) {
    const feed = allowed.get(it.sourceId || it.feed || it.source);
    if (!feed || !httpUrl(it.url) || !matchesScope(feed,it)) continue;
    const key = canonical(it.url);
    const prior = map.get(key);
    map.set(key, {
      ...decorate(feed,it),
      id: prior?.id || it.id,
      feedCategories: it.feedCategories?.length ? it.feedCategories : prior?.feedCategories || [],
      publishedAt: it.publishedAt || prior?.publishedAt || "",
      firstSeen: Math.min(prior?.firstSeen ?? now, it.firstSeen ?? now),
      // A feed omitting metadata on a later fetch should not erase it.
      summary: it.summary || prior?.summary || "",
      imageUrl: it.imageUrl || prior?.imageUrl || null
    });
  }
  const sorted = [...map.values()]
    .filter(it => now - (timestamp(it.publishedAt) ?? it.firstSeen) <= RETENTION)
    .sort((a, b) => (timestamp(b.publishedAt) ?? b.firstSeen) -
      (timestamp(a.publishedAt) ?? a.firstSeen))
    .slice(0, MAX_HISTORY);
  // Same publisher and same title appearing via Google and direct: prefer the direct URL.
  const storyKeys = it => {
    const title = titleKey(it.title);
    const host = it.sourceDomain || publisher(it);
    return [publisherLabel(it.source) + "|" + title, ...(host ? [host + "|" + title] : [])];
  };
  const directKeys = new Set(sorted.filter(it => publisher(it)).flatMap(storyKeys));
  const seenSearch = new Set();
  let bytes = 0;
  const bounded = [];
  for (const article of sorted) {
    if (!publisher(article)) {
      const keys = storyKeys(article);
      if (keys.some(key => directKeys.has(key) || seenSearch.has(key))) continue;
      keys.forEach(key => seenSearch.add(key));
    }
    bytes += Buffer.byteLength(JSON.stringify(article)) + 1;
    if (bytes > 4 * 1024 * 1024) break;
    bounded.push(article);
  }
  return bounded;
}
function score(item, count, now) {
  const age = Math.max(0, now - (timestamp(item.publishedAt) ?? now - 36 * HOUR)) / HOUR;
  // Broad coverage is a signal, not a factual assessment or an engagement metric.
  const coverage = Math.min(1, Math.max(0, count - 1) / 3);
  const freshness = Math.exp(-age / 48);
  const prior = Math.max(0, Math.min(1, Number(item.sourceWeight) || 0.85));
  return Math.round((0.48 * coverage + 0.37 * freshness + 0.15 * prior) * 10000) / 10000;
}
function clusterArticles(items, now) {
  const groups = [];
  const index = new Map();
  for (const item of [...items].sort(byTime)) {
    const tokens = words(item.title);
    const candidates = new Set();
    for (const w of tokens) for (const group of index.get(w) || []) candidates.add(group);
    let best = null, bestMatch = 0;
    for (const g of candidates) {
      if (Math.abs(articleTime(g.anchor) - articleTime(item)) > 30 * HOUR) continue;
      const { count, jaccard } = overlap(tokens, g.tokens);
      const sameTopic = topic(item.category) === topic(g.anchor.category);
      if (count >= 3 && jaccard >= (sameTopic ? 0.53 : 0.72) && jaccard > bestMatch) {
        best = g; bestMatch = jaccard;
      }
    }
    if (best) best.members.push(item);
    else {
      const g = { anchor: item, tokens, members: [item] };
      groups.push(g);
      for (const w of tokens) {
        if (!index.has(w)) index.set(w, []);
        index.get(w).push(g);
      }
    }
  }
  return groups.map(g => {
    const unique = new Set(g.members.map(publisher).filter(Boolean));
    // Keep a truthful representative: its title, summary and image belong to that article.
    const direct = g.members.filter(publisher);
    const best = [...(direct.length ? direct : g.members)].sort((a,b) =>
      score(b, unique.size, now) - score(a, unique.size, now) || byTime(a,b))[0];
    return {
      ...best, score: score(best, unique.size, now),
      coverageCount: unique.size,
      memberIds: g.members.map(x => x.id),
      relatedSources: [...new Set(g.members.map(x => x.source))],
      relatedArticles: g.members.filter(x => x.id !== best.id).slice(0, 8)
        .map(({ id, title, source, url, publishedAt }) => ({ id, title, source, url, publishedAt }))
    };
  }).sort((a,b) => b.score - a.score || byTime(a,b));
}
function diverse(items, limit) {
  const left = [...items], selected = [], topics = new Map(), sources = new Map();
  while (left.length && selected.length < limit) {
    let best = 0, high = -Infinity;
    for (let i = 0; i < left.length; i++) {
      const x = left[i];
      const adjusted = x.score + (x.priority==="high"?0.15:x.priority==="low"?-0.12:0) - 0.075 * (topics.get(topic(x.category)) || 0)
        - 0.055 * (sources.get(x.source) || 0);
      if (adjusted > high) { best = i; high = adjusted; }
    }
    const [x] = left.splice(best, 1);
    selected.push(x);
    const t = topic(x.category);
    topics.set(t, (topics.get(t) || 0) + 1);
    sources.set(x.source, (sources.get(x.source) || 0) + 1);
  }
  return selected;
}
const publicArticle = ({ firstSeen, sourceWeight, memberIds, feedCategories, sourceDomain, priority, widget, ...it }) => it;
function edition(history, now, mode, limit, offset = 0) {
  const today = dayOf(now);
  const datedToday = history.filter(x =>
    timestamp(x.publishedAt) !== null && dayOf(articleTime(x)) === today);
  const todayRanked = diverse(clusterArticles(datedToday.filter(x=>x.priority!=="category"), now), 15);
  if (mode === "today") return { items: todayRanked.slice(0, limit).map(publicArticle), total: todayRanked.length,
    widgetItems:diverse(clusterArticles(datedToday.filter(x=>x.widget!==false),now),15).map(publicArticle) };
  if (mode === "latest") {
    const sorted = [...history].sort(byTime);
    return { total: sorted.length, items: sorted.slice(offset, offset + limit)
      .map(x => publicArticle({ ...x, score: score(x, 1, now), relatedSources: [x.source] })) };
  }
  // Same contract for deployed Android/PWA. Lead with today's edition, then fill
  // remaining slots with ranked recent articles, excluding duplicate coverage.
  const used = new Set(todayRanked.flatMap(x => x.memberIds));
  const allRanked = clusterArticles(history.filter(x=>x.priority!=="category"), now);
  const rest = diverse(allRanked.filter(x =>
    !x.memberIds.some(id => used.has(id))), limit);
  const ranked = [...todayRanked, ...rest];
  return { total: ranked.length, items: ranked.slice(0, limit).map(publicArticle) };
}
const headers = {
  "Content-Type": "application/json; charset=utf-8",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Allow-Methods": "GET, OPTIONS"
};
function reply(statusCode, payload, cache = false) {
  return {
    statusCode,
    headers: { ...headers, "Cache-Control": cache ? "public, max-age=60" : "no-store" },
    body: payload == null ? "" : JSON.stringify(payload)
  };
}
function createHandler({ openStore:storeFactory=openStore,
  load=(f,now)=>fetchFeed(f,now,safeGet), radarLoad=now=>fetchRadar(now),
  clock=Date.now, readConfig=getConfig, secret=()=>process.env.BRIEF_ADMIN_TOKEN }={}) {
  return async function handler(event={}) {
    const method=event.httpMethod||"GET";
    if(method==="OPTIONS")return reply(204,null);
    if(method!=="GET")return reply(405,{error:"GET only"});
    const q=event.queryStringParameters||{}, mode=q.mode||"ranked";
    if(!["ranked","today","latest"].includes(mode))return reply(400,{error:"Invalid mode"});
    const number=(v,fallback,min,max)=>v==null||v===""||!Number.isFinite(Number(v))?fallback:Math.max(min,Math.min(max,Math.trunc(Number(v))));
    const limit=number(q.limit,mode==="today"?15:mode==="latest"?50:30,1,mode==="today"?15:mode==="latest"?100:50);
    const offset=mode==="latest"?number(q.offset,0,0,MAX_HISTORY):0, now=clock();
    // Public reads retain compatibility; only the paired owner requests shortened polling.
    const owner=authorized(event.headers?.authorization||event.headers?.Authorization,secret());
    const manual=q.refresh==="1"&&offset===0&&(!tokenConfigured(secret())||owner);
    let store,config,entry,snapshot;
    try{
      store=await storeFactory(event);
      config=await readConfig(store);
      entry=await store.getWithMetadata(KEY,{type:"json",consistency:"strong"});
      snapshot=entry?.data||null;
    }catch(e){console.warn("Archive or configuration unavailable:",e.message);return reply(503,{error:"Archivo o configuración no disponible"});}
    const feeds=activeFeeds(config), threshold=manual?MANUAL_CACHE:CACHE;
    const health=snapshot?.collectorVersion===COLLECTOR_VERSION?snapshot.health||{}:{};
    const due=feeds.filter(f=>{
      const h=health[f.id];return !h||h.signature!==signature(f)||now-h.checkedAt>=threshold;
    });
    const radarDue=config.radarEnabled&&(!snapshot?.radarCheckedAt||now-snapshot.radarCheckedAt>=threshold);
    let archive="persistent";
    if(due.length||radarDue||!snapshot||snapshot.collectorVersion!==COLLECTOR_VERSION){
      const [results,radar]=await Promise.all([
        Promise.all(due.map(async f=>({feed:f,result:await Promise.resolve().then(()=>load(f,now)).catch(()=>({ok:false,items:[]}))}))),
        radarDue?Promise.resolve().then(()=>radarLoad(now)).catch(()=>({ok:false,items:[]})):null
      ]);
      const fresh=results.flatMap(r=>r.result.items||[]);
      const merge=prior=>{
        const newest={...(prior?.collectorVersion===COLLECTOR_VERSION?prior.health||{}:{})};
        for(const {feed,result} of results) if(!newest[feed.id]||newest[feed.id].checkedAt<=now) {
          newest[feed.id]={signature:signature(feed),checkedAt:now,ok:result.ok,partial:result.partial===true,count:result.items?.length||0,
            lastSuccess:result.ok?now:newest[feed.id]?.lastSuccess||0};
        }
        const kept=Object.fromEntries(Object.entries(newest).filter(([id])=>config.sources.some(s=>s.id===id)));
        const radarFresh=radar&&(!prior?.radarCheckedAt||prior.radarCheckedAt<=now);
        return {collectorVersion:COLLECTOR_VERSION,attemptedAt:Math.max(prior?.attemptedAt||0,now),
          generatedAt:fresh.length&&now>=(Date.parse(prior?.generatedAt)||0)?new Date(now).toISOString():prior?.generatedAt||new Date(now).toISOString(),
          health:kept,items:mergeHistory(prior?.items||[],fresh,now,feeds),
          radarCheckedAt:radarFresh?now:prior?.radarCheckedAt||0,
          radarOK:radarFresh?radar.ok:prior?.radarOK||false,
          radarItems:radarFresh&&radar.ok?radar.items:prior?.radarItems||[]};
      };
      snapshot=merge(snapshot);
      try{
        if((await readConfig(store)).revision!==config.revision)return reply(409,{error:"La configuración cambió. Reintentá."});
        let applied=false;
        for(let i=0;i<3;i++){
          const written=await store.setJSON(KEY,snapshot,entry?{onlyIfMatch:entry.etag}:{onlyIfNew:true});
          if(written.modified){applied=true;break;}
          entry=await store.getWithMetadata(KEY,{type:"json",consistency:"strong"});
          // Never write an old collection after the user changes sources mid-request.
          const current=await readConfig(store);
          if(current.revision!==config.revision) return reply(409,{error:"La configuración cambió. Reintentá."});
          snapshot=merge(entry?.data);
        }
        if(!applied)archive="unavailable";
      }catch(e){console.warn("Archive write unavailable:",e.message);archive="unavailable";}
    }
    // Even if nothing was fetched, config rename/order/priority/deactivation applies to retained items.
    const history=mergeHistory(snapshot?.items||[],[],now,feeds);
    const responded=feeds.filter(f=>snapshot?.health?.[f.id]?.ok).length;
    const categoryFilter=mode==="latest"&&config.categories.some(c=>c.id===q.categoryId)?q.categoryId:null;
    const selected=edition(categoryFilter?history.filter(x=>x.categoryId===categoryFilter):history,now,mode,limit,offset);
    const trulyOffline=feeds.length>0&&responded===0;
    if(trulyOffline&&!history.length)return reply(503,{error:"No news available",feedsConfigured:feeds.length,feedsResponded:0});
    const radarItems=config.radarEnabled?(snapshot?.radarItems||[]).filter(x=>!x.publishedAt||now-(timestamp(x.publishedAt)||now)<48*HOUR):[];
    return reply(200,{
      apiVersion:"1.3.0",generatedAt:snapshot?.generatedAt||new Date(now).toISOString(),
      feedsConfigured:feeds.length,feedsResponded:responded,configRevision:config.revision,categoryFilter,
      categories:config.categories,mode,day:dayOf(now),timeZone:TZ,archive,archiveHours:48,
      stale:trulyOffline||(history.length>0&&now-(timestamp(snapshot?.generatedAt)||0)>CACHE*2),
      total:selected.total,nextOffset:mode==="latest"&&offset+limit<selected.total?offset+limit:null,
      items:selected.items,...(mode==="today"?{widgetItems:selected.widgetItems,radarItems,radarEnabled:config.radarEnabled,radarOK:snapshot?.radarOK===true}:{}),
    },false);
  };
}
export function toFetchHandler(handler) {
  return async function(req) {
    const result = await handler({
      httpMethod: req.method, headers:Object.fromEntries(req.headers),
      queryStringParameters: Object.fromEntries(new URL(req.url).searchParams)
    });
    return new Response(result.statusCode === 204 ? null : result.body, {
      status: result.statusCode, headers: result.headers
    });
  };
}

export default toFetchHandler(createHandler());
export { createHandler };
export const editorial = { dayOf, mergeHistory, clusterArticles, edition, score, fetchFeed, parseSitemap, categoryFor, matchesScope, fetchRadar };
