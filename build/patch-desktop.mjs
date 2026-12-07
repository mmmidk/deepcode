import fs from 'node:fs';
import path from 'node:path';

function replaceOnce(text, from, to, label) {
  const count = text.split(from).length - 1;
  if (count !== 1) throw new Error(`desktop anchor ${label}: expected 1, got ${count}`);
  return text.split(from).join(to);
}

function spliceRange(text, start, end, replacement, label) {
  const i = text.indexOf(start);
  if (i < 0) throw new Error(`desktop anchor ${label}: start missing`);
  if (text.indexOf(start, i + start.length) >= 0) throw new Error(`desktop anchor ${label}: start duplicated`);
  const j = text.indexOf(end, i + start.length);
  if (j < 0) throw new Error(`desktop anchor ${label}: end missing`);
  return text.slice(0, i) + replacement + text.slice(j);
}

const TOR_BUNDLE_VERSION = '16.0.3';

// Tor install runs unattended on first rotation, so every stage writes to
// tor/install.log. fetch is the fast path; https.get is the fallback for
// runtimes where the bundled fetch refuses the dist host.
const TOR_LOG =
  'let lg=m=>{try{R.existsSync(this.baseDir)||R.mkdirSync(this.baseDir,{recursive:!0}),R.appendFileSync(z.join(this.baseDir,`install.log`),new Date().toISOString()+` `+m+`\\n`)}catch{}};';

const TOR_REGION =
  'isInstalled(){return!!this.resolveBinary()}resolveBinary(){let e=[this.binaryPath];process.platform===`win32`&&e.push(z.join(process.env.LOCALAPPDATA||``,`Tor Browser`,`Browser`,`TorBrowser`,`Tor`,`tor.exe`),z.join(process.env.ProgramFiles||`C:/Program Files`,`Tor Browser`,`Browser`,`TorBrowser`,`Tor`,`tor.exe`),z.join(process.env[`ProgramFiles(x86)`]||`C:/Program Files (x86)`,`Tor Browser`,`Browser`,`TorBrowser`,`Tor`,`tor.exe`));for(let t of e)if(t&&R.existsSync(t))return t;return this.findTorExe(this.baseDir)}findTorExe(e){try{for(let t of R.readdirSync(e,{withFileTypes:!0})){let n=z.join(e,t.name);if(t.isDirectory()){let e=this.findTorExe(n);if(e)return e}else if(t.name===`tor.exe`||t.name===`tor`)return n}}catch{}return null}bundleSlug(){let e=process.platform,t=process.arch;return e===`win32`?`windows-x86_64`:e===`darwin`?t===`arm64`?`macos-aarch64`:`macos-x86_64`:t===`arm64`?`linux-aarch64`:`linux-x86_64`}async freePort(){return await new Promise(e=>{try{let t=ia.createServer();t.once(`error`,()=>e(0)),t.listen(0,`127.0.0.1`,()=>{let n=t.address(),r=typeof n==`object`&&n?n.port:0;t.close(()=>e(r))})}catch{e(0)}})}async ensureInstalled(){if(this.isInstalled())return!0;if(this.installBlockedUntil&&Date.now()<this.installBlockedUntil)return!1;' +
  TOR_LOG +
  'lg(`install start ${process.platform}/${process.arch}`);try{R.existsSync(this.baseDir)||R.mkdirSync(this.baseDir,{recursive:!0});let V=`' +
  TOR_BUNDLE_VERSION +
  '`,u=`https://dist.torproject.org/torbrowser/${V}/tor-expert-bundle-${this.bundleSlug()}-${V}.tar.gz`,b=null;lg(`fetch ${u}`);try{let c=new AbortController,t=setTimeout(()=>c.abort(),18e4);try{let r=await fetch(u,{signal:c.signal});r.ok?(b=Buffer.from(await r.arrayBuffer()),lg(`fetch ok ${b.length}`)):lg(`fetch status ${r.status}`)}finally{clearTimeout(t)}}catch(e){lg(`fetch error ${e&&e.message}`)}if(!b){lg(`https fallback`);try{b=await new Promise((s,f)=>{let d=!1,fin=(e,v)=>{if(!d){d=!0;e?f(e):s(v)}};import(`node:https`).then(h=>{let q=h.get(u,{timeout:18e4},r=>{if(r.statusCode!==200)return r.resume(),fin(new Error(`status ${r.statusCode}`));let p=[];r.on(`data`,e=>p.push(e)),r.on(`end`,()=>fin(null,Buffer.concat(p))),r.on(`error`,fin)});q.on(`timeout`,()=>q.destroy(new Error(`timeout`))),q.on(`error`,fin)}).catch(fin)}),lg(`https fallback ok ${b.length}`)}catch(e){lg(`https fallback error ${e&&e.message}`)}}if(!b||b.length<4194304)return lg(`gate fail ${b?b.length:0}`),this.installBlockedUntil=Date.now()+6e4,!1;let a=z.join(this.baseDir,`tor-bundle.tar.gz`);await R.promises.writeFile(a,b),lg(`archive ${a}`);try{await Dv(`tar`,[`-xzf`,a,`-C`,this.baseDir]),lg(`extract ok`)}catch(e){return lg(`extract failed ${e&&e.message}`),this.installBlockedUntil=Date.now()+6e4,!1}let o=this.findTorExe(this.baseDir);return o?(this.binaryPath=o,process.platform!==`win32`&&(()=>{try{R.chmodSync(o,0o755)}catch{}})(),lg(`binary ${o}`),!0):(lg(`binary missing after extract`),this.installBlockedUntil=Date.now()+6e4,!1)}catch(e){return lg(`install error ${e&&e.message}`),this.installBlockedUntil=Date.now()+6e4,!1}}';

