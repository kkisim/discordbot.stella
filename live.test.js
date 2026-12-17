const test = require('node:test');
const assert = require('node:assert/strict');
const { listLives, notify, pages, describe } = require('./src/live');
const channels = require('./src/channels');
const ch = channels[0];
const live = { channelId: ch.id, liveId: 12, liveTitle: '가'.repeat(300) };
test('채널별 상태 판별과 실패 격리', async () => {
  const result = await listLives(id => {
    if (id === ch.id) return { channelId: id, status: 'OPEN', openDate: 'today' };
    if (id === channels[1].id) return { channelId: id, status: 'CLOSE', concurrentUserCount: 100 };
    if (id === channels[2].id) throw Error('timeout');
    return { channelId: 'other', status: 'OPEN', openDate: 'today' };
  });
  assert.equal(result.found.size, 1);
  assert.equal(result.found.get(ch.id).liveId, 'today');
  assert.equal(result.errors.size, channels.length - 2);
});
test('실패 재시도와 재시작 후 중복 방지 및 다음 방송 알림', async () => {
  let sent = {};
  const lives = new Map([[ch.id, live]]);
  await assert.rejects(notify(sent, lives, async () => { throw Error(); }, () => {}));
  assert.deepEqual(sent, {});
  let count = 0;
  const run = () => notify(sent, lives, () => count++, () => { sent = structuredClone(sent); });
  await run();
  await run();
  assert.equal(count, 1);
  lives.set(ch.id, { ...live, liveId: 13 });
  await run();
  assert.equal(count, 2);
});
test('긴 방송 목록 분할', () => {
  const lines = channels.map(c => describe(c, live));
  const result = pages(lines);
  assert.ok(result.every(p => p.length <= 2000));
  assert.equal(result.join('\n'), lines.join('\n'));
});
test('방송 중인 멤버만 카드로 표시하고 이미지 실패 시 링크 유지', async () => {
  const { liveCards } = require('./src/cards');
  const lives = new Map(channels.slice(0, 2).map(c => [c.id, { liveTitle: '방송' }]));
  const cards = await liveCards(lives, async id => {
    if (id !== ch.id) throw Error('timeout');
    return 'https://example.org/live.jpg';
  });
  assert.equal(cards.length, 2);
  assert.equal(cards[0].thumbnail.url, 'https://example.org/live.jpg');
  assert.equal(cards[1].thumbnail, undefined);
  assert.equal(cards[1].url, 'https://chzzk.naver.com/live/' + channels[1].id);
});
test('방송 알림은 큰 이미지와 시청 버튼, 목록은 작은 미리보기', async () => {
  const { announcement, liveCards } = require('./src/cards');
  const info = { liveTitle: '별빛 라이브' };
  const payload = await announcement(ch, info, async () => 'https://example.org/live.jpg');
  assert.equal(payload.embeds[0].image.url, 'https://example.org/live.jpg');
  assert.equal(payload.components[0].components[0].url, 'https://chzzk.naver.com/live/' + ch.id);
  const [card] = await liveCards(new Map([[ch.id, info]]));
  assert.ok(card.thumbnail);
  assert.equal(card.image, undefined);
});
test('Discord 4014 안내 및 알 수 없는 오류 원문 숨김', () => {
  const { diagnostic } = require('./src/diagnostic');
  assert.match(diagnostic(Error('Used disallowed intents')), /4014.*Message Content Intent/);
  assert.doesNotMatch(diagnostic(Error('private value')), /private value/);
});
test('알림 한 건이 실패해도 다음 멤버는 전송하고 실패한 건만 재시도', async () => {
  const sent = {};
  const lives = new Map(channels.slice(0, 2).map(c => [c.id, live]));
  await assert.rejects(notify(sent, lives, async c => {
    if (c === ch) throw Error('timeout');
  }, () => {}));
  assert.equal(sent[channels[1].id], live.liveId);
  const retry = [];
  await notify(sent, lives, c => retry.push(c.id), () => {});
  assert.deepEqual(retry, [ch.id]);
});
test('배너 첨부, 두 개의 큰 방송 화면, 마지막 페이지와 버튼', async () => {
  const { board, navigation } = require('./src/board');
  const { EmbedBuilder, ActionRowBuilder } = require('discord.js');
  const data = { lives: new Map(channels.slice(0, 3).map(c => [c.id, { ...live }])), errors: new Map(), updated: 123 };
  const build = page => board(data, true, page, { has: () => true }, async id => 'https://example.org/' + id + '.jpg');
  const first = await build(0);
  assert.ok(require('fs').existsSync(first.files[0].attachment));
  assert.equal(first.embeds[0].image.url, 'attachment://stella.png');
  assert.equal(first.embeds.filter(e => e.image).length, 3);
  assert.match(first.embeds[1].description, /오프라인/);
  first.embeds.forEach(e => new EmbedBuilder(e).toJSON());
  first.components.forEach(row => ActionRowBuilder.from(row).toJSON());
  const next = navigation(first.components.at(-1).components[2].custom_id);
  assert.deepEqual(next, { all: true, page: 1 });
  const last = await build(next.page);
  assert.equal(last.components[0].components.length, 1);
  assert.ok(last.components[1].components[2].disabled);
  assert.equal(navigation('other:all:1:next'), undefined);
  data.lives.clear();
  assert.equal((await build(7)).components.length, 1);
});
test('이미지 권한이나 미리보기가 없어도 시청 버튼 제공', async () => {
  const { board } = require('./src/board');
  const data = { lives: new Map([[ch.id, { ...live }]]), errors: new Map(), updated: 123 };
  for (const rich of [true, false]) {
    const page = await board(data, false, 0, { has: () => rich }, async () => undefined);
    assert.equal(page.components[0].components[0].url, 'https://chzzk.naver.com/live/' + ch.id);
    if (rich) assert.equal(page.files[0].attachment.readUInt16BE(0), 0xffd8);
    else assert.equal(page.files.length, 0);
  }
});

