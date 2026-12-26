import https from "node:https";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

export function publicIPv4(ip) {
  if (isIP(ip) !== 4) return false;
  const [a,b,c] = ip.split(".").map(Number);
  // Exclude private, loopback, link-local, carrier NAT, reserved, multicast,
  // benchmark and documentation networks. Accept IPv4 only for remote fetching.
  return !(a===0 || a===10 || a===127 || a>=224 || (a===100&&b>=64&&b<=127)
    || (a===169&&b===254) || (a===172&&b>=16&&b<=31) || (a===192&&b===168)
    || (a===192&&b===0) || (a===192&&b===88&&c===99) || (a===198&&(b===18||b===19))
    || (a===198&&b===51&&c===100) || (a===203&&b===0&&c===113));
}
export function publicUrl(value) {
  if (typeof value !== "string" || value.length > 1800) throw Error("URL inválida");
  const u = new URL(value);
  if (u.protocol !== "https:" || u.username || u.password || u.port ||
    isIP(u.hostname.replace(/^\[|\]$/g,"")) || !u.hostname.includes(".") ||
    /(?:^|\.)(localhost|local|internal|lan|test|invalid|onion)$/i.test(u.hostname))
    throw Error("Usá una dirección HTTPS pública, sin credenciales ni puertos personalizados");
  u.hash = "";
  return u;
}
export const hostOf = value => publicUrl(value).hostname.replace(/^www\./,"").replace(/\.$/,"");
export const sameSite = (host, allowed) => host === allowed || host.endsWith("." + allowed);

// Resolve and pin a public IPv4 before connecting (including every redirect).
// No automatic redirect, no cookies, no auth, bounded response and total deadline.
export async function safeGet(raw, {timeout=6500, maxBytes=4*1024*1024}={}) {
  const deadline = Date.now()+timeout;
  async function one(value, redirects) {
    const u=publicUrl(value);
    const ms=deadline-Date.now();
    if(ms<=0) throw Error("Tiempo de consulta agotado");
    const addresses=await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error("DNS timeout")),ms);
      lookup(u.hostname,{family:4,all:true}).then(resolve,reject).finally(()=>clearTimeout(timer));
    });
    if(!addresses.length || addresses.some(x=>!publicIPv4(x.address))) throw Error("Dirección de red no permitida");
    const ip=addresses[0].address;
    const result=await new Promise((resolve,reject)=>{
      let timer;
      const done=(error,value)=>{clearTimeout(timer); error?reject(error):resolve(value);};
      const req=https.request(u,{
        method:"GET",family:4,agent:false,
        lookup:(_host,options,cb)=>options?.all?cb(null,[{address:ip,family:4}]):cb(null,ip,4),
        headers:{"User-Agent":"BriefNews/1.3 (+personal news reader)","Accept":"application/rss+xml, application/atom+xml, application/xml, text/xml, text/html;q=0.7, */*;q=0.3","Accept-Encoding":"identity"}
      },res=>{
        if([301,302,303,307,308].includes(res.statusCode)&&res.headers.location){
          res.resume();done(null,{redirect:new URL(res.headers.location,u).href});return;
        }
        if(res.statusCode<200||res.statusCode>=300){res.resume();done(Error("HTTP "+res.statusCode));return;}
        const chunks=[];let size=0;
        res.on("data",chunk=>{
          size+=chunk.length;
          if(size>maxBytes){req.destroy(Error("Respuesta demasiado grande"));return;}
          chunks.push(chunk);
        });
        res.on("end",()=>done(null,{url:u.href,text:Buffer.concat(chunks).toString("utf8"),type:res.headers["content-type"]||""}));
        res.on("error",e=>done(e));
      });
      timer=setTimeout(()=>req.destroy(Error("Tiempo de consulta agotado")),Math.max(1,deadline-Date.now()));
      req.on("error",e=>done(e));req.end();
    });
    if(result.redirect){if(redirects>=3)throw Error("Demasiadas redirecciones");return one(result.redirect,redirects+1);}
    return result;
  }
  return one(raw,0);
}
export function restrictedSearch(website, language="es", keywords="") {
  const u=publicUrl(website);
  const site=u.hostname.replace(/^www\./,"")+(u.pathname==="/"?"":u.pathname.replace(/\/$/,""));
  const lang=language==="en";
  const p=new URLSearchParams({q:("site:"+site+" "+keywords+" when:3d").replace(/\s+/g," ").trim(),
    hl:lang?"en-US":"es-419",gl:lang?"US":"AR",ceid:lang?"US:en":"AR:es-419"});
  return "https://news.google.com/rss/search?"+p;
}
