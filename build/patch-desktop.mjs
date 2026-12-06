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

const TOR_REGION =
  'isInstalled(){return!!this.resolveBinary()}resolveBinary(){let e=[this.binaryPath,z.join(process.env.LOCALAPPDATA||``,`Tor Browser`,`Browser`,`TorBrowser`,`Tor`,`tor.exe`),z.join(process.env.ProgramFiles||`C:/Program Files`,`Tor Browser`,`Browser`,`TorBrowser`,`Tor`,`tor.exe`),z.join(process.env[`ProgramFiles(x86)`]||`C:/Program Files (x86)`,`Tor Browser`,`Browser`,`TorBrowser`,`Tor`,`tor.exe`)];for(let t of e)if(t&&R.existsSync(t))return t;return null}findTorExe(e){try{for(let t of R.readdirSync(e,{withFileTypes:!0})){let n=z.join(e,t.name);if(t.isDirectory()){let e=this.findTorExe(n);if(e)return e}else if(t.name===`tor.exe`||t.name===`tor`)return n}}catch{}return null}async ensureInstalled(){if(this.isInstalled())return!0;if(this.installBlockedUntil&&Date.now()<this.installBlockedUntil)return!1;try{R.existsSync(this.baseDir)||R.mkdirSync(this.baseDir,{recursive:!0});let e=new AbortController,t=setTimeout(()=>e.abort(),6e4),n=await fetch(`https://dist.torproject.org/torbrowser/14.0.1/tor-expert-bundle-windows-x86_64-14.0.1.tar.gz`,{signal:e.signal});if(clearTimeout(t),!n.ok)return!1;let r=Buffer.from(await n.arrayBuffer());if(r.length<4194304)return console.error(`[tor] archive under 4MB gate`),!1;let i=z.join(this.baseDir,`tor-bundle.tar.gz`);await R.promises.writeFile(i,r);try{await Dv(`tar`,[`-xzf`,i,`-C`,this.baseDir])}catch(e){return this.installBlockedUntil=Date.now()+6e5,console.error(`[tor] extract failed:`,e.message),!1}let a=this.findTorExe(this.baseDir);return a?(this.binaryPath=a,!0):(this.installBlockedUntil=Date.now()+6e5,!1)}catch(e){return this.installBlockedUntil=Date.now()+6e5,console.error(`[tor] download failed:`,e.message),!1}}';

const TOR_START =
  'async start(){if(this.torProcess)return!0;if(!this.isInstalled()&&!await this.ensureInstalled())return!1;try{let e=this.resolveBinary();e&&(this.binaryPath=e),this.torProcess=pa(this.binaryPath,[`--SocksPort`,String(Ev.TOR_SOCKS_PORT),`--DataDirectory`,z.join(this.baseDir,`data`)],{windowsHide:!0,stdio:`ignore`}),this.torProcess.on(`exit`,()=>{this.torProcess=null}),await this.startHttpToSocksBridge(),await this.waitReady()}catch{return!1}}async waitReady(){let e=`http://127.0.0.1:${Ev.TOR_HTTP_PORT}`,t=Date.now()+45e3;for(;Date.now()<t;){if(await Lv(`TOR`,e))return!0;await new Promise(e=>setTimeout(e,1e3))}return!1}';

const PROXY_FETCH =
  'async fetchProxyList(){let e=[this.url,`https://raw.githubusercontent.com/TheSpeedX/PROXY-List/master/http.txt`,`https://raw.githubusercontent.com/monosans/proxy-list/main/proxies/http.txt`];for(let t of e)try{let e=await fetch(t);if(!e.ok)continue;let n=await e.text();n.charCodeAt(0)===65279&&(n=n.slice(1));if(n.length<this.minBytes)continue;let r=n.split(String.fromCharCode(10)).map(e=>e.trim()).filter(e=>e&&!e.startsWith(`#`)&&!e.startsWith(`;`)&&e.split(`:`).length===2);if(r.length)return r}catch{}return[]}';

const PROXY_RANK =
  'async rankCandidates(e=Ev.PROXY_TRY_MAX){let t=await this.fetchProxyList(),n=[];for(let r of t){let t=r.split(`:`);if(t.length!==2)continue;let i=t[0].trim(),a=parseInt(t[1].trim(),10);if(!i||isNaN(a)||a<1||a>65535)continue;let o=`${i}:${a}`;if(this.isBroken(o))continue;n.push({host:i,port:a,key:o,url:`http://${o}`})}for(let e=n.length-1;e>0;e-=1){let t=Math.floor(Math.random()*(e+1));[n[e],n[t]]=[n[t],n[e]]}return n.slice(0,e)}';

