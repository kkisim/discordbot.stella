const channels = require('./channels');
const { member } = require('./personal');
const axios = require('axios');

const profiles = channels;
const day = now => new Date(now + 32400000).toISOString().slice(0,10);

function events(now = Date.now()) {
  const today = day(now);
  const list = [];
  for (const p of profiles) {
    for (const [date, birthday] of [[p.birthday,true],[p.debut.slice(5),false]]) {
      const year = Number(today.slice(0,4)) + Number(date < today.slice(5));
      const days = (Date.parse(year + '-' + date) - Date.parse(today)) / 86400000;
      const title = birthday ? '생일' : (year - Number(p.debut.slice(0,4))) + '주년';
      list.push({ days, date, name:p.name, title });
    }
  }
  return list.sort((a,b) => a.days - b.days);
}

function profile(name) {
  const p = profiles.find(c => c.id === member(name)?.id);
  if (!p) return '예시　!프로필 히나';
  const links = [
    ['치지직', 'https://chzzk.naver.com/' + p.id],
    ['YouTube','https://www.youtube.com/channel/' + p.youtube],
    ['팬카페','https://cafe.naver.com/tteokbokk1'],
  ];
  if (p.x) links.push(['X','https://x.com/' + p.x]);
  if (p.slug) links.push(['소개','https://stellive.me/' + p.slug]);
  return { content: '**' + p.name + '**　🎂 ' + p.birthday + '　·　첫 방송 ' + p.debut,
    components: [{type:1,components:links.map(([label,url])=>({type:2,style:5,label,url}))}] };
}

function parseFeed(xml) {
  if (!xml.includes('</feed>')) throw Error('Invalid feed');
  return [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map(([,entry]) => ({
    id: entry.match(/<yt:videoId>([\w-]{11})<\/yt:videoId>/)?.[1],
    at: Date.parse(entry.match(/<published>([^<]+)<\/published>/)?.[1]),
  })).filter(v=>v.id && Number.isFinite(v.at)).sort((a,b)=>a.at-b.at);
}
async function feed(p) {
  const { data } = await axios.get('https://www.youtube.com/feeds/videos.xml', {
    params:{ channel_id:p.youtube }, signal:AbortSignal.timeout(8000), maxContentLength:2000000,
  });
  return parseFeed(data);
}

async function extras(client, state, save, report, now = Date.now(), load = feed) {
  const guilds = [...client.guilds.cache.values()];
  const target = (g,k) => g.channels.cache.get(state[g.id]?.[k]);
  for (const guild of guilds) {
    const channel = target(guild,'calendar');
    const config = state[guild.id];
    if (!channel?.isSendable() || config.celebrated === day(now)) continue;
    const today = events(now).filter(e=>!e.days);
    if (!today.length) continue;
    try {
      await channel.send({content: today.map(e=>'🎉 **' + e.name + '** ' + e.title + ' 축하합니다!').join('\n'), allowedMentions:{parse:[]}});
      if (target(guild,'calendar') === channel) state[guild.id].celebrated = day(now);
      save();
    } catch (error) { report(error); }
  }
  for (const p of profiles) {
    const subs = guilds.filter(g=>target(g,'youtube')?.isSendable());
    if (!subs.length) return;
    let videos;
    try { videos = await load(p); } catch (error) { report(error); continue; }
    for (const guild of subs) {
      const channel = target(guild,'youtube');
      if (!channel?.isSendable()) continue;
      const last = state[guild.id].videos ??= {};
      if (!last[p.id]) {
        last[p.id] = { at:now, ids:videos.map(v=>v.id) };
        save();
        continue;
      }
      const cursor = last[p.id];
      const fresh = videos.filter(v=>v.at >= cursor.at && !cursor.ids.includes(v.id)).slice(-3);
      try {
        for (const v of fresh) {
          if (target(guild,'youtube') !== channel) break;
          await channel.send({content:'▶ **' + p.name + '** 새 영상　<https://youtu.be/' + v.id + '>',allowedMentions:{parse:[]}});
          cursor.at = v.at;
          cursor.ids = [...cursor.ids, v.id].slice(-25);
          save();
        }
      } catch (error) { report(error); }
    }
  }
}
module.exports = { profiles, day, events, profile, parseFeed, feed, extras };
