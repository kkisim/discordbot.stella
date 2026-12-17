const axios = require('axios');
const sources = {
  공지: { label: '스텔라이브 공식 홈페이지', url: 'https://stellive.me/news' },
  X: { label: '스텔라이브 공식 X', url: 'https://x.com/StelLive_kr' },
  카페: { label: '팬카페 공개 검색 결과 · 작성자 미확인', url: 'https://cafe.naver.com/tteokbokk1' },
};
const numeric = id => /^\d{1,24}$/.test(id);
const clean = ids => [...new Set(ids.filter(numeric))].sort((a,b) => a.length - b.length || a.localeCompare(b));
function newsIds(html) {
  const ids = clean(Array.from(html.matchAll(/\/news\/(\d+)\b/g), m => m[1]));
  if (!ids.length) throw Error('News format');
  return ids;
}
function cafeIds(items) {
  return clean(items.map(item => /^https?:\/\/(?:m\.)?cafe\.naver\.com\/tteokbokk1\/(\d+)(?:[?#].*)?$/i.exec(item.link)?.[1]));
}
function enabled(key, env) {
  if (env.NEWS_DISABLED === 'true') return false;
  if (key === 'X') return env.X_ENABLED === 'true' && !!env.X_BEARER_TOKEN;
  if (key === '카페') return env.CAFE_ENABLED === 'true' && !!env.NAVER_CLIENT_ID && !!env.NAVER_CLIENT_SECRET;
  return key === '공지';
}
async function get(url, headers = {}, params = {}) {
  const { data } = await axios.get(url, { headers, params, timeout: 8000,
    signal: AbortSignal.timeout(10000), maxRedirects: 0, maxContentLength: 2000000 });
  return data;
}
let account;
async function fetchIds(key, env, since) {
  if (!enabled(key, env)) throw Error('Disabled');
  if (key === '공지') return newsIds(await get(sources.공지.url));
  if (key === '카페') {
    const result = await get('https://openapi.naver.com/v1/search/cafearticle.json', {
      'X-Naver-Client-Id': env.NAVER_CLIENT_ID, 'X-Naver-Client-Secret': env.NAVER_CLIENT_SECRET,
    }, { query: '스텔라이브 공지', sort: 'date', display: 100 });
    return cafeIds(result.items);
  }
  const headers = { Authorization: 'Bearer ' + env.X_BEARER_TOKEN };
  if (!account) {
    const result = await get('https://api.x.com/2/users/by/username/StelLive_kr', headers);
    if (!numeric(result.data?.id)) throw Error('Account');
    account = result.data.id;
  }
  const result = await get('https://api.x.com/2/users/' + account + '/tweets', headers,
    { exclude: 'replies,retweets', max_results: 10, since_id: since && since !== '0' ? since : undefined });
  if (result.errors?.length || !result.meta) throw Error('Timeline');
  return clean((result.data || []).map(post => post.id));
}

function message(key, id) {
  const source = sources[key];
  const url = source.url + (key === 'X' ? '/status/' : '/') + id;
  return { content: '**' + source.label + '** · 새 글\n-# 비공식 팬봇',
    allowedMentions: { parse: [] },
    components: [{ type: 1, components: [{ type: 2, style: 5, label: '원문 열기', url }] }] };
}

async function update(sub, ids, send, save) {
  if (sub.last === undefined) {
    sub.last = ids.at(-1) || '0';
    save();
    return;
  }
  for (const id of ids.filter(id => BigInt(id) > BigInt(sub.last)).slice(-3)) {
    await send(id);
    sub.last = id;
    save();
  }
}

async function pollNews(client, state, env, save, report, load = fetchIds) {
  for (const key of Object.keys(sources)) {
    if (!enabled(key, env)) continue;
    const targets = [];
    for (const guild of client.guilds.cache.values()) {
      const sub = state[guild.id]?.news?.[key];
      if (sub) targets.push({ guild, sub });
    }
    if (!targets.length) continue;
    try {
      const since = clean(targets.map(t => t.sub.last || '0'))[0];
      const ids = await load(key, env, since);
      for (const { guild, sub } of targets) {
        if (state[guild.id]?.news?.[key] !== sub) continue;
        const channel = guild.channels.cache.get(sub.channel);
        if (!channel?.isSendable()) continue;
        await update(sub, ids, async id => {
          if (state[guild.id]?.news?.[key] !== sub) throw Error('Destination changed');
          await channel.send(message(key, id));
        }, save).catch(report);
      }
    } catch (error) { report(error); }
  }
}
module.exports = { sources, enabled, fetchIds, newsIds, cafeIds, update, pollNews };