const PROXY_TRY =
  'async tryProxyListEgress(e){let t=await this.proxyList.rankCandidates(this.tunables.PROXY_TRY_MAX);if(!t.length)return this.state.lastError=`No reachable HTTPS proxy found in pool`,null;for(let n=0;n<t.length;n+=6){let r=t.slice(n,n+6),i=await Promise.all(r.map(async t=>(await this.proxyList.testProxy(t.host,t.port))?t:(this.proxyList.markBroken(t.key),null)));for(let t of i){if(!t)continue;let n=await Lv(`PROXY`,t.url);if(n&&(!e||n.ip!==e))return this.proxyList.markGood(t.key),await this.bridge.stop(),{httpProxyUrl:t.url,allProxyUrl:t.url,ip:n.ip,warp:n.warp,modeLabel:`Proxy (${t.host}:${t.port})`};this.proxyList.markBroken(t.key)}}return this.state.lastError=`No working HTTPS proxy found in pool`,null}';

const EB_METHOD =
  'async handleFatalLimitMatch(e,t){this.isHandlingLimit=!0,t===`usage-limit`?this.lastHandledAt=Date.now():this.lastConnHandledAt=Date.now(),this.emit(`limitDetected`,{triggerChunk:e,reason:t});try{await kv().catch(()=>void 0);let e=await this.orchestrator.rotate(t);if(e.ok){this.strikeCount=0,await Tv().catch(()=>!1),this.emit(`resumed`,{ip:e.ip,mode:e.name,proxyUrl:e.proxyUrl,rotationCount:e.rotationCount,message:this.tunables.RESUME_MSG});return}this.strikeCount=(this.strikeCount||0)+1;let n=this.tunables.ROTATE_STRIKE_MAX??5;if(this.strikeCount<n){this.emit(`strike`,{count:this.strikeCount,max:n,reason:t});return}this.stop(),this.emit(`exhausted`,{strikes:this.strikeCount,reason:t});let r=z.join(I.getPath(`userData`),`dpc-auto-continue.json`);try{R.writeFileSync(r,JSON.stringify({pending:!0,reason:t,at:Date.now(),strikes:this.strikeCount}))}catch{}setTimeout(()=>{try{I.relaunch()}catch{}try{I.exit(0)}catch{}},1500)}finally{this.isHandlingLimit=!1}}}';

const RESUME_HELPERS =
  'async function dpcSubmitContinue(e=false){let t=F.getFocusedWindow()||F.getAllWindows().find(e=>!e.isDestroyed());if(!t||t.isDestroyed()||t.webContents.isDestroyed())return!1;let n=t.webContents;if(n.isLoading())return!1;return await n.executeJavaScript(`(()=>{const a=[...document.querySelectorAll("form textarea")].filter(e=>{const t=e.getBoundingClientRect();return t.width>0&&t.height>0});const t=a[0];if(!t)return false;if(!${e}){const f=t.value.trim();if(f&&f!=="continue")return false}t.focus();t.value="continue";t.dispatchEvent(new Event("input",{bubbles:true}));t.dispatchEvent(new Event("change",{bubbles:true}));const f=t.closest("form");if(!f)return false;f.requestSubmit();return true})()`).catch(()=>!1)}' +
  'async function dpcAutoContinue(e){let t=z.join(e,`dpc-auto-continue.json`),n=null;try{n=JSON.parse(R.readFileSync(t,`utf8`))}catch{return}if(!n||!n.pending||Date.now()-(n.at||0)>3e5)return;let r=!1;for(let i=0;i<40&&!r;i+=1){r=await dpcSubmitContinue(!0),r||await new Promise(e=>setTimeout(e,1e3))}try{R.writeFileSync(t,JSON.stringify({pending:!1,sent:r,at:Date.now(),reason:n.reason||`exhausted`}))}catch{}}' +
  '\n';

