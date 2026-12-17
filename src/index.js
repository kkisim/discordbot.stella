const path = require('node:path');
const root = path.resolve(__dirname, '..');
require('dotenv').config({ quiet: true, path: path.join(root, '.env') });
const { diagnostic } = require('./diagnostic');
const { member, change, personal, controls, deliver } = require('./personal');
const { board, navigation, roster } = require('./board');
const { announcement } = require('./cards');

const { setTimeout: sleep } = require('node:timers/promises');
const axios = require('axios');
const { Client, GatewayIntentBits, Events, PermissionFlagsBits } = require('discord.js');
const channels = require('./channels');
const { listLives, describe, notify } = require('./live');
const env = process.env;
const { serviceCommands, serviceCommand } = require('./service');
const { pollNews } = require('./news');

async function newsLoop() {
  try { await pollNews(client, state, env, save, report); }
  catch (error) { report(error); }
  finally { setTimeout(newsLoop, 600000); }
}
const interval = Number(env.POLL_INTERVAL_MS || 60000);
const storage = require('./storage');
const { track, refresh } = require('./history');
const { register, slash, manage, extraCommand } = require('./commands');
const { extras } = require('./extras');
let state = {};
let lock;
function save() { storage.write(state); }
async function extrasLoop() {
  try { await extras(client, state, save, report); }
  catch (error) { report(error); }
  finally { setTimeout(extrasLoop,600000); }
}

function report(error) {
  if (error.code === 'EADDRINUSE') return console.error('스텔봇이 이미 실행 중이거나 잠금 포트가 사용 중입니다.');
  if (error.code === 'TokenInvalid') {
    const token = (env.DISCORD_TOKEN || '').replace(/^(Bot|Bearer)\s+/i, '');
    const id = Buffer.from(token.split('.')[0], 'base64url').toString();
    if (env.DISCORD_APPLICATION_ID && /^\d{17,20}$/.test(id) && id !== env.DISCORD_APPLICATION_ID) {
      return console.error('디스코드 로그인 실패 · 토큰의 봇 ID가 설정된 앱과 다릅니다. 아래 앱의 Bot 탭에서 토큰을 발급받아 .env의 DISCORD_TOKEN을 교체하세요.\nhttps://discord.com/developers/applications/' + env.DISCORD_APPLICATION_ID + '/bot');
    }
    return console.error('디스코드 로그인 실패 · .env의 DISCORD_TOKEN을 확인하세요.');
  }
  console.error('스텔봇 오류 ·', diagnostic(error));
}

async function getStatus(id) {
  await sleep(250);
  const { data } = await axios.get('https://api.chzzk.naver.com/polling/v2/channels/' + id + '/live-status', {
    timeout: 6500, maxRedirects: 0,
  });
  return data?.content;
}

const client = new Client({ intents: [
  GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent,
] });
let snapshot;
let errors = new Map();
let updated;
let failed = false;

function destination(guild) {
  const id = state[guild.id]?.channelId ?? env.DISCORD_ANNOUNCE_CHANNEL_ID;
  if (id || id === false) return guild.channels.cache.get(id);
  const name = env.DISCORD_ANNOUNCE_CHANNEL_NAME?.toLowerCase();
  if (name) return guild.channels.cache.find(c => c.isTextBased() && c.name.toLowerCase() === name);
}

async function announce(guild, lives, result) {
  const channel = destination(guild);
  if (!channel?.isSendable()) return;
  const permissions = channel.permissionsFor(guild.members.me);
  if (!permissions?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages])) {
    return report({ code: 50013 });
  }
  const roles = guild.roles.cache;
  const role = env.MENTION_ROLE_ID ? roles.get(env.MENTION_ROLE_ID)
    : roles.find(r => r.name.toLowerCase() === env.MENTION_ROLE_NAME?.toLowerCase());
  const mention = role && role.id !== guild.id;
  const config = state[guild.id] ??= {};
  await refresh(config, channel, state, result, save, report);
  const sent = config.sent ??= {};
  await notify(sent, lives, async (ch, live) => {
    const rich = permissions.has(PermissionFlagsBits.EmbedLinks);
    const payload = rich ? await announcement(ch, live, undefined, permissions.has(PermissionFlagsBits.AttachFiles)) : { content: '🔴 방송 시작!\n' + describe(ch, live) };
    if (destination(guild)?.id !== channel.id) throw Error('Destination changed');
    const posted = await channel.send({
      ...payload,
      content: ((mention ? '<@&' + role.id + '> ' : '') + (payload.content || '')).trim() || undefined,
      allowedMentions: { parse: [], roles: mention ? [role.id] : [] },
    });
    const active = config.active ??= {};
    active[ch.id] = { message:posted.id, channel:channel.id, liveId:live.liveId,
      rich:!!rich, edited:Date.now(), image:payload.embeds?.[0]?.image?.url };
  }, save);
}