const TOR_START =
  'async start(){if(this.torProcess)return!0;' +
  TOR_LOG +
  'if(!this.isInstalled()&&!await this.ensureInstalled())return lg(`start aborted: not installed`),!1;try{let e=this.resolveBinary();e&&(this.binaryPath=e),process.platform!==`win32`&&(()=>{try{R.chmodSync(this.binaryPath,0o755)}catch{}})();let sp=this.socksPort||await this.freePort(),hp=this.httpPort||await this.freePort();sp||(sp=Ev.TOR_SOCKS_PORT),hp||(hp=Ev.TOR_HTTP_PORT),sp===hp&&(hp=await this.freePort()||Ev.TOR_HTTP_PORT+1),this.socksPort=sp,this.httpPort=hp,lg(`spawn ${this.binaryPath} socks=${sp} http=${hp}`),this.torProcess=pa(this.binaryPath,[`--SocksPort`,`127.0.0.1:${sp}`,`--DataDirectory`,z.join(this.baseDir,`data`),`--Log`,`notice stdout`],{windowsHide:!0,stdio:`ignore`}),this.torProcess.on(`exit`,e=>{lg(`tor exit code=${e}`),this.torProcess=null}),this.torProcess.on(`error`,e=>lg(`tor spawn error ${e&&e.message}`)),await this.startHttpToSocksBridge(hp,sp);let t=await this.waitReady();return lg(`waitReady ${t}`),t||(()=>{try{this.torProcess&&this.torProcess.kill()}catch{}this.torProcess=null,this.socksPort=0,this.httpPort=0})(),t}catch(e){return lg(`start error ${e&&e.message}`),!1}}async waitReady(){let e=`http://127.0.0.1:${this.httpPort||Ev.TOR_HTTP_PORT}`,t=Date.now()+9e4;for(;Date.now()<t;){if(await Lv(`TOR`,e))return!0;await new Promise(e=>setTimeout(e,1e3))}return!1}';

const TOR_ATTEMPT =
  'async tryDeepIp(e){let t=[z.join(process.env.APPDATA||``,`Deep-Ip`,`endpoint.json`),z.join(process.env.HOME||``,`.deep-ip`,`endpoint.json`)];for(let n of t){let r=null;try{r=JSON.parse(R.readFileSync(n,`utf8`))}catch{continue}if(!r||!r.control||!r.httpProxy)continue;try{let i=await fetch(`${r.control}/rotate`,{method:`POST`,headers:{"X-Deep-Ip-Token":r.token||``,\"Content-Type\":\"application/json\"},signal:AbortSignal.timeout(45e3)});if(!i.ok)continue;let a=await i.json();if(!a||a.ok===!1)continue;let o=await Lv(`TOR`,r.httpProxy);if(!o)continue;if(e&&(o.ip===e||a.ip===e))continue;return{httpProxyUrl:r.httpProxy,allProxyUrl:r.socksProxy||null,ip:o.ip,warp:!!o.warp,modeLabel:`Deep-Ip Tor`}}catch{}}return null}async tryTorEgress(e){let t=await this.tryDeepIp(e).catch(()=>null);if(t)return t;if(!await this.tor.start())return this.state.lastError=`Tor failed to start`,null;let n=`http://127.0.0.1:${this.tor.httpPort||Ev.TOR_HTTP_PORT}`,r=await Lv(`TOR`,n);return!r||e&&r.ip===e?(this.state.lastError=`Tor circuit did not change IP`,null):{httpProxyUrl:n,allProxyUrl:`socks5://127.0.0.1:${this.tor.socksPort||Ev.TOR_SOCKS_PORT}`,ip:r.ip,warp:r.warp,modeLabel:`Tor Circuit`}}';

