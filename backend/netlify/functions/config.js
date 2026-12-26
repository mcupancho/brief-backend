import { authorized, tokenConfigured, configEntry, defaultConfig, openStore, CONFIG_KEY, SNAPSHOT_KEY, validateConfig, discover } from "../lib/configuration.js";
const response=(status,data)=>new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store"}});
export function createConfigHandler({storeFactory=openStore,secret=()=>process.env.BRIEF_ADMIN_TOKEN,discoverSource=discover}={}){
  return async req=>{
    if(!tokenConfigured(secret()))return response(503,{error:"Falta configurar BRIEF_ADMIN_TOKEN en Netlify."});
    if(!authorized(req.headers.get("authorization"),secret()))return response(401,{error:"Código de vinculación incorrecto."});
    if(!["GET","PUT","POST"].includes(req.method))return response(405,{error:"Método no permitido"});
    try{
      const store=await storeFactory();
      const entry=await configEntry(store);
      const current=entry?.data||defaultConfig();
      if(req.method==="GET"){
        const snap=await store.getWithMetadata(SNAPSHOT_KEY,{type:"json",consistency:"strong"});
        return response(200,{config:current,health:snap?.data?.health||{}});
      }
      if(Number(req.headers.get("content-length")||0)>128*1024)return response(413,{error:"Solicitud demasiado grande"});
      const raw=await req.text();if(raw.length>128*1024)return response(413,{error:"Solicitud demasiado grande"});
      let body;try{body=JSON.parse(raw);}catch{return response(400,{error:"JSON inválido"});}
      if(req.method==="POST"){
        if(typeof body.url!=="string"||body.url.length>1800)return response(400,{error:"URL inválida"});
        try{return response(200,{source:await discoverSource(body.url.trim(),body.language)});}
        catch(e){return response(422,{error:e.message});}
      }
      if(body.revision!==current.revision)return response(409,{error:"La configuración cambió. Volvé a cargar Fuentes."});
      let next;try{next=validateConfig(body,current);}catch(e){return response(400,{error:e.message});}
      const write=await store.setJSON(CONFIG_KEY,next,entry?{onlyIfMatch:entry.etag}:{onlyIfNew:true});
      if(!write.modified)return response(409,{error:"La configuración cambió. Volvé a cargar Fuentes."});
      const snap=await store.getWithMetadata(SNAPSHOT_KEY,{type:"json",consistency:"strong"}).catch(()=>null);
      return response(200,{config:next,health:snap?.data?.health||{}});
    }catch(e){console.warn("Configuration unavailable:",e.message);return response(503,{error:"No pudimos acceder a la configuración. Intentá de nuevo."});}
  };
}
export default createConfigHandler();