async function poll() {
  try {
    const result = await listLives(getStatus);
    track(state, result);
    save();
    snapshot = result.found;
    errors = result.errors;
    if (errors.size) console.warn('조회 실패', errors.size);
    updated = Math.floor(Date.now() / 1000);
    failed = false;
    await deliver(state, snapshot, (user, ch, live) => client.users.send(user, {
      content: '🔔 **' + ch.name + ' 방송 시작!**\n' + describe(ch, live),
      allowedMentions: { parse: [] },
    }), save, report).catch(report);
    for (const guild of client.guilds.cache.values()) {
      await announce(guild, snapshot, result).catch(report);
    }
  } catch (error) {
    failed = true;
    report(error);
  } finally {
    setTimeout(poll, interval);
  }
}

const cooldown = new Map();
function busy(key) {
  if (cooldown.has(key)) return true;
  cooldown.set(key, true);
  setTimeout(() => cooldown.delete(key), 3000).unref();
  return false;
}

async function handle(message) {
  if (!message.inGuild() || message.author.bot) return;
  const command = message.content.trim();
  const guild = message.guild;
  const reply = content => message.reply({ content, allowedMentions: { parse: [], repliedUser: false } });
  if (command === '!알림설정' || command === '!알림해제') {
    if (!message.member?.permissions.has(PermissionFlagsBits.ManageGuild)) return reply('서버 관리 권한이 필요해요.');
    const enable = command === '!알림설정';
    if (enable && message.channel.isThread()) return reply('일반 텍스트 채널에서 설정해 주세요.');
    const old = state[guild.id];
    state[guild.id] = { ...old, channelId: enable && message.channelId };
    try { save(); } catch (error) {
      state[guild.id] = old;
      report(error);
      return reply('설정을 저장하지 못했어요.');
    }
    return reply(enable ? '다음 조회부터 이 채널에 방송 시작을 알려드려요. 진행 중인 방송도 처음 한 번 알려드려요.' : '방송 알림을 껐어요.');
  }
  const [verb, ...args] = command.split(/\s+/);
  if (['!프로필','!기념일','!통계','!방해금지','!설정'].includes(verb)) return extraCommand(message,state,save,verb,args);
  if (serviceCommands.has(verb)) return serviceCommand(message, state, save, env, reply);
  if (!['!live', '!목록', '!치지직디버그', '!도움말', '!즐겨찾기', '!알림'].includes(verb)) return;
  if (!message.slash && busy(message.author.id + '-' + guild.id + '-' + verb)) return;
  if (verb === '!도움말') return reply([
    '## ✦ 스텔봇  ·  비공식 팬봇',
    '**!프로필 히나** / **!기념일** / **!통계**',
    '**!방해금지 23-07** / **!방해금지 해제**　한국 시간',
    '**!설정**　서버별 유튜브·기념일·방송·소식 알림 관리',
    '**!목록**　전체 멤버와 개인 설정 메뉴',
    '**!live**　방송 중인 멤버와 미리보기',
    '**!즐겨찾기 추가 히나** / **!즐겨찾기 해제 히나**',
    '**!알림 켜기 히나** / **!알림 끄기 히나**　개인 DM',
    '**!즐겨찾기** 또는 **!알림**　내 설정 확인',
    '**!공지** / **!트윗** / **!카페**　원문 사이트 열기',
    '**!개인정보** / **!내정보삭제**　정보 관리',
    '서버 관리 전용　**!소식설정 공지** / **!소식해제 공지** / **!소식상태**',
    '**!치지직디버그**　조회 상태',
    '서버 관리 전용　**!알림설정** / **!알림해제**',
  ].join('\n'));
  if (verb === '!즐겨찾기' || verb === '!알림') {
    if (!args.length) return message.reply({
      content: '아래 메뉴에서 멤버를 선택하세요. 내 설정은 버튼을 누른 사람에게만 보여요.',
      components: controls(), allowedMentions: { parse: [], repliedUser: false },
    });
    const action = args.shift();
    const ch = member(args.join(' '));
    if (!ch || !['추가', '해제', '켜기', '끄기'].includes(action)) return reply('예시　!즐겨찾기 추가 히나　·　!알림 켜기 히나\n!목록에서 직접 선택할 수도 있어요.');
    return reply(change(state, save, message.author.id, verb === '!알림' ? 'dm' : 'fav',
      ch, ['추가', '켜기'].includes(action), current()));
  }
  const status = failed ? '⚠️ 최근 조회 실패' : errors.size ? '⚠️ 조회 실패 ' + errors.size + '명' : snapshot ? '조회 성공' : '첫 조회 중';
  const header = status + (updated ? ' · 마지막 조회 <t:' + updated + ':R>' : '');
  if (verb === '!치지직디버그') {
    if (!message.member?.permissions.has(PermissionFlagsBits.ManageGuild)) return reply(header);
    const target = destination(guild);
    return reply(header + '\n알림 채널 ' + (target ? '<#' + target.id + '>' : '없음')
      + '\n방송 중 ' + (snapshot?.size ?? '?') + ' / ' + channels.length);
  }
  if (!snapshot) return reply(header + ' · 잠시 후 다시 확인해 주세요.');
  const permissions = message.channel.permissionsFor(guild.members.me);
  if (verb === '!목록') return message.reply(roster(current(), permissions));
  const payload = await board(current(), false, 0, permissions);
  if (message.slash) return message.reply(payload);
  await message.channel.send(payload);
}

