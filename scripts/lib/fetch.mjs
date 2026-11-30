const UA = "riftbound-personal-tracker";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function fetchJson(url) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { headers: { "User-Agent": UA } });
      if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
      const json = await res.json();
      if (url.includes("tcgcsv.com")) await sleep(300); // TCGCSV asks for a pause between requests
      return json;
    } catch (e) {
      if (attempt >= 3) throw e;
      await sleep(2000 * attempt);
    }
  }
}