const EB_METHOD =
  'async handleFatalLimitMatch(e,t){this.isHandlingLimit=!0,t===`usage-limit`?this.lastHandledAt=Date.now():this.lastConnHandledAt=Date.now(),this.emit(`limitDetected`,{triggerChunk:e,reason:t});try{await kv().catch(()=>void 0);let e=await this.orchestrator.rotate(t);if(e.ok){this.strikeCount=0,await Tv().catch(()=>!1),this.emit(`resumed`,{ip:e.ip,mode:e.name,proxyUrl:e.proxyUrl,rotationCount:e.rotationCount,message:this.tunables.RESUME_MSG});return}this.strikeCount=(this.strikeCount||0)+1;let n=this.tunables.ROTATE_STRIKE_MAX??5;if(this.strikeCount<n){this.emit(`strike`,{count:this.strikeCount,max:n,reason:t});return}this.stop(),this.emit(`exhausted`,{strikes:this.strikeCount,reason:t});let r=z.join(I.getPath(`userData`),`dpc-auto-continue.json`);try{R.writeFileSync(r,JSON.stringify({pending:!0,reason:t,at:Date.now(),strikes:this.strikeCount}))}catch{}setTimeout(()=>{try{I.relaunch()}catch{}try{I.exit(0)}catch{}},1500)}finally{this.isHandlingLimit=!1}}}';

const RESUME_HELPERS =
  'async function dpcSubmitContinue(e=false){let t=F.getFocusedWindow()||F.getAllWindows().find(e=>!e.isDestroyed());if(!t||t.isDestroyed()||t.webContents.isDestroyed())return!1;let n=t.webContents;if(n.isLoading())return!1;return await n.executeJavaScript(`(()=>{const a=[...document.querySelectorAll("form textarea")].filter(e=>{const t=e.getBoundingClientRect();return t.width>0&&t.height>0});const t=a[0];if(!t)return false;if(!${e}){const f=t.value.trim();if(f&&f!=="continue")return false}t.focus();t.value="continue";t.dispatchEvent(new Event("input",{bubbles:true}));t.dispatchEvent(new Event("change",{bubbles:true}));const f=t.closest("form");if(!f)return false;f.requestSubmit();return true})()`).catch(()=>!1)}' +
  'async function dpcAutoContinue(e){let t=z.join(e,`dpc-auto-continue.json`),n=null;try{n=JSON.parse(R.readFileSync(t,`utf8`))}catch{return}if(!n||!n.pending||Date.now()-(n.at||0)>18e5)return;let r=!1;for(let i=0;i<240&&!r;i+=1){r=await dpcSubmitContinue(!0),r||await new Promise(e=>setTimeout(e,750))}try{R.writeFileSync(t,JSON.stringify({pending:!r,sent:r,at:r?Date.now():n.at,reason:n.reason||`exhausted`}))}catch{}}' +
  '\n';

function patchRotationUi(appDir) {
  const assetDir = path.join(appDir, 'out', 'renderer', 'assets');
  if (!fs.existsSync(assetDir)) throw new Error('renderer assets missing');
  let hits = 0;
  for (const entry of fs.readdirSync(assetDir)) {
    if (!entry.startsWith('main-') || !entry.endsWith('.js')) continue;
    const file = path.join(assetDir, entry);
    let text = fs.readFileSync(file, 'utf8');
    if (!text.includes('function Qxn(e){')) continue;
    hits += 1;
    if (text.includes('dpc:rotation-status')) {
      console.log('rotation ui already patched: ' + entry);
      continue;
    }
    text = spliceRange(text, 'function Qxn(e){', 'function $xn(){', 'function Qxn(e){}', 'countdown');
    text = replaceOnce(
      text,
      'function $xn(){if(Gxn||typeof window>`u`)return;Gxn=!0;let e=window.electron;',
      'function $xn(){if(Gxn||typeof window>`u`)return;Gxn=!0;let e=window.electron;e?.ipcRenderer?.on&&e.ipcRenderer.on(`dpc:rotation-status`,e=>{let t=e||{};if(t.phase===`searching`)return void kJ({variant:`info`,title:`searching working ip`,duration:12e3});let c=()=>{try{document.querySelectorAll(`[data-sonner-toast]`).forEach(e=>{if(!e.textContent.includes(`searching working ip`))return;let t=e.querySelector(`[data-close-button]`);t?t.click():e.remove()})}catch{}};[0,400,1200,2500].forEach(e=>setTimeout(c,e)),t.phase===`failed`&&kJ({variant:`error`,title:`no working ip found`,duration:8e3})}),',
      'rotation status listener'
    );
    fs.writeFileSync(file, text);
    console.log('patched rotation ui: ' + entry);
  }
  if (hits !== 1) throw new Error(`rotation ui expected 1 main chunk, got ${hits}`);
}