function current() {
  return { lives: snapshot, errors, updated, failed };
}

async function navigate(interaction) {
  if (!interaction.inGuild()) return;
  if (interaction.isChatInputCommand()) return slash(interaction,handle);
  if (interaction.isStringSelectMenu() && /^admin:(on|off)$/.test(interaction.customId)) return manage(interaction,state,save,env);
  if (interaction.isButton() && interaction.customId === 'personal:show') {
    return interaction.reply({ content: personal(state.users?.[interaction.user.id], current()), flags: 64 });
  }
  if (interaction.isStringSelectMenu() && /^personal:(fav|dm)$/.test(interaction.customId)) {
    const ch = channels.find(c => c.id === interaction.values[0]);
    if (!ch) return interaction.reply({ content: '목록을 다시 열어 주세요.', flags: 64 });
    const kind = interaction.customId.split(':')[1];
    const content = change(state, save, interaction.user.id, kind, ch, undefined, current());
    return interaction.reply({ content, flags: 64 });
  }
  if (!interaction.isButton()) return;
  const nav = navigation(interaction.customId);
  if (!nav) return;
  if (!snapshot) return interaction.reply({ content: '첫 조회 중이에요. 잠시 후 다시 눌러 주세요.', flags: 64 });
  await interaction.deferUpdate();
  const payload = await board(current(), nav.all, nav.page, interaction.appPermissions, undefined, nav.zoom);
  await interaction.editReply({ ...payload, attachments: [], content: payload.content ?? null });
}

async function main() {
  if (!Number.isInteger(interval) || interval < 10000 || interval > 2147483647) throw RangeError('POLL_INTERVAL_MS');
  if (env.BOT_PAUSED === 'true') return console.log('BOT_PAUSED 설정으로 운영 중단');
  if (process.argv.includes('--check')) {
    const { found, errors } = await listLives(getStatus);
    for (const ch of channels) console.log(ch.name, errors.get(ch.id) || (found.has(ch.id) ? '방송 중' : '오프라인'));
    if (errors.size) process.exitCode = 1;
    return;
  }
  if (!env.DISCORD_TOKEN?.trim()) throw Object.assign(Error(), { code: 'DISCORD_TOKEN 설정 필요' });
  const doctor = process.argv.includes('--doctor');
  if (doctor) {
    const timer = setTimeout(() => {
      report(Error('Timeout'));
      client.destroy();
      process.exitCode = 1;
    }, 25000);
    timer.unref();
  }
  if (!doctor) {
    lock = await storage.exclusive();
    state = storage.read();
  }
  client.on(Events.Error, report);
  client.once(Events.ClientReady, () => {
    if (env.DISCORD_APPLICATION_ID && client.application.id !== env.DISCORD_APPLICATION_ID) {
      console.error('로그인한 앱이 DISCORD_APPLICATION_ID와 일치하지 않습니다.');
      process.exitCode = 1;
      lock?.close();
      return client.destroy();
    }
    if (doctor) {
      console.log('디스코드 연결 성공 · 서버 수', client.guilds.cache.size);
      lock?.close();
      return client.destroy();
    }
    client.on(Events.InteractionCreate, event => navigate(event).catch(report));
    client.on(Events.MessageCreate, message => handle(message).catch(report));
    client.user.setActivity('비공식 팬봇 · !도움말');
    console.log('스텔봇 연결 완료');
    if (env.SLASH_DISABLED !== 'true') register(client).catch(report);
    extrasLoop();
    poll();
    if (env.NEWS_DISABLED !== 'true') newsLoop();
  });
  await client.login(env.DISCORD_TOKEN);
}
main().catch(error => { lock?.close(); report(error); client.destroy(); process.exitCode = error.code === 'EADDRINUSE' ? 3 : 1; });