const { member, change, personal, deliver } = require('./src/personal');
test('목록에 전체 멤버와 개인 메뉴 표시', () => {
  const { roster } = require('./src/board');
  const { ActionRowBuilder } = require('discord.js');
  const view = roster({ lives: new Map(), errors: new Map() }, { has: () => true });
  assert.equal(view.components[0].components[0].options.length, channels.length);
  view.components.forEach(row => ActionRowBuilder.from(row).toJSON());
  assert.match(view.embeds.at(-1).description, /히나/);
  assert.equal(member('히나'), ch);
  assert.equal(member('시라유키 히나'), ch);
});
test('즐겨찾기와 DM 분리, 진행 중인 방송 건너뛰기, 재시작 및 해제', async () => {
  let state = {};
  const data = { lives: new Map([[ch.id, live]]), errors: new Map() };
  const log = [];
  const save = () => {};
  const run = () => deliver(state, data.lives, async id => log.push(id), save, assert.fail);
  change(state, save, 'a', 'fav', ch, true, data);
  change(state, save, 'b', 'dm', ch, true, data);
  assert.match(personal(state.users.a, data), /히나/);
  assert.equal(state.users.b.fav, undefined);
  await run();
  assert.deepEqual(log, []);
  data.lives.set(ch.id, { ...live, liveId: 20 });
  await run();
  state = JSON.parse(JSON.stringify(state));
  await run();
  change(state, save, 'b', 'dm', ch, false, data);
  data.lives.set(ch.id, { ...live, liveId: 21 });
  await run();
  assert.deepEqual(log, ['b']);
  assert.equal(state.users.b, undefined);
});
test('오프라인에서 구독 후 DM 실패 시 다른 사용자에게 전달하고 재시도', async () => {
  const state = {};
  const data = { lives: new Map(), errors: new Map() };
  for (const id of ['a', 'b']) change(state, () => {}, id, 'dm', ch, true, data);
  data.lives.set(ch.id, live);
  const log = [];
  const run = now => deliver(state, data.lives, async id => {
    log.push(id);
    if (log.length === 1) throw Error();
  }, () => {}, () => {}, now);
  await run(1000);
  await run(2000);
  await run(65000);
  assert.deepEqual(log, ['a', 'b', 'a']);
});