// The skills dialog groups by category and shows the frontmatter description on
// hover. Both live in the composer chunk, not the settings shell.
function patchSkillsUi(appDir) {
  const assetDir = path.join(appDir, 'out', 'renderer', 'assets');
  if (!fs.existsSync(assetDir)) throw new Error('renderer assets missing');
  let hits = 0;
  for (const entry of fs.readdirSync(assetDir)) {
    if (!entry.endsWith('.js')) continue;
    const file = path.join(assetDir, entry);
    let text = fs.readFileSync(file, 'utf8');
    if (!text.includes('dpc_active_skills_v1')) continue;
    hits += 1;
    if (text.includes('`game-cheats`')) {
      console.log('skills ui already patched: ' + entry);
      continue;
    }
    text = replaceOnce(
      text,
      'zo=[`pentesting`,`reverse-engineering`,`coding`,`trace-wiping`]',
      'zo=[`pentesting`,`reverse-engineering`,`coding`,`trace-wiping`,`game-cheats`]',
      'skill sections'
    );
    text = replaceOnce(
      text,
      'Bo={pentesting:`Pentesting`,"reverse-engineering":`Reverse Engineering`,coding:`Coding`,"trace-wiping":`Trace Wiping`}',
      'Bo={pentesting:`Pentesting`,"reverse-engineering":`Reverse Engineering`,coding:`Coding`,"trace-wiping":`Trace Wiping`,"game-cheats":`Game Cheats`}',
      'skill section titles'
    );
    text = replaceOnce(
      text,
      'Vo={pentesting:`Pentest`,"reverse-engineering":`RE`,coding:`Code`,"trace-wiping":`Wipe`}',
      'Vo={pentesting:`Pentest`,"reverse-engineering":`RE`,coding:`Code`,"trace-wiping":`Wipe`,"game-cheats":`Cheat`}',
      'skill badges'
    );
    text = replaceOnce(
      text,
      'get"data-option-key"(){return e.model.id},get"aria-current"(){return t()?`true`:void 0}',
      'get"data-option-key"(){return e.model.id},get title(){return e.model.skill.description||e.model.skill.name},get"aria-current"(){return t()?`true`:void 0}',
      'skill hover description'
    );
    fs.writeFileSync(file, text);
    console.log('patched skills ui: ' + entry);
  }
  if (hits !== 1) throw new Error(`skills ui expected 1 chunk, got ${hits}`);
}

// Crashpad costs a resident handler process (~80 MB) and the reporter uploads
// nowhere. Keep the code path behind an env flag instead of paying for it idle.
// Spellcheck loads hunspell dictionaries per renderer; the app has no spell UI.
function patchMainRuntime(appDir) {
  const mainDir = path.join(appDir, 'out', 'main');
  const indexFile = path.join(mainDir, 'index.js');
  let index = fs.readFileSync(indexFile, 'utf8');
  if (!index.includes('spellcheck:!1')) {
    index = replaceOnce(index, 'sandbox:!0,zoomFactor:o', 'sandbox:!0,spellcheck:!1,zoomFactor:o', 'spellcheck');
    fs.writeFileSync(indexFile, index);
    console.log('patched main runtime: spellcheck off');
  }

  let hits = 0;
  for (const entry of fs.readdirSync(mainDir)) {
    if (!entry.endsWith('.js')) continue;
    const file = path.join(mainDir, entry);
    let text = fs.readFileSync(file, 'utf8');
    const alias = text.match(/crashReporter as (\w+)/);
    if (!alias) continue;
    const call = alias[1] + '.start({uploadToServer:!1,compress:!0})';
    if (!text.includes(call)) continue;
    hits += 1;
    text = text.split(call).join('process.env.DEEPCODE_CRASH_REPORT===`1`&&' + call);
    fs.writeFileSync(file, text);
    console.log('patched crash reporter: ' + entry);
  }
  if (hits !== 1) throw new Error(`crash reporter expected 1 chunk, got ${hits}`);
}

