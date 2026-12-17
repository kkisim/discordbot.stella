const { spawn } = require('node:child_process');
const path = require('node:path');
let child;
let timer;
let stopping = false;
let delay = 5000;
function launch() {
  const started = Date.now();
  child = spawn(process.execPath, [path.join(__dirname,'index.js')], {stdio:'inherit'});
  child.once('exit', (code, signal) => {
    if (stopping || code === 0 || signal === 'SIGINT' || code === 3) {
      process.exitCode = code === 3 ? 3 : 0;
      return;
    }
    if (Date.now() - started >= 300000) delay = 5000;
    console.warn('스텔봇이 종료되어 ' + delay / 1000 + '초 뒤 다시 실행합니다.');
    timer = setTimeout(launch,delay);
    delay = Math.min(300000, delay * 2);
  });
}
for (const signal of ['SIGINT','SIGTERM']) process.once(signal, ()=>{
  stopping = true;
  clearTimeout(timer);
  if (child?.exitCode === null) child.kill(signal);
});
launch();