test('방송 이미지 첨부와 캐시 재사용, 다운로드 실패 시 원본 URL 유지', async () => {
  const { attachPreview } = require('./src/cards');
  const url = 'https://livecloud-thumb.akamaized.net/chzzk/test/image_480.jpg';
  const card = () => ({ url: 'https://chzzk.naver.com/live/' + ch.id, image: { url } });
  const first = card();
  const info = {};
  let calls = 0;
  const download = async () => {
    calls++;
    return { data: Buffer.from([255, 216, 255, 217]) };
  };
  const file = await attachPreview(first, info, download);
  assert.equal(first.image.url, 'attachment://' + file.name);
  await attachPreview(card(), info, download);
  assert.equal(calls, 1);
  const fallback = card();
  assert.equal(await attachPreview(fallback, {}, async () => ({ data: Buffer.from('invalid') })), undefined);
  assert.equal(fallback.image.url, url);
});
test('라이브 그리드 시청자 순 정렬, 6명씩 페이지 이동 및 권한 대체', async () => {
  const { board } = require('./src/board');
  const { loadImage } = require('@napi-rs/canvas');
  const { PermissionFlagsBits } = require('discord.js');
  const data = { lives: new Map(channels.slice(0,10).map((c,i) => [c.id, { concurrentUserCount: i }])), errors: new Map(), updated: 123 };
  const build = (page, attach = true) => board(data, false, page, { has: p => attach || p !== PermissionFlagsBits.AttachFiles }, async () => undefined, false);
  const first = await build(0);
  const img = await loadImage(first.files[0].attachment);
  assert.equal(img.width, 1232);
  assert.equal(img.height, 784);
  assert.deepEqual(first.components.slice(0,2).flatMap(r => r.components.map(b => b.url.split('/').pop())), channels.slice(4,10).reverse().map(c => c.id));
  const next = await build(1);
  assert.equal(next.components[0].components.length, 3);
  assert.equal(next.components[1].components[0].url, 'https://chzzk.naver.com/live/' + channels[0].id);
  assert.equal((await loadImage(next.files[0].attachment)).width, 1232);
  const fallback = await build(0, false);
  assert.equal(fallback.files.length, 0);
  assert.equal(fallback.embeds.length, 3);
});
test('크게 보기와 3열 보기 전환 시 첫 방송 위치와 이미지 크기 유지', async () => {
  const { board, navigation } = require('./src/board');
  const { loadImage } = require('@napi-rs/canvas');
  const data = { lives: new Map(channels.map(c => [c.id, {}])), errors: new Map(), updated: 123 };
  const build = nav => board(data, false, nav.page, { has: () => true }, async () => undefined, nav.zoom);
  const normal = await build({ page: 1, zoom: false });
  assert.equal(normal.content, undefined);
  const initial = await build({ page: 0 });
  assert.equal(initial.content, undefined);
  assert.deepEqual(initial.components[0].components.map(b => b.label), ['01　히나　 ›', '02　강지　 ›']);
  assert.equal((await loadImage(initial.files[0].attachment)).width, 828);
  assert.deepEqual(navigation(normal.components.at(-1).components[2].custom_id), { all: false, zoom: false, page: 2 });
  const toggle = p => navigation(p.components.at(-1).components.at(-1).custom_id);
  const zoom = await build(toggle(normal));
  assert.equal(zoom.components[0].components.length, 2);
  assert.equal(zoom.components[0].components[0].url, normal.components[0].components[0].url);
  assert.equal((await loadImage(zoom.files[0].attachment)).width, 828);
  assert.equal((await loadImage(normal.files[0].attachment)).width, 1232);
  assert.deepEqual(navigation(zoom.components.at(-1).components[2].custom_id), { all:false, zoom:true, page:4 });
  assert.deepEqual(toggle(zoom), { all:false, zoom:false, page:1 });
});
test('시청 버튼 번호와 이름이 이미지 순서와 일치하고 각 방송으로 이동', async () => {
  const { board } = require('./src/board');
  const pair = [channels[5], channels[4]];
  const lives = new Map(pair.map((c,i) => [c.id, { concurrentUserCount: 10-i }]));
  const page = await board({ lives, errors: new Map(), updated: 123 }, false, 0, { has: () => true }, async () => undefined);
  const buttons = page.components[0].components;
  assert.equal(buttons[0].label.length, buttons[1].label.length);
  buttons.forEach((b,i) => {
    assert.ok(b.label.startsWith('0' + (i+1) + '　' + pair[i].name.split(' ').at(-1)));
    assert.equal(b.style, 5);
    assert.equal(b.url, 'https://chzzk.naver.com/live/' + pair[i].id);
  });
});
const { serviceCommand } = require('./src/service');
const { pollNews, enabled, cafeIds, newsIds } = require('./src/news');
test('공식 공지 추출과 팬카페 도메인 제한, 유료 API 기본 차단', () => {
  assert.deepEqual(newsIds('/news/20 /news/2 /news/20'), ['2','20']);
  assert.throws(() => newsIds('error page'));
  assert.deepEqual(cafeIds([
    {link:'http://cafe.naver.com/tteokbokk1/7'},
    {link:'https://cafe.naver.com/other/8'},
    {link:'https://example.net/tteokbokk1/9'},
  ]), ['7']);
  assert.equal(enabled('X', { X_BEARER_TOKEN:'test' }), false);
  assert.equal(enabled('카페', {}), false);
  assert.equal(enabled('공지', { NEWS_DISABLED:'true' }), false);
});
test('관리자 권한, 서버별 공지 시작과 중단, 중복 방지, 누락 재시도', async () => {
  const state = {};
  const sent = [];
  const guild = { id:'1', channels: { cache: new Map([['2', {
    isSendable: () => true, send: p => sent.push(p),
  }]]) } };
  const client = { guilds: { cache: new Map([['1', guild]]) } };
  const command = (content, admin) => serviceCommand({content, guild, channelId:'2', author:{id:'3'},
    member:{permissions:{has:()=>admin}}, channel:{isThread:()=>false}},state,()=>{},{},s=>s);
  const run = ids => pollNews(client, state, {}, ()=>{}, assert.fail, async () => ids);
  command('!소식설정 공지', false);
  assert.equal(state['1'], undefined);
  command('!소식설정 공지', true);
  await run(['2','3']);
  assert.equal(sent.length,0);
  await run(['3','4']);
  await run(['3','4']);
  assert.equal(sent.length,1);
  assert.equal(sent[0].components[0].components[0].url,'https://stellive.me/news/4');
  const channel = guild.channels.cache.get('2');
  const original = channel.send;
  channel.send = () => {throw Error('offline');};
  await pollNews(client,state,{},()=>{},()=>{},async()=>['5']);
  assert.equal(state['1'].news.공지.last,'4');
  channel.send = original;
  await run(['5']);
  assert.equal(sent.length,2);
  command('!소식해제 공지', true);
  await run(['6']);
  assert.equal(sent.length,2);
});
test('내 정보만 삭제하고 저장 실패 시 기존 정보 유지', () => {
  const state = { users:{ a:{fav:{}}, b:{dm:{}} } };
  const run = (content,save) => serviceCommand({content,author:{id:'a'}},state,save,{},s=>s);
  run('!내정보삭제',()=>{});
  assert.ok(state.users.a);
  run('!내정보삭제 확인',()=>{ throw Error(); });
  assert.ok(state.users.a);
  run('!내정보삭제 확인',()=>{});
  assert.deepEqual(Object.keys(state.users),['b']);
});
const { track, refresh, statistics, stamp } = require('./src/history');
const { quietNow } = require('./src/personal');
const { profiles, events, parseFeed, extras } = require('./src/extras');
const { commands, slash, manage, panel } = require('./src/commands');
const storage = require('./src/storage');

