export const briefingTopic = 'automatyzacja instagrama';
function decode(value: string) {
  return value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]*>/g, '').replace(/&(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-f]+);/gi, entity => {
    const named: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'" };
    if (named[entity]) return named[entity];
    const number = entity.startsWith('&#x') ? parseInt(entity.slice(3), 16) : parseInt(entity.slice(2), 10);
    return number > 0 && number <= 0x10ffff ? String.fromCodePoint(number) : '';
  }).trim();
}
export function parseBriefingNews(xml: string, now = new Date()) {
  if (!/<rss[\s>]/i.test(xml) || /<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error('Niepoprawny RSS.');
  const items = [...xml.matchAll(/<item[\s>][\s\S]*?<\/item>/gi)].map(match => {
    const field = (tag: string) => decode(match[0].match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i'))?.[1] || '');
    return { title: field('title'), service: field('source'), date: field('pubDate'), link: field('link') };
  }).filter(item => {
    const date = Date.parse(item.date);
    try { const url = new URL(item.link); return item.title && item.service && ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password && date <= now.getTime() && date >= now.getTime() - 7 * 86400000; } catch { return false; }
  }).sort((a,b) => Date.parse(b.date) - Date.parse(a.date));
  return items.filter((item,index) => items.findIndex(other => other.link === item.link) === index).slice(0,3);
}
