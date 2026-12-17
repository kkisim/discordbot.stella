const channels = require('./channels');
const { describe } = require('./live');
const week = 7 * 86400000;
function stamp(value) {
  if (typeof value !== 'string') return NaN;
  return Date.parse(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(value)
    ? value.replace(' ', 'T') + '+09:00' : value);
}
function duration(ms) {
  const minutes = Math.floor(Math.max(ms,0) / 60000);
  return Math.floor(minutes / 60) + '시간 ' + minutes % 60 + '분';
}

function track(state, result, now = Date.now()) {
  const history = state.history ??= [];
  for (const ch of channels) {
    if (result.errors.has(ch.id)) continue;
    const live = result.found.get(ch.id);
    const prev = history.find(h=>h.id === ch.id && !h.end);
    if (prev && prev.liveId !== live?.liveId) {
      const close = result.closed?.get(ch.id);
      const end = close?.openDate === prev.liveId ? stamp(close.closeDate) : NaN;
      const limit = Math.min(now, stamp(live?.liveId) || now);
      prev.end = end >= prev.start && end <= limit ? end : Math.max(prev.start, Math.min(limit, prev.seen + 60000));
    }
    if (!live) continue;
    if (prev?.liveId === live.liveId) prev.seen = now;
    else {
      const existing = history.find(h=>h.id === ch.id && h.liveId === live.liveId);
      if (existing) { delete existing.end; existing.seen = now; }
      else history.push({ id:ch.id, liveId:live.liveId, start:Math.min(stamp(live.liveId) || now, now), seen:now });
    }
  }
  state.history = history.filter(h=>!h.end || h.end >= now - week);
}

function statistics(state, now = Date.now()) {
  const lines = channels.map(ch=>{
    const sessions = (state.history || []).filter(h=>h.id === ch.id && (h.end || h.seen) >= now - week);
    const total = sessions.reduce((sum,h)=>sum + Math.max(0, (h.end || h.seen) - Math.max(h.start,now-week)),0);
    return { total, count:sessions.length, name:ch.name };
  }).filter(row=>row.count).sort((a,b)=>b.total-a.total);
  return ['**최근 7일 · 관측된 방송**', ...lines.map(r=>r.name + '　' + r.count + '회 · ' + duration(r.total)),
    lines.length ? '-# 미관측 방송은 제외하며 일부 종료 시각은 추정치입니다.' : '아직 관측한 방송이 없습니다.'].join('\n');
}

async function refresh(config, channel, state, result, save, report, now = Date.now()) {
  for (const [id, ref] of Object.entries(config.active || {})) {
    if (ref.channel !== channel.id || result.errors.has(id)) continue;
    const live = result.found.get(id);
    const ongoing = live?.liveId === ref.liveId;
    if (ongoing && now - ref.edited < 300000) continue;
    const ch = channels.find(c=>c.id === id);
    if (!ch) continue;
    const session = state.history?.find(h=>h.id === id && h.liveId === ref.liveId);
    const start = session?.start || stamp(ref.liveId) || now;
    const end = session?.end || now;
    const elapsed = duration((ongoing ? now : end) - start);
    const content = ongoing ? describe(ch,live) + '\n⏱ ' + elapsed :
      '⚪ **' + ch.name + ' 방송 종료**\n<t:' + Math.floor(start/1000) + ':t> ~ <t:' + Math.floor(end/1000) + ':t> · 약 ' + elapsed;
    const components = [{type:1,components:[{type:2,style:5,label:ongoing?'방송 보기':'채널 보기',
      url:'https://chzzk.naver.com/' + (ongoing?'live/':'') + id}]}];
    try {
      const payload = { content, components, allowedMentions:{parse:[]} };
      if (!ongoing) Object.assign(payload,{embeds:[],attachments:[]});
      else if (ref.rich) {
        // 기존 썸네일 첨부 파일은 유지합니다.
        payload.content = '🔴 **' + ch.name + '** · ' + elapsed;
        payload.embeds = [{ title:String(live.liveTitle || ch.name).slice(0,200),
          url:components[0].components[0].url, color:0x00c995,
          description: String(live.liveCategoryValue || '기타') + ' · ' + (live.concurrentUserCount ?? 0) + '명',
          ...(ref.image && {image:{url:ref.image}}) }];
      }
      await channel.messages.edit(ref.message,payload);
      if (ongoing) ref.edited = now;
      else delete config.active[id];
      save();
    } catch (error) {
      if (error.code === 10008) { delete config.active[id]; save(); }
      else report(error);
    }
  }
}
module.exports = { track, statistics, refresh, stamp };