test('방송 갱신 및 종료 · 오류 중에는 종료하지 않고 원래 알림을 한 번만 수정', async () => {
  const start = '2026-12-10 23:30:00';
  const now = stamp(start);
  const info = { liveId:start, openDate:start, liveTitle:'방송', concurrentUserCount:100 };
  const state = {};
  const result = { found:new Map([[ch.id,info]]), errors:new Map(), closed:new Map() };
  const config = { active:{[ch.id]:{channel:'1',message:'2',liveId:start,edited:now,rich:true}} };
  const edits = [];
  const channel = {id:'1',messages:{edit:async(id,body)=>edits.push({id,body})}};
  const run = async delta=>{
    track(state,result,now+delta);
    await refresh(config,channel,state,result,()=>{},assert.fail,now+delta);
  };
  await run(0);
  await run(300001);
  assert.equal(edits.length,1);
  assert.match(edits[0].body.embeds[0].description,/100명/);
  result.found.clear();
  result.errors.set(ch.id,'timeout');
  await run(400000);
  assert.equal(edits.length,1);
  result.errors.clear();
  result.closed.set(ch.id,{openDate:start,closeDate:'2026-12-11 00:30:00'});
  await run(3600001);
  await run(3700000);
  assert.equal(edits.length,2);
  assert.equal(edits[1].id,'2');
  assert.match(edits[1].body.content,/방송 종료/);
  assert.match(statistics(state, now+3700000), /1회 · 1시간 0분/);
  assert.match(statistics(state,now+10*86400000), /아직/);
});