export function patchDesktop(appDir) {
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
  if (text.includes('ROTATE_STRIKE_MAX:5') && text.includes('dpcAutoContinue')) {
    console.log('desktop rotation already patched: ' + path.basename(file));
    return;
  }

  text = replaceOnce(
    text,
    'ROTATE_COOLDOWN:3,ROTATE_ROUNDS:4,',
    'ROTATE_COOLDOWN:2,ROTATE_ROUNDS:2,ROTATE_STRIKE_MAX:5,',
    'tunables'
  );
  text = replaceOnce(
    text,
    't===`WARP`?[`WARP`,`PROXY`]:t===`PROXY`?[`PROXY`,`WARP`]:t===`TOR`?[`TOR`,`WARP`,`PROXY`]:[`WARP`,`PROXY`,`NONE`]',
    't===`WARP`?[`WARP`,`TOR`,`PROXY`]:t===`PROXY`?[`PROXY`,`TOR`,`WARP`]:t===`TOR`?[`TOR`,`WARP`,`PROXY`]:[`WARP`,`TOR`,`PROXY`,`NONE`]',
    'egress chain'
  );
  text = replaceOnce(
    text,
    'mode:`Direct (Fallback)`,proxyUrl:null,rotationCount:this.state.rotationCount,reason:e}),!0):(',
    'mode:`Direct (Fallback)`,proxyUrl:null,rotationCount:this.state.rotationCount,reason:e}),i.ip!==n):(',
    'fallback verdict'
  );
  text = replaceOnce(
    text,
    'connectionErrorPattern=/(?:ECONNREFUSED|',
    'connectionErrorPattern=/(?:ECONNREFUSED|Failed to fetch|fetch failed|ERR_PROXY_CONNECTION_FAILED|ERR_TUNNEL_CONNECTION_FAILED|',
    'error pattern'
  );
  text = spliceRange(text, 'async fetchProxyList(){', 'async testProxy(e,t){', PROXY_FETCH, 'proxy fetch');
  text = spliceRange(text, 'async rankCandidates(e=Ev.PROXY_TRY_MAX){', 'async findFirstLiveProxy(', PROXY_RANK, 'proxy rank');
  text = replaceOnce(text, 't.count+=1,t.until=Date.now()+6e5', 't.count=Ev.PROBE_BROKEN_MAX,t.until=Date.now()+6e5', 'proxy blacklist');
  text = spliceRange(text, 'async tryProxyListEgress(e){', 'async tryTorEgress(){', PROXY_TRY, 'proxy attempt');
  text = replaceOnce(
    text,
    ',t||(await this.bridge.stop(),await this.warp.resetToDirectSafe(),this.state.lastError=this.state.lastError??`WARP trace verification failed`,null)}async tryProxyListEgress',
    ',t&&(!e||t.ip!==e)||(await this.bridge.stop(),await this.warp.resetToDirectSafe(),this.state.lastError=this.state.lastError??`WARP trace verification failed`,null)}async tryProxyListEgress',
    'warp same-ip guard'
  );
  text = replaceOnce(
    text,
    'r=await this.tryTorEgress();',
    'r=await this.tryTorEgress(n);',
    'tor prev ip call'
  );
  text = spliceRange(text, 'async tryTorEgress(){', 'async rotateNow(', 
    'async tryTorEgress(e){if(!await this.tor.start())return this.state.lastError=`Tor failed to start`,null;let t=`http://127.0.0.1:${this.tunables.TOR_HTTP_PORT}`,n=await Lv(`TOR`,t);return!n||e&&n.ip===e?(this.state.lastError=`Tor circuit did not change IP`,null):{httpProxyUrl:t,allProxyUrl:`socks5://127.0.0.1:${this.tunables.TOR_SOCKS_PORT}`,ip:n.ip,warp:n.warp,modeLabel:`Tor Circuit`}}',
    'tor attempt'
  );
  text = spliceRange(text, 'isInstalled(){return R.existsSync(this.binaryPath)}', 'startHttpToSocksBridge(e=Ev.TOR_HTTP_PORT', TOR_REGION, 'tor install');
  text = spliceRange(text, 'async start(){if(this.torProcess)return', 'async stop(){if(this.torProcess){', TOR_START, 'tor start');
  text = spliceRange(text, 'async handleFatalLimitMatch(e,t){', ',tb=new Set([', EB_METHOD, 'strike handler');
  text = replaceOnce(
    text,
    'this.stop(),this.emit(`exhausted`,{strikes:this.strikeCount,reason:t});let r=z.join(I.getPath(`userData`),`dpc-auto-continue.json`);try{R.writeFileSync(r,JSON.stringify({pending:!0,reason:t,at:Date.now(),strikes:this.strikeCount}))}catch{}setTimeout',
    'this.stop(),this.emit(`exhausted`,{strikes:this.strikeCount,reason:t});let r=z.join(I.getPath(`userData`),`dpc-auto-continue.json`),o=null;try{o=JSON.parse(R.readFileSync(r,`utf8`))}catch{}if(o&&o.at&&Date.now()-o.at<6e5)return;try{R.writeFileSync(r,JSON.stringify({pending:!0,reason:t,at:Date.now(),strikes:this.strikeCount}))}catch{}setTimeout',
    'restart loop guard'
  );
  text = spliceRange(text, ',$y=class extends oa{', ',eb=class extends oa{', '', 'dead spawner');
  text = replaceOnce(text, 'constructor(e,t,n=Ev){super(),this.orchestrator=t', 'constructor(e,t=e,n=Ev){super(),this.orchestrator=t', 'watcher ctor');
  text = replaceOnce(text, 'new eb(new $y,t)', 'new eb(t)', 'watcher call');
  text = replaceOnce(text, 'r.on(`delta`,e=>{try{n.parseLogLine(e)}catch{}}),t.on(`rotated`', 'r.on(`delta`,e=>{try{n.parseLogLine(e)}catch{}}),r.on(`resumed`,()=>{setTimeout(()=>{dpcSubmitContinue(!1)},800)}),t.on(`rotated`', 'resume event');
  text = replaceOnce(text, 'k(`Desktop.runIpc`)(function*(){', RESUME_HELPERS + 'k(`Desktop.runIpc`)(function*(){', 'resume injector');
  text = replaceOnce(text, '}),Wv(),I.once(`before-quit`', '}),Wv(),dpcAutoContinue(dpcU),I.once(`before-quit`', 'resume boot hook');

  if (text.includes('$y=class extends oa')) throw new Error('dead spawner still present');
  fs.writeFileSync(file, text);
  console.log('patched desktop rotation: ' + path.basename(file));
}
