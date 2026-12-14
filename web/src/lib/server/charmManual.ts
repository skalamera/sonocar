export interface WorkshopSnippet {
  id: number;
  source_path: string;
  chunk_index: number;
  content: string;
  similarity: number;
  url?: string;
}

export interface CharmLink {
  url: string;
  relativePath: string;
  title: string;
}

export interface CharmVehicleMatch {
  label: string;
  url: string;
  score: number;
}

interface TocEntry extends CharmLink {
  tokens: string[];
  leafTokens: string[];
  decodedPath: string;
}

export const CL600_2003_CHARM_URL =
  "https://charm.li/Mercedes%20Benz/2003/CL%20600%20%28215.376%29%20V12-5.5L%20Turbo%20%28275.950%29/";

const CHARM_ORIGIN = "https://charm.li";
const USER_AGENT = "SonoCar/1.0 (+https://sonocar.vercel.app)";
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const DIR_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_TOC_CACHE = 12;

const tocCache = new Map<string, { fetchedAt: number; entries: TocEntry[] }>();
const dirCache = new Map<string, { fetchedAt: number; links: CharmLink[] }>();

const STOP_WORDS = new Set([
  "the",
  "and",
  "for",
  "with",
  "from",
  "that",
  "this",
  "when",
  "only",
  "near",
  "around",
  "car",
  "auto",
  "vehicle",
  "noise",
  "sound",
  "issue",
  "problem",
  "continuous",
  "intermittent",
  "rhythmic",
  "hz",
]);

const AUTOMOTIVE_SYNONYMS: Record<string, string[]> = {
  abc: [
    "suspension",
    "control",
    "automatic",
    "electronic",
    "hydraulic",
    "accumulator",
    "pump",
    "pressure",
    "damper",
    "strut",
  ],
  pulsation: [
    "suspension",
    "hydraulic",
    "accumulator",
    "damper",
    "pump",
    "pressure",
    "valve",
  ],
  hydraulic: [
    "suspension",
    "control",
    "automatic",
    "pump",
    "pressure",
    "accumulator",
    "strut",
    "power",
    "steering",
  ],
  accumulator: [
    "suspension",
    "control",
    "automatic",
    "hydraulic",
    "pressure",
    "strut",
  ],
  strut: ["suspension", "shock", "absorber", "control", "arm", "ball", "joint"],
  whine: [
    "pump",
    "alternator",
    "bearing",
    "pulley",
    "turbocharger",
    "suspension",
    "power",
    "steering",
    "transmission",
  ],
  hum: ["bearing", "pump", "wheel", "hub", "alternator", "suspension"],
  drone: ["exhaust", "mount", "bearing", "hub", "driveshaft", "muffler"],
  squeal: [
    "drive",
    "belt",
    "tensioner",
    "pulley",
    "alternator",
    "brake",
    "pad",
    "rotor",
    "bearing",
  ],
  chirp: ["drive", "belt", "tensioner", "pulley", "alternator", "bearing"],
  screech: ["drive", "belt", "tensioner", "pulley", "brake", "pad", "rotor"],
  belt: ["drive", "poly", "tensioner", "pulley", "alternator", "crankshaft"],
  serpentine: ["drive", "belt", "tensioner", "pulley", "alternator"],
  rattle: [
    "exhaust",
    "turbocharger",
    "catalytic",
    "heat",
    "shield",
    "wastegate",
    "timing",
    "chain",
    "tensioner",
    "mount",
  ],
  buzz: ["exhaust", "heat", "shield", "pump", "valve", "relay"],
  flutter: ["turbocharger", "wastegate", "bypass", "exhaust", "vacuum"],
  metallic: ["exhaust", "brake", "shield", "turbocharger", "timing", "bearing"],
  clunk: [
    "mount",
    "control",
    "arm",
    "ball",
    "joint",
    "bushing",
    "strut",
    "subframe",
    "driveshaft",
    "accumulator",
  ],
  thump: ["mount", "strut", "bushing", "driveshaft", "suspension", "subframe"],
  knock: ["engine", "mount", "ignition", "coil", "timing", "bearing", "strut"],
  shudder: [
    "mount",
    "driveshaft",
    "transmission",
    "torque",
    "converter",
    "ignition",
    "coil",
    "misfire",
  ],
  uphill: [
    "turbocharger",
    "ignition",
    "coil",
    "transmission",
    "mount",
    "exhaust",
    "cooling",
  ],
  load: [
    "turbocharger",
    "ignition",
    "coil",
    "transmission",
    "mount",
    "boost",
    "fuel",
  ],
  engine: ["engine", "cylinder", "cooling", "ignition", "drive", "belt", "mount"],
  bay: ["engine", "drive", "belt", "alternator", "pump", "turbocharger"],
  wheel: [
    "brake",
    "bearing",
    "hub",
    "knuckle",
    "control",
    "arm",
    "ball",
    "joint",
    "strut",
  ],
  brake: ["brakes", "rotor", "caliper", "pad", "hydraulic", "booster", "abs"],
  exhaust: ["exhaust", "muffler", "catalytic", "manifold", "turbocharger"],
  tsb: ["technical", "service", "bulletins"],
  bulletin: ["technical", "service", "bulletins"],
  spec: ["specifications", "torque", "mechanical"],
  torque: ["specifications", "mechanical", "service", "repair"],
};

