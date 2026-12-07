export interface Source {
  title: string;
  url: string;
  text: string;
}

const API = 'https://en.wikipedia.org/w/api.php';
const HEADERS = { 'User-Agent': '40for40-crossword/1.0 (https://build40for40.com)' };

/** Plain text of the best few Wikipedia pages for a topic, to ground the puzzle in. */
export async function fetchSources(topic: string, pages = 3, perPage = 14000): Promise<Source[]> {
  const search = new URL(API);
  search.search = new URLSearchParams({
    action: 'query',
    list: 'search',
    srsearch: topic,
    srlimit: String(pages),
    format: 'json',
  }).toString();
  const found = await fetch(search, { headers: HEADERS });
  if (!found.ok) throw new Error(`Wikipedia search answered ${found.status}`);
  const hits = ((await found.json()) as { query?: { search?: { title: string }[] } }).query?.search ?? [];

  const sources: Source[] = [];
  for (const hit of hits) {
    const page = new URL(API);
    page.search = new URLSearchParams({
      action: 'query',
      prop: 'extracts',
      explaintext: '1',
      exsectionformat: 'plain',
      redirects: '1',
      titles: hit.title,
      format: 'json',
    }).toString();
    const res = await fetch(page, { headers: HEADERS });
    if (!res.ok) continue;
    const data = (await res.json()) as { query?: { pages?: Record<string, { extract?: string }> } };
    const extract = Object.values(data.query?.pages ?? {})[0]?.extract?.trim();
    if (!extract) continue;
    sources.push({
      title: hit.title,
      url: `https://en.wikipedia.org/wiki/${encodeURIComponent(hit.title.replace(/ /g, '_'))}`,
      text: extract.slice(0, perPage),
    });
  }
  return sources;
}
