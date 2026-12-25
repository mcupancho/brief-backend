import FEEDS from "../../feeds.json" with { type: "json" };
import Parser from "rss-parser";
import xml2js from "xml2js";
import { getStore } from "@netlify/blobs";
const HOUR = 3600000;
const RETENTION = 48 * HOUR;
const CACHE = 30 * 60000;
const MANUAL_CACHE = 5 * 60000;
const KEY = "snapshot-v1";
const COLLECTOR_VERSION = 2;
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
  if (/<!DOCTYPE/i.test(xml)) throw Error("Unsupported XML document");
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
      new URL(url).hostname.replace(/^www\./,"") !== host) return [];
    const section = normalized(new URL(url).pathname.split("/")[1] || "");
    // Only editorial sections relevant to Brief; avoid horoscopes, games, recipes, listings etc.
    if (!sectionMap.has(section) || ["usa", "estados-unidos"].includes(section)) return [];
    const article = {
      id: Buffer.from(feed.name + "|" + canonical(url)).toString("base64url"),
      title, source: feed.name, feed: feed.name, url, publishedAt,
      imageUrl: httpUrl(xmlText(list(row.image)[0]?.loc)) || null,
      summary: "", sourceWeight: feed.weight, firstSeen: now
    };
    return [{ ...article, category: categoryFor(feed, article) }];
  }).sort(byTime);
  const counts = new Map();
  return entries.filter(x => {
    const count = counts.get(x.category) || 0;
    if (count >= 10) return false;
    counts.set(x.category,count + 1); return true;
  }).slice(0,25);
}
async function fetchFeed(feed, now) {
  const parser = new Parser({
    timeout: 7000,
    customFields: { item: ["media:content", "media:thumbnail", ["source", "publisherInfo", { keepArray: true }]] }
  });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch(feed.url, {
      signal: controller.signal,
      headers: { "User-Agent": "BriefNews/1.2 (+personal RSS and news sitemap reader)" }
    });
    if (!res.ok) throw Error("HTTP " + res.status);
    const xml = await res.text();
    if (Buffer.byteLength(xml) > 4 * 1024 * 1024) throw Error("Feed too large");
    if (feed.kind === "sitemap") return { ok: true, items: await parseSitemap(feed,xml,now) };
    const parsed = await parser.parseString(xml);
    const sourceCounts = new Map();
    const items = (parsed.items || []).slice(0, feed.kind === "search" ? 80 : 35).flatMap(item => {
      const url = httpUrl(item.link || item.guid);
      const publisherInfo = list(item.publisherInfo)[0];
      const actualPublisher = feed.kind === "search" ? clean(xmlText(publisherInfo)) : "";
      const publisherURL = feed.kind === "search" ? httpUrl(publisherInfo?.$?.url) : "";
      const sourceDomain = publisherURL ? new URL(publisherURL).hostname.replace(/^www\./,"") : "";
      const title = searchTitle(clean(item.title), actualPublisher).slice(0, 500);
      if (!url || !title) return [];
      const publishedAt = validDate(item.isoDate || item.pubDate, now);
      if (feed.kind === "search") {
        if (!publishedAt || now - timestamp(publishedAt) > RETENTION ||
            /^(novedades|inicio|home|noticias|news|latest news)$/i.test(title)) return [];
        const key = sourceDomain || publisherLabel(actualPublisher) || feed.name;
        const count = sourceCounts.get(key) || 0;
        if (count >= 4) return [];
        sourceCounts.set(key, count + 1);
      }
      const article = {
        id: Buffer.from(feed.name + "|" + (item.guid || item.link || title)).toString("base64url"),
        title, source: actualPublisher || feed.name, feed: feed.name, sourceDomain, url,
        imageUrl: getImage(item), publishedAt,
        // Google News descriptions are typically lists of links/headlines, not a synopsis.
        summary: feed.kind === "search" ? "" : clean(item.contentSnippet || item.summary || item.content).slice(0, 420),
        feedCategories: Array.isArray(item.categories) ? item.categories.filter(x => typeof x === "string").slice(0,12) : [],
        sourceWeight: feed.weight, firstSeen: now
      };
      return [{ ...article, category: categoryFor(feed, article) }];
    });
    return { ok: true, items: feed.kind === "search" ? items.slice(0,18) : items };
  } catch (e) {
    console.warn("Feed unavailable:", feed.name, e.message);
    return { ok: false, items: [] };
  } finally {
    clearTimeout(timer);
  }
}
function mergeHistory(old, incoming, now) {
  const map = new Map();
  const allowed = new Map(FEEDS.map(f => [f.name,f]));
  for (const it of [...old, ...incoming]) {
    const feed = allowed.get(it.feed || it.source);
    if (!feed || !httpUrl(it.url)) continue;
    const key = canonical(it.url);
    const prior = map.get(key);
    map.set(key, {
      ...it, feed: feed.name,
      feedCategories: it.feedCategories?.length ? it.feedCategories : prior?.feedCategories || [],
      publishedAt: it.publishedAt || prior?.publishedAt || "",
      firstSeen: Math.min(prior?.firstSeen ?? now, it.firstSeen ?? now),
      // A feed omitting metadata on a later fetch should not erase it.
      summary: it.summary || prior?.summary || "",
      imageUrl: it.imageUrl || prior?.imageUrl || null
    });
  }
  const sorted = [...map.values()].map(it => ({ ...it, category: categoryFor(allowed.get(it.feed),it) }))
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
      const adjusted = x.score - 0.075 * (topics.get(topic(x.category)) || 0)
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
const publicArticle = ({ firstSeen, sourceWeight, memberIds, feedCategories, sourceDomain, ...it }) => it;
function edition(history, now, mode, limit, offset = 0) {
  const today = dayOf(now);
  const datedToday = history.filter(x =>
    timestamp(x.publishedAt) !== null && dayOf(articleTime(x)) === today);
  const todayRanked = diverse(clusterArticles(datedToday, now), 15);
  if (mode === "today") return { items: todayRanked.slice(0, limit).map(publicArticle), total: todayRanked.length };
  if (mode === "latest") {
    const sorted = [...history].sort(byTime);
    return { total: sorted.length, items: sorted.slice(offset, offset + limit)
      .map(x => publicArticle({ ...x, score: score(x, 1, now), relatedSources: [x.source] })) };
  }
  // Same contract for deployed Android/PWA. Lead with today's edition, then fill
  // remaining slots with ranked recent articles, excluding duplicate coverage.
  const used = new Set(todayRanked.flatMap(x => x.memberIds));
  const allRanked = clusterArticles(history, now);
  const rest = diverse(allRanked.filter(x =>
    !x.memberIds.some(id => used.has(id))), limit);
  const ranked = [...todayRanked, ...rest];
  return { total: ranked.length, items: ranked.slice(0, limit).map(publicArticle) };
}
async function openNetlifyStore() {
  // Native Netlify Functions receive the full environment context, including
  // the uncached endpoint required for strong consistency.
  return getStore({ name: "brief-editorial-v1", consistency: "strong" });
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
function createHandler({ openStore = openNetlifyStore, load = fetchFeed, clock = Date.now } = {}) {
  return async function handler(event = {}) {
    const method = event.httpMethod || "GET";
    if (method === "OPTIONS") return reply(204, null);
    if (method !== "GET") return reply(405, { error: "GET only" });
    const q = event.queryStringParameters || {};
    const mode = q.mode || "ranked";
    if (!["ranked", "today", "latest"].includes(mode)) return reply(400, { error: "Invalid mode" });
    const number = (v, fallback, min, max) => {
      if (v == null || v === "") return fallback;
      const n = Number(v);
      return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.trunc(n))) : fallback;
    };
    const limit = number(q.limit, mode === "today" ? 15 : mode === "latest" ? 50 : 30,
      1, mode === "today" ? 15 : mode === "latest" ? 100 : 50);
    const offset = mode === "latest" ? number(q.offset, 0, 0, MAX_HISTORY) : 0;
    const now = clock();
    const manual = q.refresh === "1" && offset === 0;
    let snapshot = null, entry = null, store = null, archive = "persistent";
    try {
      store = await openStore(event);
      entry = await store.getWithMetadata(KEY, { type: "json", consistency: "strong" });
      snapshot = entry?.data || null;
    } catch (err) {
      console.warn("Archive read unavailable:", err.message);
      store = null; archive = "unavailable";
    }
    if (!snapshot || snapshot.collectorVersion !== COLLECTOR_VERSION || now - snapshot.attemptedAt >= (manual ? MANUAL_CACHE : CACHE)) {
      const results = await Promise.all(FEEDS.map(f =>
        Promise.resolve().then(() => load(f, now)).catch(() => ({ok:false,items:[]}))));
      const fresh = results.flatMap(r => r.items || []);
      const responded = results.filter(r => r.ok).length;
      const merge = prior => {
        const newer = prior && prior.attemptedAt > now;
        return {
          collectorVersion: COLLECTOR_VERSION,
          attemptedAt: newer ? prior.attemptedAt : now,
          generatedAt: fresh.length && !newer ? new Date(now).toISOString() : prior?.generatedAt || "",
          feedsResponded: newer ? prior.feedsResponded : responded,
          items: mergeHistory(prior?.items || [], fresh, now)
        };
      };
      snapshot = merge(snapshot);
      if (store) {
        try {
          let applied = false;
          for (let i = 0; i < 3; i++) {
            const result = await store.setJSON(KEY, snapshot, entry
              ? { onlyIfMatch: entry.etag } : { onlyIfNew: true });
            if (result.modified) { applied = true; break; }
            entry = await store.getWithMetadata(KEY, { type: "json", consistency: "strong" });
            snapshot = merge(entry?.data);
          }
          if (!applied) archive = "unavailable";
        } catch (err) {
          archive = "unavailable";
          console.warn("Archive write unavailable:", err.message);
        }
      }
    }
    const history = mergeHistory(snapshot.items || [], [], now);
    // Avoid replacing the installed app's offline cache with an empty list on an outage.
    if (!history.length) return reply(503, {
      error: "No news available", feedsConfigured: FEEDS.length, feedsResponded: snapshot.feedsResponded
    });
    const selected = edition(history, now, mode, limit, offset);
    return reply(200, {
      apiVersion: "1.2.0",
      generatedAt: snapshot.generatedAt,
      feedsConfigured: FEEDS.length,
      feedsResponded: snapshot.feedsResponded,
      mode, day: dayOf(now), timeZone: TZ, archive, archiveHours: 48,
      stale: snapshot.feedsResponded === 0 || now - (timestamp(snapshot.generatedAt) ?? 0) > CACHE * 2,
      total: selected.total,
      nextOffset: mode === "latest" && offset + limit < selected.total ? offset + limit : null,
      items: selected.items
    }, !manual);
  };
}

export function toFetchHandler(handler) {
  return async function(req) {
    const result = await handler({
      httpMethod: req.method,
      queryStringParameters: Object.fromEntries(new URL(req.url).searchParams)
    });
    return new Response(result.statusCode === 204 ? null : result.body, {
      status: result.statusCode, headers: result.headers
    });
  };
}

export default toFetchHandler(createHandler());
export { createHandler };
export const editorial = { dayOf, mergeHistory, clusterArticles, edition, score, fetchFeed, parseSitemap, categoryFor };