const MAKE_ALIASES: Record<string, string[]> = {
  mercedes: ["mercedes benz"],
  "mercedes-benz": ["mercedes benz"],
  mb: ["mercedes benz"],
  benz: ["mercedes benz"],
  chevy: ["chevrolet"],
  vw: ["volkswagen"],
  dodge: ["dodge and ram"],
  ram: ["dodge and ram"],
};

const RESERVED_TOP_PREFIXES = [
  "/images/",
  "/icons/",
  "/hyperlink/",
  "/about.html",
  "/style.css",
  "/script.js",
  "/robots.txt",
];

export function isValidCharmUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.includes("..")) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") return false;
    if (parsed.hostname.toLowerCase() !== "charm.li") return false;
    if (parsed.username || parsed.password || parsed.port) return false;
    if (parsed.search || parsed.hash) return false;

    const path = parsed.pathname;
    if (!path || path === "/" || path.includes("..")) return false;
    const lower = path.toLowerCase();
    if (RESERVED_TOP_PREFIXES.some((prefix) => lower.startsWith(prefix))) {
      return false;
    }

    // Must at least have /<Make>/<Year>/<Vehicle>/ (or root make/year path with >= 2 segments)
    const segments = path.split("/").filter(Boolean);
    return segments.length >= 2;
  } catch {
    return false;
  }
}

export function normalizeCharmVehicleBaseUrl(rawUrl: string): string | null {
  if (!isValidCharmUrl(rawUrl)) return null;
  const parsed = new URL(rawUrl.trim());
  let pathname = parsed.pathname;
  if (!pathname.endsWith("/")) {
    pathname += "/";
  }
  pathname = pathname
    .replace(/Repair%20and%20Diagnosis\/.*$/i, "")
    .replace(/Parts%20and%20Labor\/.*$/i, "")
    .replace(/Repair and Diagnosis\/.*$/i, "")
    .replace(/Parts and Labor\/.*$/i, "");
  if (!pathname.endsWith("/")) {
    pathname += "/";
  }
  const segments = pathname.split("/").filter(Boolean);
  if (segments.length < 3) {
    return null;
  }
  return `${CHARM_ORIGIN}${pathname}`;
}

export function resolveBuiltInCharmUrl(libraryKeyOrVehicle: string): string | null {
  const trimmed = libraryKeyOrVehicle.trim();
  if (!trimmed) return null;

  if (trimmed.toLowerCase().startsWith("https://")) {
    return normalizeCharmVehicleBaseUrl(trimmed);
  }

  const lower = trimmed.toLowerCase();
  const matchesCl600 =
    (lower.includes("2003") && /cl\s*-?\s*600/.test(lower)) ||
    lower.includes("215.376") ||
    lower.includes("275.950");

  if (matchesCl600) {
    return CL600_2003_CHARM_URL;
  }

  return null;
}

