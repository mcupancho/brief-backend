import { timingSafeEqual, createHash, randomUUID } from "node:crypto";
import { getStore } from "@netlify/blobs";
import DEFAULT from "../../config-default.json" with {type:"json"};
import { publicUrl, hostOf, restrictedSearch, sameSite, safeGet } from "./network.js";
import Parser from "rss-parser";
export const CONFIG_KEY="config-v07", SNAPSHOT_KEY="snapshot-v1";
export const defaultConfig=()=>structuredClone(DEFAULT);
export const openStore=()=>getStore({name:"brief-editorial-v1",consistency:"strong"});
export const configEntry=async store=>await store.getWithMetadata(CONFIG_KEY,{type:"json",consistency:"strong"});
export const getConfig=async store=>(await configEntry(store))?.data || defaultConfig();
export function authorized(header,secret=process.env.BRIEF_ADMIN_TOKEN) {
  if(typeof secret!=="string"||secret.length<24||typeof header!=="string"||header.length>512||!header.startsWith("Bearer "))return false;
  const digest=x=>createHash("sha256").update(x).digest();
  return timingSafeEqual(digest(header.slice(7)),digest(secret));
}
export function tokenConfigured(secret=process.env.BRIEF_ADMIN_TOKEN){return typeof secret==="string"&&secret.length>=24}
const text=(x,max)=>typeof x==="string"?x.trim().slice(0,max):"";
const id=x=>typeof x==="string"&&/^[a-zA-Z0-9_-]{1,90}$/.test(x);
const priorities=new Set(["high","normal","low","category"]);
const err=message=>{throw Error(message)};
export function validateConfig(body,previous) {
  if(!body||!Number.isSafeInteger(body.revision)||body.revision!==previous.revision)err("La configuración cambió. Recargala antes de volver a guardar.");
  if(!Array.isArray(body.categories)||body.categories.length>24||!Array.isArray(body.sources)||body.sources.length>70)err("Máximo 24 categorías y 70 fuentes");
  const ids=new Set(), names=new Set();
  const categories=body.categories.map(c=>{
    const name=text(c.name,45);
    if(!id(c.id)||ids.has(c.id)||!name||names.has(name.toLowerCase())||name.toLowerCase()==="radar")err("Categoría inválida, repetida o reservada");
    ids.add(c.id);names.add(name.toLowerCase());return {id:c.id,name,priority:priorities.has(c.priority)?c.priority:"normal",widget:c.widget===true};
  });
  const sourceIds=new Set(),old=new Map(previous.sources.map(s=>[s.id,s]));
  const sources=body.sources.map(s=>{
    if(!id(s.id)||sourceIds.has(s.id)||!ids.has(s.categoryId)||!text(s.name,70))err("Fuente inválida");
    sourceIds.add(s.id);
    const allowed=old.get(s.id);
    // Existing endpoints and editorial scopes are protected; users change name, category,
    // state or remove; to change URL, add a new discovered source.
    let base;
    if(allowed) base=allowed;
    else {
      const website=publicUrl(s.website).href;
      if(!["rss","sitemap","search"].includes(s.kind))err("Método de fuente inválido");
      const url=s.kind==="search"?restrictedSearch(website,s.language):publicUrl(s.url).href;
      const domain=hostOf(website);
      // A feed hosted on a different provider is allowed if deliberately supplied
      // as its own URL; bound discovery results to origin for new site sources.
      if(s.kind!=="search"&&!sameSite(hostOf(url),domain))err("El feed debe pertenecer al sitio indicado; pegá su URL directamente");
      const path=publicUrl(website).pathname;
      base={id:s.id,website,url,kind:s.kind,domains:s.kind==="rss"&&s.url===s.website?[]:[domain],language:s.language==="en"?"en":"es",weight:0.92,
        includePaths:s.kind!=="search"&&path!=="/"&&s.url!==s.website?[path]:[]};
    }
    return {...base,id:s.id,name:text(s.name,70),categoryId:s.categoryId,enabled:s.enabled===true};
  });
  return {revision:previous.revision+1,categories,sources,radarEnabled:body.radarEnabled===true};
}
export function activeFeeds(config) {
  const cats=new Map(config.categories.map(c=>[c.id,c]));
  return config.sources.filter(s=>s.enabled&&cats.has(s.categoryId)).map(s=>{
    const c=cats.get(s.categoryId);
    return {...s,category:c.name,priority:c.priority,widget:c.widget};
  });
}
export const signature=feed=>createHash("sha256").update(JSON.stringify([feed.kind,feed.url,feed.extraUrls||[],feed.includePaths||[],feed.excludePaths||[],feed.requireLocalPaths||[],feed.domains||[]])).digest("hex").slice(0,24);
const parser=new Parser();
function xmlKind(raw){
  if(/<!DOCTYPE/i.test(raw.replace(/<!\[CDATA\[[\s\S]*?\]\]>/g,""))) return null;
  if(/<(?:[\w-]+:)?urlset[\s>]/i.test(raw)&&/<(?:[\w-]+:)?publication_date[\s>]/i.test(raw))return "sitemap";
  if(/<(rss|feed|rdf:RDF)[\s>]/i.test(raw))return "rss";
  return null;
}
function attrs(tag) {
  const result={};for(const m of tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g))
    result[m[1].toLowerCase()]=(m[2]??m[3]??m[4]).replaceAll("&amp;","&");
  return result;
}
export async function discover(raw,language="es",get=safeGet) {
  const website=publicUrl(raw.includes("://")?raw:"https://"+raw).href;
  const host=hostOf(website);
  const candidate=(url,kind,name,websiteOverride=website)=>({id:randomUUID(),website:websiteOverride,url,kind,language:language==="en"?"en":"es",name:text(name,70)||host,enabled:true});
  async function probe(url,site=website) {
    try {
      const response=await get(url,{timeout:4000,maxBytes:4*1024*1024});
      const kind=xmlKind(response.text);
      if(!kind)return null;
      if(kind==="rss"){
        const feed=await parser.parseString(response.text);
        if(!(feed.items||[]).some(x=>x.title&&(x.link||x.guid)))return null;
        return candidate(url,kind,feed.title,site);
      }
      return candidate(url,kind,host,site);
    }catch{return null;}
  }
  const origin=new URL(website).origin;
  // Check the submitted page alongside its advertised sitemap index. Only choose
  // same-origin public feeds. No article scraping or bypass of denied requests.
  const [rawPage,robots]=await Promise.all([
    get(website,{timeout:4000,maxBytes:4*1024*1024}).catch(()=>null),
    get(origin+"/robots.txt",{timeout:3000,maxBytes:128*1024}).catch(()=>null)
  ]);
  if(rawPage&&xmlKind(rawPage.text)){
    const direct=await probe(website,website);if(direct)return direct;
  }
  const options=[];
  for(const tag of (rawPage?.text||"").matchAll(/<link\b[^>]{1,1800}>/gi)){
    const a=attrs(tag[0]);
    if(a.rel?.toLowerCase().split(/\s+/).includes("alternate") && /rss|atom/i.test(a.type||"")&&a.href)
      try{const u=publicUrl(new URL(a.href,website).href);if(sameSite(hostOf(u.href),host))options.push(u.href);}catch{}
  }
  for(const m of (robots?.text||"").matchAll(/^sitemap:\s*(\S+)/gim)) {
    if(/news|noticias/i.test(m[1]))try{if(sameSite(hostOf(m[1]),host))options.push(m[1]);}catch{}
  }
  const path=new URL(website).pathname;
  // The common CMS feed convention is cheap to test; retain the page scope.
  options.push(new URL(path.replace(/\/?$/,"/")+"feed/",origin).href,origin+"/sitemap-news.xml");
  const found=await Promise.all([...new Set(options)].slice(0,5).map(u=>probe(u)));
  const verified=found.find(Boolean);if(verified)return verified;
  const search=restrictedSearch(website,language);
  try{
    const rawSearch=await get(search,{timeout:4000,maxBytes:1024*1024});
    // Check the publisher URL field, not a substring in an arbitrary hostname.
    const p=new Parser({customFields:{item:[["source","publisherInfo",{keepArray:true}]]}});
    const feed=await p.parseString(rawSearch.text);
    if((feed.items||[]).some(i=>{
      try{return sameSite(hostOf(i.publisherInfo?.[0]?.$?.url),host);}catch{return false;}
    }))return candidate(search,"search",host);
  }catch{}
  throw Error("No encontramos un RSS, mapa de noticias ni resultados de búsqueda para ese sitio. Probá con el enlace directo del RSS.");
}
