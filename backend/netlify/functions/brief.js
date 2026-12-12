const Parser = require("rss-parser");
const fs = require("fs");
const path = require("path");

const parser = new Parser({
  timeout: 7000,
  headers: { "User-Agent": "BriefNews/1.0 (+RSS reader)" }
});
const FEEDS = JSON.parse(fs.readFileSync(path.join(__dirname, "../../feeds.json"), "utf8"));

function cleanText(value = "") {
  return String(value).replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
}
function getImage(item) {
  const candidates = [
    item.enclosure && item.enclosure.url,
    item["media:content"] && item["media:content"].$ && item["media:content"].$.url,
    item["media:thumbnail"] && item["media:thumbnail"].$ && item["media:thumbnail"].$.url
  ].filter(Boolean);
  if (candidates.length) return candidates[0];
  const html = item["content:encoded"] || item.content || item.summary || "";
  const match = html.match(/<img[^>]+src=["']([^"']+)["']/i);
  return match ? match[1] : null;
}
function normalizeTitle(title = "") {
  return cleanText(title).toLowerCase()
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\b(the|a|an|de|del|la|el|los|las|un|una|en)\b/g, " ")
    .replace(/\s+/g, " ").trim();
}
function similarity(a, b) {
  const A = new Set(normalizeTitle(a).split(" ").filter(w => w.length > 2));
  const B = new Set(normalizeTitle(b).split(" ").filter(w => w.length > 2));
  if (!A.size || !B.size) return 0;
  let common = 0;
  for (const word of A) if (B.has(word)) common++;
  return common / (A.size + B.size - common);
}
function scoreItem(item, sourceWeight, corroboration = 0) {
  const now = Date.now();
  const published = item.publishedAt ? new Date(item.publishedAt).getTime() : now - 86400000;
  const ageHours = Math.max(0, (now - (Number.isFinite(published) ? published : now - 86400000)) / 3600000);
  const freshness = Math.exp(-ageHours / 30);
  const titleLength = cleanText(item.title).length;
  const titleQuality = Math.min(1, titleLength / 90);
  const corroborationScore = Math.min(1, corroboration / 3);
  // Heurística inicial: actualidad + corroboración + calidad básica del titular + peso de fuente.
  return Number((0.38 * freshness + 0.27 * corroborationScore +
    0.20 * titleQuality + 0.15 * sourceWeight).toFixed(4));
}
async function fetchFeed(feed) {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    const response = await fetch(feed.url, {
      signal: controller.signal,
      headers: { "User-Agent": "BriefNews/1.0 (+RSS reader)" }
    });
    clearTimeout(timer);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const xml = await response.text();
    const parsed = await parser.parseString(xml);
    return (parsed.items || []).slice(0, 15).map(item => ({
      id: Buffer.from(`${feed.name}|${item.guid || item.link || item.title}`).toString("base64url"),
      title: cleanText(item.title || "Sin título"),
      source: feed.name,
      category: feed.category,
      url: item.link || item.guid || "",
      imageUrl: getImage(item),
      publishedAt: item.isoDate || item.pubDate || "",
      summary: cleanText(item.contentSnippet || item.summary || item.content || "").slice(0, 420),
      sourceWeight: feed.weight
    })).filter(item => item.url && item.title !== "Sin título");
  } catch (error) {
    return [];
  }
}
function curate(items, limit) {
  const sortedByTime = [...items].sort((a, b) =>
    new Date(b.publishedAt || 0) - new Date(a.publishedAt || 0));
  const clusters = [];
  for (const item of sortedByTime) {
    let cluster = clusters.find(c => similarity(c[0].title, item.title) >= 0.62);
    if (!cluster) { cluster = []; clusters.push(cluster); }
    cluster.push(item);
  }
  const representatives = clusters.map(cluster => {
    const best = cluster[0];
    best.score = scoreItem(best, best.sourceWeight, cluster.length - 1);
    best.summary = best.summary || cluster.find(x => x.summary)?.summary || "";
    best.imageUrl = best.imageUrl || cluster.find(x => x.imageUrl)?.imageUrl || null;
    best.relatedSources = [...new Set(cluster.map(x => x.source))];
    return best;
  }).sort((a, b) => b.score - a.score);

  // Diversidad: limitar repeticiones por fuente/categoría en el bloque inicial.
  const selected = [];
  const sourceCounts = new Map();
  const categoryCounts = new Map();
  for (const item of representatives) {
    const sc = sourceCounts.get(item.source) || 0;
    const cc = categoryCounts.get(item.category) || 0;
    if (sc >= 4 || (cc >= 8 && selected.length < Math.ceil(limit * 0.75))) continue;
    selected.push(item);
    sourceCounts.set(item.source, sc + 1);
    categoryCounts.set(item.category, cc + 1);
    if (selected.length >= limit) break;
  }
  return selected.map(({ sourceWeight, ...item }) => item);
}

exports.handler = async function(event) {
  const requested = Number(event.queryStringParameters && event.queryStringParameters.limit);
  const limit = Number.isFinite(requested) ? Math.min(50, Math.max(1, requested)) : 30;
  const results = await Promise.all(FEEDS.map(fetchFeed));
  const allItems = results.flat();
  const curated = curate(allItems, limit);
  return {
    statusCode: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, max-age=300, stale-while-revalidate=600",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Allow-Methods": "GET, OPTIONS"
    },
    body: JSON.stringify({
      generatedAt: new Date().toISOString(),
      feedsConfigured: FEEDS.length,
      feedsResponded: results.filter(r => r.length > 0).length,
      items: curated
    })
  };
};
