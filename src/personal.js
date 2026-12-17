const channels = require('./channels');
const short = ch => ch.name.split(' ').at(-1);
const label = { fav: '⭐ 즐겨찾기', dm: '🔔 방송 시작 DM' };

function member(name) {
  name = name.replace('아무쿠모','아오쿠모');
  return channels.find(c => short(c) === name || c.name.replaceAll(' ', '') === name.replaceAll(' ', ''));
}

function change(state, save, user, kind, ch, enable, data) {
  const users = state.users ??= {};
  const before = users[user];
  const prefs = before || {};
  const items = { ...prefs[kind] };
  const active = Object.hasOwn(items, ch.id);
  const on = enable ?? !active;
  if (on !== active) {
    if (on && kind === 'dm') {
      if (!data.lives || data.failed || data.errors.has(ch.id)) return '방송 상태를 확인 중이에요. 잠시 후 다시 신청해 주세요.';
      items[ch.id] = { last: data.lives.get(ch.id)?.liveId ?? null };
    } else if (on) items[ch.id] = true;
    else delete items[ch.id];
    users[user] = { ...prefs, [kind]: items };
    if (!Object.keys(users[user].fav || {}).length && !Object.keys(users[user].dm || {}).length && !users[user].quiet) delete users[user];
    try { save(); } catch {
      if (before) users[user] = before;
      else delete users[user];
      return '저장하지 못했어요. 잠시 후 다시 시도해 주세요.';
    }
  }
  return label[kind] + ' · ' + ch.name + (on ? ' 등록 완료' : ' 해제 완료') +
    (on && kind === 'dm' ? '\n다음 방송부터 알려드려요. 서버 멤버의 DM을 허용해 주세요.' : '');
}

function menu(kind) {
  return { type: 1, components: [{
    type: 3, custom_id: 'personal:' + kind, placeholder: label[kind] + ' 추가 / 해제',
    options: channels.map(c => ({ label: c.name, value: c.id })),
  }] };
}

function personal(prefs = {}, data) {
  const lines = ['## 내 즐겨찾기와 알림'];
  for (const kind of ['fav', 'dm']) {
    const selected = channels.filter(c => prefs[kind]?.[c.id]);
    lines.push('**' + label[kind] + '**');
    lines.push(selected.map(c => {
      const live = data.lives?.has(c.id);
      const status = !data.lives || data.errors.has(c.id) ? '❔' : live ? '🔴' : '⚪';
      return status + (live ? '[' + short(c) + '](https://chzzk.naver.com/live/' + c.id + ')' : short(c));
    }).join('　') || '등록한 멤버가 없어요.');
  }
  return lines.join('\n');
}

function controls() {
  return [menu('fav'), menu('dm'), { type: 1, components: [
    { type: 2, style: 2, custom_id: 'personal:show', label: '내 즐겨찾기와 알림 보기' },
  ] }];
}

function quietNow(range, now) {
  if (!range) return false;
  const hour = new Date(now + 32400000).getUTCHours();
  const [start,end] = range;
  return start < end ? hour >= start && hour < end : hour >= start || hour < end;
}

async function deliver(state, lives, send, save, report, now = Date.now()) {
  for (const user of Object.keys(state.users || {})) {
    for (const ch of channels) {
      if (quietNow(state.users[user]?.quiet, now)) break;
      const item = state.users[user]?.dm?.[ch.id];
      const live = lives.get(ch.id);
      if (!item || !live || item.last === live.liveId || item.retryAt > now) continue;
      try {
        await send(user, ch, live);
        item.last = live.liveId;
        delete item.retryAt;
      } catch (error) {
        item.retryAt = now + (error.code === 50007 ? 3600000 : 60000);
        report(error);
      }
      save();
    }
  }
}
module.exports = { member, change, personal, controls, deliver, quietNow };