test('한국 시간 방해금지 자정 경계 및 시간 종료 후 방송 중인 멤버만 DM', async()=>{
  assert.equal(quietNow([23,7], stamp('2026-12-01 23:00:00')),true);
  assert.equal(quietNow([23,7], stamp('2026-12-02 07:00:00')),false);
  const calls = [];
  const state = {users:{a:{dm:{[ch.id]:{}},quiet:[23,7]}}};
  for (const t of ['01:00:00','08:00:00','08:01:00']) await deliver(state,new Map([[ch.id,live]]), async u=>calls.push(u),()=>{},assert.fail,stamp('2026-12-02 '+t));
  assert.deepEqual(calls,['a']);
});

test('유튜브 영상, 쇼츠, 기념일은 신청한 서버에만 한 번씩', async()=>{
  const now = stamp('2026-01-05 00:00:00');
  assert.equal(profiles.length,channels.length);
  assert.equal(events(now)[0].name, ch.name);
  const videos = parseFeed('<feed><entry><yt:videoId>abc12345678</yt:videoId><published>2026-01-04T15:01:00Z</published></entry></feed>');
  assert.equal(videos.length,1);
  const messages = [];
  const channel = {isSendable:()=>true, send:async p=>messages.push(p.content)};
  const guild = id=>({id,channels:{cache:new Map([['ch',channel]])}});
  const client = {guilds:{cache:new Map([['1',guild('1')],['2',guild('2')]])}};
  const state = {1:{calendar:'ch',youtube:'ch'}};
  const run = (t, feed) => extras(client,state,()=>{},assert.fail,t,async p=>p.id===ch.id ? feed:[]);
  await run(now,[]);
  await run(now+100000,videos);
  await run(now+200000,videos);
  assert.equal(messages.length,2);
  assert.match(messages[0],/히나.*생일/);
  assert.match(messages[1],/abc12345678/);
});

test('슬래시 명령 변환, 관리자 권한, 서로 다른 서버의 설정 분리',async()=>{
  assert.ok(commands.find(c=>c.name==='live'));
  const calls = [];
  await slash({ inGuild:()=>true,commandName:'프로필',options:{data:[{value:'히나'}]},
    deferReply:async()=>{},editReply:async p=>calls.push(p)},async m=>m.reply(m.content));
  assert.equal(calls[0].content,'!프로필 히나');
  const state = {2:{youtube:'other'}};
  const i = {guild:{id:'1'},channelId:'target',values:['youtube'],customId:'admin:on',
    channel:{isThread:()=>false},appPermissions:{has:()=>true},memberPermissions:{has:()=>false},
    reply:async()=>{},update:async()=>{}};
  await manage(i,state,()=>{},{});
  assert.equal(state[1],undefined);
  i.memberPermissions.has=()=>true;
  await manage(i,state,()=>{},{});
  assert.equal(state[1].youtube,'target');
  assert.equal(state[2].youtube,'other');
  assert.match(panel(state[1]).content,/target/);
});

test('서버 설정 백업에서 개인 설정과 통계 제외, 중복 실행 거부',async()=>{
  const data = storage.settings({users:{abc:{}},history:[{}],1:{youtube:'channel',sent:{},channelId:'x'}});
  assert.equal(JSON.stringify(data),'{"1":{"channelId":"x","youtube":"channel"}}');
  const lock = await storage.exclusive(0);
  try { await assert.rejects(storage.exclusive(lock.address().port),{code:'EADDRINUSE'}); }
  finally { lock.close(); }
});