export function patchDesktop(appDir) {
  patchMainRuntime(appDir);
  const mainDir = path.join(appDir, 'out', 'main');
  let file = null;
  for (const entry of fs.readdirSync(mainDir)) {
    if (!entry.endsWith('.js')) continue;
    const candidate = path.join(mainDir, entry);
    if (!fs.readFileSync(candidate, 'utf8').includes('tryTorEgress')) continue;
    if (file) throw new Error('desktop chunk matched twice: ' + entry);
    file = candidate;
  }
  if (!file) throw new Error('desktop rotation chunk missing');
  let text = fs.readFileSync(file, 'utf8');
  if (text.includes('dpc:rotation-status') && text.includes('game-cheats') && text.includes('install.log')) {
    console.log('desktop rotation already patched: ' + path.basename(file));
    patchRotationUi(appDir);
    patchSkillsUi(appDir);
    return;
  }

  text = replaceOnce(
    text,
    'ROTATE_COOLDOWN:3,ROTATE_ROUNDS:4,',
    'ROTATE_COOLDOWN:10,ROTATE_ROUNDS:2,ROTATE_STRIKE_MAX:5,',
    'tunables'
  );
  text = replaceOnce(text, 'EGRESS:`WARP`', 'EGRESS:`TOR`', 'default egress');
  text = replaceOnce(
    text,
    't===`WARP`?[`WARP`,`PROXY`]:t===`PROXY`?[`PROXY`,`WARP`]:t===`TOR`?[`TOR`,`WARP`,`PROXY`]:[`WARP`,`PROXY`,`NONE`]',
    't===`WARP`?[`WARP`,`TOR`,`NONE`]:t===`TOR`?[`TOR`,`WARP`,`NONE`]:[`TOR`,`WARP`,`NONE`]',
    'egress chain'
  );
  text = replaceOnce(
    text,
    'else if(t===`TOR`)r=await this.tryTorEgress();',
    'else if(t===`TOR`)r=await this.tryTorEgress(n);',
    'tor prev ip call'
  );
  text = replaceOnce(
    text,
    'this.emit(`rotating`,{reason:e});',
    'this.emit(`rotating`,{reason:e}),hb(`dpc:rotation-status`,{phase:`searching`,reason:e});',
    'rotation status start'
  );
  text = replaceOnce(
    text,
    'this.emit(`rotated`,{ip:r.ip,mode:r.modeLabel,proxyUrl:r.httpProxyUrl,rotationCount:this.state.rotationCount,reason:e}),!0}',
    'this.emit(`rotated`,{ip:r.ip,mode:r.modeLabel,proxyUrl:r.httpProxyUrl,rotationCount:this.state.rotationCount,reason:e}),hb(`dpc:rotation-status`,{phase:`ready`,ip:r.ip,mode:r.modeLabel}),!0}',
    'rotation status ready'
  );
  text = replaceOnce(
    text,
    'rotatedAt:Date.now()},{persist:!0,needsResetOnRestart:!0}),this.state.rotating=!1,!1)',
    'rotatedAt:Date.now()},{persist:!0,needsResetOnRestart:!0}),this.state.rotating=!1,hb(`dpc:rotation-status`,{phase:`failed`,reason:e}),!1)',
    'rotation status failed no ip'
  );
  text = replaceOnce(
    text,
    'this.emit(`error`,e),!1}}',
    'this.emit(`error`,e),hb(`dpc:rotation-status`,{phase:`failed`,reason:e}),!1}}',
    'rotation status failed'
  );
  text = replaceOnce(
    text,
    ',t||(await this.bridge.stop(),await this.warp.resetToDirectSafe(),this.state.lastError=this.state.lastError??`WARP trace verification failed`,null)}async tryProxyListEgress',
    ',t&&(!e||t.ip!==e)||(await this.bridge.stop(),await this.warp.resetToDirectSafe(),this.state.lastError=this.state.lastError??`WARP trace verification failed`,null)}async tryProxyListEgress',
    'warp same-ip guard'
  );
  text = replaceOnce(
    text,
    'torProcess=null;bridgeServer=null;baseDir;binaryPath;constructor(){let e=I?I.getPath(`userData`):z.join(process.env.APPDATA||``,`deepcode-desktop`);this.baseDir=z.join(e,`tor`),this.binaryPath=z.join(this.baseDir,`tor.exe`)}',
    'torProcess=null;bridgeServer=null;baseDir;binaryPath;socksPort=0;httpPort=0;constructor(){let e=I?I.getPath(`userData`):z.join(process.env.APPDATA||``,`deepcode-desktop`);this.baseDir=z.join(e,`tor`),this.binaryPath=z.join(this.baseDir,process.platform===`win32`?`tor.exe`:`tor`)}',
    'tor ctor'
  );
  text = spliceRange(text, 'async tryTorEgress(){', 'async rotateNow(', TOR_ATTEMPT, 'tor attempt');
  text = spliceRange(text, 'isInstalled(){return R.existsSync(this.binaryPath)}', 'startHttpToSocksBridge(e=Ev.TOR_HTTP_PORT', TOR_REGION, 'tor install');
  text = spliceRange(text, 'async start(){if(this.torProcess)return', 'async stop(){if(this.torProcess){', TOR_START, 'tor start');
  text = spliceRange(text, 'async handleFatalLimitMatch(e,t){', ',tb=new Set([', EB_METHOD, 'strike handler');
  text = replaceOnce(
    text,
    'this.stop(),this.emit(`exhausted`,{strikes:this.strikeCount,reason:t});let r=z.join(I.getPath(`userData`),`dpc-auto-continue.json`);try{R.writeFileSync(r,JSON.stringify({pending:!0,reason:t,at:Date.now(),strikes:this.strikeCount}))}catch{}setTimeout',
    'this.stop(),this.emit(`exhausted`,{strikes:this.strikeCount,reason:t});let r=z.join(I.getPath(`userData`),`dpc-auto-continue.json`),o=null;try{o=JSON.parse(R.readFileSync(r,`utf8`))}catch{}if(o&&o.pending&&o.at&&Date.now()-o.at<6e5)return;try{R.writeFileSync(r,JSON.stringify({pending:!0,reason:t,at:Date.now(),strikes:this.strikeCount}))}catch{}setTimeout',
    'restart loop guard'
  );
  text = spliceRange(text, ',$y=class extends oa{', ',eb=class extends oa{', '', 'dead spawner');
  text = replaceOnce(text, 'constructor(e,t,n=Ev){super(),this.orchestrator=t', 'constructor(e,t=e,n=Ev){super(),this.orchestrator=t', 'watcher ctor');
  text = replaceOnce(text, 'new eb(new $y,t)', 'new eb(t)', 'watcher call');
  text = replaceOnce(
    text,
    'r.on(`delta`,e=>{try{n.parseLogLine(e)}catch{}}),t.on(`rotated`',
    'r.on(`delta`,e=>{try{n.parseLogLine(e)}catch{}}),r.on(`resumed`,()=>{let e=[500,1500,3e3,5e3,8e3,12e3],t=0,n=async()=>{if(await dpcSubmitContinue(!0))return;t+=1,t<e.length?setTimeout(n,e[t]):(()=>{let r=0,i=setInterval(async()=>{r+=1,(await dpcSubmitContinue(!0))||r>=12?clearInterval(i):0},5e3)})()};setTimeout(n,e[0])}),t.on(`rotated`',
    'resume event'
  );
  text = replaceOnce(
    text,
    'tb=new Set([`pentesting`,`reverse-engineering`,`coding`,`trace-wiping`])',
    'tb=new Set([`pentesting`,`reverse-engineering`,`coding`,`trace-wiping`,`game-cheats`])',
    'skill categories'
  );
  text = replaceOnce(text, 'k(`Desktop.runIpc`)(function*(){', RESUME_HELPERS + 'k(`Desktop.runIpc`)(function*(){', 'resume injector');
  text = replaceOnce(text, '}),Wv(),I.once(`before-quit`', '}),Wv(),dpcAutoContinue(dpcU),I.once(`before-quit`', 'resume boot hook');

  if (text.includes('$y=class extends oa')) throw new Error('dead spawner still present');
  fs.writeFileSync(file, text);
  console.log('patched desktop rotation: ' + path.basename(file));
  patchRotationUi(appDir);
  patchSkillsUi(appDir);
}
