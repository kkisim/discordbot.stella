const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const root = path.resolve(__dirname,'..');
const dir = process.env.STELLA_DATA_DIR || root;
const file = path.join(dir,'.stella.json');
const backup = path.join(dir,'.stella.backup.json');

function read(target = file) {
  if (!fs.existsSync(target) && target === file) return {};
  try {
    const data = JSON.parse(fs.readFileSync(target,'utf8'));
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error();
    return data;
  } catch { throw Error('Invalid state'); }
}

function write(data, target = file) {
  fs.mkdirSync(dir,{recursive:true});
  const temp = target + '.tmp';
  fs.writeFileSync(temp, JSON.stringify(data), { mode:0o600 });
  fs.renameSync(temp,target);
}

// 서버 설정 백업에서 사용자별 설정과 방송 기록은 제외합니다.
function settings(state) {
  return Object.fromEntries(Object.entries(state).filter(([key])=>/^\d+$/.test(key)).map(([id,value])=>{
    const {channelId, youtube, calendar, news} = value;
    return [id,{channelId,youtube,calendar,news}];
  }));
}

function exclusive(port = Number(process.env.STELLA_LOCK_PORT || 43817)) {
  return new Promise((resolve,reject)=>{
    const lock = net.createServer(socket=>socket.destroy());
    lock.once('error',reject);
    lock.listen(port,'127.0.0.1',()=>resolve(lock));
  });
}

async function maintenance(action) {
  const lock = await exclusive();
  try {
    const state = read();
    if (action === 'backup') write(settings(state),backup);
    else if (action === 'restore') {
      for (const [key,config] of Object.entries(settings(read(backup)))) {
        state[key] = { ...state[key], ...config };
      }
      write(state);
    } else throw Error();
    console.log(action + ' 완료');
  } finally { lock.close(); }
}
if (require.main === module) maintenance(process.argv[2]).catch(e=>{
  console.error(e.code === 'EADDRINUSE' ? '봇 종료 후 실행하세요.' : '설정 파일을 확인하세요.');
  process.exitCode = 1;
});
module.exports = { read, write, settings, exclusive };