export function extractMainHtml(html: string): string {
  const openMatch = /<div\b[^>]*class=['"]main['"][^>]*>/i.exec(html);
  if (!openMatch) return html;
  const start = openMatch.index + openMatch[0].length;
  const rest = html.slice(start);
  const footerIdx = rest.search(
    /<\/div>\s*<div\b[^>]*class=['"][^'"]*footer[^'"]*['"]/i
  );
  if (footerIdx >= 0) {
    return rest.slice(0, footerIdx);
  }
  const bodyEnd = rest.search(/<\/body>/i);
  return bodyEnd >= 0 ? rest.slice(0, bodyEnd) : rest;
}

export function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, num) => {
      const code = Number.parseInt(num, 10);
      return Number.isFinite(code) && code > 0 ? String.fromCharCode(code) : " ";
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 ? String.fromCharCode(code) : " ";
    });
}

export function htmlToCleanText(htmlFragment: string): string {
  let text = htmlFragment
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<button\b[^>]*>[\s\S]*?<\/button>/gi, " ")
    .replace(/<div\b[^>]*class=['"]oxe-image['"][^>]*>[\s\S]*?<\/div>/gi, " ")
    .replace(/<img\b[^>]*>/gi, " ")
    .replace(/<(br|hr)\b[^>]*\/?>/gi, "\n")
    .replace(/<\/(p|div|tr|li|h[1-6]|blockquote)>/gi, "\n")
    .replace(/<\/(td|th)>/gi, " | ")
    .replace(/<\/?(b|strong|i|em|u|span|a|small|sub|sup)\b[^>]*>/gi, "")
    .replace(/<[^>]+>/g, " ");

  text = decodeHtmlEntities(text);
  return text
    .replace(/\r/g, "")
    .replace(/[ \t\f\v]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function parseCharmLinks(mainHtml: string, baseUrl: string): CharmLink[] {
  const results: CharmLink[] = [];
  const seen = new Set<string>();
  const anchorRe = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;

  let baseParsed: URL;
  try {
    baseParsed = new URL(baseUrl);
  } catch {
    return [];
  }

  let m: RegExpExecArray | null;
  while ((m = anchorRe.exec(mainHtml)) !== null) {
    const attrs = m[1] ?? "";
    const hrefMatch = /\bhref\s*=\s*['"]([^'"]+)['"]/i.exec(attrs);
    if (!hrefMatch) continue;
    const rawHref = hrefMatch[1].trim();
    if (
      !rawHref ||
      rawHref.startsWith("#") ||
      rawHref.toLowerCase().startsWith("javascript:")
    ) {
      continue;
    }

    let resolved: URL;
    try {
      resolved = new URL(rawHref, baseParsed);
    } catch {
      continue;
    }

    if (
      resolved.protocol !== "https:" ||
      resolved.hostname.toLowerCase() !== "charm.li"
    ) {
      continue;
    }

    const lowerPath = resolved.pathname.toLowerCase();
    if (
      lowerPath === "/" ||
      RESERVED_TOP_PREFIXES.some((prefix) => lowerPath.startsWith(prefix))
    ) {
      continue;
    }

    const absUrl = resolved.href;
    if (seen.has(absUrl)) continue;
    seen.add(absUrl);

    const innerTitle = decodeHtmlEntities(
      (m[2] ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()
    );
    const relativePath = resolved.href.startsWith(baseParsed.href)
      ? resolved.href.slice(baseParsed.href.length)
      : resolved.pathname.replace(/^\//, "");

    results.push({
      url: absUrl,
      relativePath,
      title: innerTitle || safeDecodeSegment(relativePath),
    });
  }

  return results;
}

function safeDecodeSegment(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function tokenizeText(input: string): string[] {
  const cleaned = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  if (!cleaned) return [];
  return cleaned
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
}

export function expandDiagnosticTokens(rawTokens: string[]): string[] {
  const expanded = new Set<string>();
  for (const t of rawTokens) {
    const syns = AUTOMOTIVE_SYNONYMS[t];
    if (syns) {
      for (const s of syns) {
        if (!rawTokens.includes(s)) {
          expanded.add(s);
        }
      }
    }
  }
  return Array.from(expanded);
}

export function scoreTocEntry(
  entry: { relativePath: string; title: string },
  queryTokens: string[],
  expandedTokens: string[],
  options?: { excludeAbc?: boolean }
): number {
  const decodedPath = safeDecodeSegment(entry.relativePath);
  const segments = decodedPath.split("/").filter(Boolean);
  const leafSegment = segments[segments.length - 1] ?? entry.title;

  const pathTokenSet = new Set(tokenizeText(`${decodedPath} ${entry.title}`));
  const leafTokenSet = new Set(tokenizeText(`${leafSegment} ${entry.title}`));

  const lowerPath = decodedPath.toLowerCase();
  if (
    options?.excludeAbc &&
    (lowerPath.includes("suspension control ( automatic - electronic )") ||
      lowerPath.includes("active body control") ||
      lowerPath.includes("pulsation damper") ||
      lowerPath.includes("accumulator"))
  ) {
    return -10;
  }

  let score = 0;
  let exactHits = 0;

  for (const q of queryTokens) {
    if (pathTokenSet.has(q)) {
      score += 3.0;
      exactHits += 1;
    }
    if (leafTokenSet.has(q)) {
      score += 1.8;
    }
  }

  for (const syn of expandedTokens) {
    if (pathTokenSet.has(syn)) {
      score += 1.0;
    }
    if (leafTokenSet.has(syn)) {
      score += 0.6;
    }
  }

  if (score <= 0) return 0;

  if (
    lowerPath.includes("testing and inspection") ||
    lowerPath.includes("symptom") ||
    lowerPath.includes("technical service bulletins")
  ) {
    score += 1.25;
  } else if (
    lowerPath.includes("description and operation") ||
    lowerPath.includes("service and repair") ||
    lowerPath.includes("specifications")
  ) {
    score += 0.7;
  }

  const wantsElectrical = queryTokens.some((t) =>
    ["relay", "fuse", "diagram", "wiring", "connector", "pinout", "module", "sensor", "code", "dtc"].includes(t)
  );
  if (!wantsElectrical) {
    if (lowerPath.startsWith("relays and modules/") || lowerPath.includes("/relays and modules")) {
      score -= 2.2;
    }
    if (lowerPath.startsWith("diagrams/") || lowerPath.includes("/diagrams/")) {
      score -= 1.8;
    }
    if (lowerPath.includes("/tools and equipment/")) {
      score -= 1.5;
    }
  }

  // Slight preference when multiple distinct query tokens hit
  if (exactHits >= 2) {
    score += exactHits * 0.6;
  }

  return score;
}

async function fetchCharmHtml(url: string, timeoutMs = 8000): Promise<string> {
  const res = await fetch(url, {
    headers: {
      "User-Agent": USER_AGENT,
      Accept: "text/html,application/xhtml+xml",
    },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    throw new Error(`Operation CHARM returned HTTP ${res.status}`);
  }
  return await res.text();
}

async function getDirectoryLinks(url: string): Promise<CharmLink[]> {
  const now = Date.now();
  const cached = dirCache.get(url);
  if (cached && now - cached.fetchedAt < DIR_CACHE_TTL_MS) {
    return cached.links;
  }

  const html = await fetchCharmHtml(url, 8000);
  const main = extractMainHtml(html);
  const links = parseCharmLinks(main, url);

  if (dirCache.size >= 40) {
    const oldest = dirCache.keys().next().value;
    if (oldest) dirCache.delete(oldest);
  }
  dirCache.set(url, { fetchedAt: now, links });
  return links;
}

function normalizeMakeForMatch(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export async function discoverCharmVehicles(params: {
  make: string;
  year: string;
  model?: string;
}): Promise<CharmVehicleMatch[]> {
  const rawMake = normalizeMakeForMatch(params.make);
  const year = params.year.trim().match(/\b(19\d{2}|20\d{2})\b/)?.[1] ?? "";
  if (!rawMake || !year) return [];

  const makes = await getDirectoryLinks(`${CHARM_ORIGIN}/`);
  const candidateTargets = [rawMake, ...(MAKE_ALIASES[rawMake] ?? [])];

  let matchedMake: CharmLink | undefined = makes.find((m) =>
    candidateTargets.includes(normalizeMakeForMatch(m.title))
  );
  if (!matchedMake) {
    matchedMake = makes.find((m) => {
      const mt = normalizeMakeForMatch(m.title);
      return candidateTargets.some((c) => mt.includes(c) || c.includes(mt));
    });
  }
  if (!matchedMake) return [];

  const yearUrl = new URL(`${encodeURIComponent(year)}/`, matchedMake.url).href;
  let vehicleLinks: CharmLink[];
  try {
    vehicleLinks = await getDirectoryLinks(yearUrl);
  } catch {
    return [];
  }

  const modelNorm = (params.model ?? "").trim();
  const modelTokens = tokenizeText(
    modelNorm.replace(/([a-zA-Z]+)(\d+)/g, "$1 $2")
  );
  const compactModel = modelNorm.toLowerCase().replace(/[^a-z0-9]/g, "");

  const scored = vehicleLinks.map((v) => {
    const decodedLabel = safeDecodeSegment(v.title);
    const labelTokens = tokenizeText(
      decodedLabel.replace(/([a-zA-Z]+)(\d+)/g, "$1 $2")
    );
    const compactLabel = decodedLabel.toLowerCase().replace(/[^a-z0-9]/g, "");

    let score = 0;
    if (compactModel && compactLabel.includes(compactModel)) {
      score += 5;
    }
    for (const t of modelTokens) {
      if (labelTokens.includes(t)) score += 2;
      else if (compactLabel.includes(t)) score += 1;
    }
    return {
      label: `${year} ${matchedMake.title} ${decodedLabel}`,
      url: v.url,
      score,
    };
  });

  scored.sort((a, b) => b.score - a.score || a.label.localeCompare(b.label));
  const filtered =
    modelTokens.length > 0 && scored.some((s) => s.score > 0)
      ? scored.filter((s) => s.score > 0)
      : scored;

  return filtered.slice(0, 12);
}

async function getTocEntries(vehicleBaseUrl: string): Promise<TocEntry[]> {
  const now = Date.now();
  const cached = tocCache.get(vehicleBaseUrl);
  if (cached && now - cached.fetchedAt < CACHE_TTL_MS) {
    return cached.entries;
  }

  const tocUrl = `${vehicleBaseUrl}Repair%20and%20Diagnosis/`;
  const html = await fetchCharmHtml(tocUrl, 10000);
  const main = extractMainHtml(html);
  const links = parseCharmLinks(main, tocUrl);

  const entries: TocEntry[] = links.map((link) => {
    const decodedPath = safeDecodeSegment(link.relativePath).replace(/\/+$/, "");
    const segments = decodedPath.split("/").filter(Boolean);
    const leafSegment = segments[segments.length - 1] ?? link.title;
    return {
      ...link,
      decodedPath,
      tokens: tokenizeText(`${decodedPath} ${link.title}`),
      leafTokens: tokenizeText(`${leafSegment} ${link.title}`),
    };
  });

  if (tocCache.size >= MAX_TOC_CACHE) {
    const oldest = tocCache.keys().next().value;
    if (oldest) tocCache.delete(oldest);
  }
  tocCache.set(vehicleBaseUrl, { fetchedAt: now, entries });
  return entries;
}

function looksLikeDirectoryPage(mainHtml: string, subLinks: CharmLink[]): boolean {
  if (
    mainHtml.includes("id='expand-all'") ||
    mainHtml.includes('id="expand-all"') ||
    mainHtml.includes("class='folder-icon'") ||
    mainHtml.includes('class="folder-icon"') ||
    mainHtml.includes("class='li-folder'") ||
    mainHtml.includes('class="li-folder"')
  ) {
    return true;
  }
  if (subLinks.length >= 2) {
    const textOnly = htmlToCleanText(mainHtml.replace(/<a\b[^>]*>[\s\S]*?<\/a>/gi, " "));
    return textOnly.length < 140;
  }
  return false;
}

function rankChildLinks(
  links: CharmLink[],
  queryTokens: string[],
  expandedTokens: string[]
): CharmLink[] {
  return [...links]
    .map((link) => {
      const decoded = safeDecodeSegment(link.relativePath).toLowerCase();
      let score = 0;
      const tokens = new Set(tokenizeText(`${decoded} ${link.title}`));
      for (const q of queryTokens) {
        if (tokens.has(q)) score += 3;
      }
      for (const s of expandedTokens) {
        if (tokens.has(s)) score += 1;
      }
      if (decoded.includes("testing and inspection") || decoded.includes("symptom")) {
        score += 2.5;
      } else if (decoded.includes("technical service bulletins")) {
        score += 2.0;
      } else if (decoded.includes("description and operation")) {
        score += 1.6;
      } else if (decoded.includes("service and repair")) {
        score += 1.2;
      } else if (decoded.includes("specifications")) {
        score += 1.0;
      } else if (decoded.includes("diagrams") || decoded.includes("locations")) {
        score -= 1.0;
      }
      return { link, score };
    })
    .sort((a, b) => b.score - a.score)
    .map((x) => x.link);
}

function buildHumanSourcePath(url: string, vehicleBaseUrl: string): string {
  const stripped = url.startsWith(vehicleBaseUrl)
    ? url.slice(vehicleBaseUrl.length)
    : url.replace(/^https?:\/\/charm\.li\//i, "");
  const clean = safeDecodeSegment(stripped)
    .replace(/^Repair and Diagnosis\/?/i, "")
    .replace(/\/+$/, "");
  return clean.split("/").filter(Boolean).join(" > ") || "Operation CHARM Manual";
}

function stripLeadingHeading(text: string): string {
  const lines = text.split("\n");
  if (lines.length <= 1) return text;
  return lines.slice(1).join("\n").trim();
}

async function resolveLeafSnippets(
  url: string,
  vehicleBaseUrl: string,
  baseScore: number,
  queryTokens: string[],
  expandedTokens: string[],
  depth: number,
  deadlineMs: number,
  visited: Set<string>
): Promise<Array<{ url: string; sourcePath: string; content: string; score: number }>> {
  if (depth > 2 || Date.now() > deadlineMs || visited.has(url)) {
    return [];
  }
  visited.add(url);

  let html: string;
  try {
    const remaining = Math.max(1500, deadlineMs - Date.now());
    html = await fetchCharmHtml(url, Math.min(4500, remaining));
  } catch {
    return [];
  }

  const mainHtml = extractMainHtml(html);
  const subLinks = parseCharmLinks(mainHtml, url);

  if (looksLikeDirectoryPage(mainHtml, subLinks) && subLinks.length > 0 && depth < 2) {
    const rankedChildren = rankChildLinks(subLinks, queryTokens, expandedTokens).slice(
      0,
      2
    );
    const nested = await Promise.all(
      rankedChildren.map((child) =>
        resolveLeafSnippets(
          child.url,
          vehicleBaseUrl,
          baseScore,
          queryTokens,
          expandedTokens,
          depth + 1,
          deadlineMs,
          visited
        )
      )
    );
    return nested.flat();
  }

  const cleanText = htmlToCleanText(mainHtml);
  const bodyAfterHeading = stripLeadingHeading(cleanText);
  if (bodyAfterHeading.length < 70) {
    return [];
  }

  // Re-score lightly using actual content overlap
  const contentTokenSet = new Set(tokenizeText(cleanText.slice(0, 2200)));
  let contentBoost = 0;
  for (const q of queryTokens) {
    if (contentTokenSet.has(q)) contentBoost += 0.9;
  }
  for (const s of expandedTokens) {
    if (contentTokenSet.has(s)) contentBoost += 0.25;
  }

  return [
    {
      url,
      sourcePath: buildHumanSourcePath(url, vehicleBaseUrl),
      content: cleanText.slice(0, 1400),
      score: baseScore + contentBoost,
    },
  ];
}

const ABC_DELETE_QUERY_RE =
  /\b(strutmasters|coilover|coil[- ]?over|coil[- ]?spring|coil conversion|abc[- ]?delete|abc[- ]?bypass|abc[- ]?conversion|abc removed|regular shocks|passive shocks|non-?abc|no abc)\b/i;

export async function searchCharmManual(
  vehicleBaseUrl: string,
  query: string,
  matchCount = 6
): Promise<WorkshopSnippet[]> {
  const normalizedBase = normalizeCharmVehicleBaseUrl(vehicleBaseUrl);
  const trimmedQuery = query.trim();
  if (!normalizedBase || !trimmedQuery) return [];

  const excludeAbc = ABC_DELETE_QUERY_RE.test(trimmedQuery);
  const rawTokens = tokenizeText(trimmedQuery);
  const queryTokens = excludeAbc
    ? rawTokens.filter(
        (t) => !["abc", "strutmasters", "coilover", "delete", "removed"].includes(t)
      )
    : rawTokens;
  const expandedTokens = expandDiagnosticTokens(queryTokens).filter(
    (t) => !excludeAbc || !["accumulator", "damper"].includes(t)
  );

  if (queryTokens.length === 0 && expandedTokens.length === 0) {
    return [];
  }

  const entries = await getTocEntries(normalizedBase);
  const scored = entries
    .map((entry) => ({
      entry,
      score: scoreTocEntry(entry, queryTokens, expandedTokens, { excludeAbc }),
    }))
    .filter((item) => item.score > 0.5)
    .sort((a, b) => b.score - a.score);

  // Deduplicate cross-referenced identical leaf subtrees (e.g. Sensors/X vs Engine/Sensors/X)
  const picked: Array<{ entry: TocEntry; score: number }> = [];
  const seenSignatures = new Set<string>();
  for (const item of scored) {
    const parts = item.entry.decodedPath.split("/").filter(Boolean);
    const signature = parts.slice(-2).join("/").toLowerCase();
    if (seenSignatures.has(signature)) continue;
    seenSignatures.add(signature);
    picked.push(item);
    if (picked.length >= 8) break;
  }

  const deadlineMs = Date.now() + 8500;
  const visited = new Set<string>();

  const resolvedGroups = await Promise.all(
    picked.map((p) =>
      resolveLeafSnippets(
        p.entry.url,
        normalizedBase,
        p.score,
        queryTokens,
        expandedTokens,
        0,
        deadlineMs,
        visited
      )
    )
  );

  const leaves = resolvedGroups.flat();
  leaves.sort((a, b) => b.score - a.score);

  const uniqueLeaves: typeof leaves = [];
  const seenUrls = new Set<string>();
  for (const leaf of leaves) {
    if (seenUrls.has(leaf.url)) continue;
    seenUrls.add(leaf.url);
    uniqueLeaves.push(leaf);
    if (uniqueLeaves.length >= Math.min(Math.max(matchCount, 1), 10)) break;
  }

  const maxScore = uniqueLeaves[0]?.score || 1;
  return uniqueLeaves.map((leaf, idx) => ({
    id: idx + 1,
    source_path: leaf.sourcePath,
    chunk_index: 0,
    content: leaf.content,
    similarity: Number(
      Math.min(0.98, Math.max(0.55, 0.55 + (leaf.score / maxScore) * 0.43)).toFixed(3)
    ),
    url: leaf.url,
  }));
}
