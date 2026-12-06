'use strict';
// ─────────────────────────────────────────────────────────────
//  메뉴 UI (DOM): 메인 메뉴 · 설정 · 조작법 · 일시정지 · 결과 화면 · 월드맵 이름표
//   키보드(↑↓ · Enter · Esc)와 마우스 둘 다 쓸 수 있다
// ─────────────────────────────────────────────────────────────
const GFX_NAMES = { pixel: '도트', '25d': '2.5D', clean: '깔끔한 2D' };
const GFX_ORDER = ['pixel', '25d', 'clean'];
const RES_NAMES = { 1: '기본', 2: '고해상도' };
const RES_DESC = { 1: '굵직한 원래 도트', 2: '점을 가로세로 절반으로 줄여 윤곽과 결이 더 고운 도트' };
const GFX_DESC = { pixel: '원래의 2D 도트 그래픽', '25d': '도트 캐릭터 · 지형 위에 3D 폭발 · 연기 · 파편과 실시간 조명', clean: '매끈한 윤곽선과 카툰풍 음영' };

const Menu = {
  game: null, el: null, kind: null, stack: [], focus: 0, buttons: [],

  init(game, ui) {
    this.game = game; this.el = ui.overlay; this.ui = ui;
    this.el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]');
      if (!b || b.disabled) return;
      this.focus = this.buttons.indexOf(b.closest('.mbtn') || b);
      this.act(b.dataset.act, b.dataset.arg);
    });
    this.el.addEventListener('mousemove', (e) => {
      const b = e.target.closest('.mbtn');
      if (b && !b.disabled) { const i = this.buttons.indexOf(b); if (i >= 0 && i !== this.focus) { this.focus = i; this.paintFocus(); } }
    });
    // 월드맵 이름표
    ui.maplabels.addEventListener('click', (e) => {
      const b = e.target.closest('[data-node]');
      if (b) game.mapClick(+b.dataset.node);
    });
    ui.mapinfo.addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]');
      if (b) this.act(b.dataset.act, b.dataset.arg);
    });
  },

  fmt(t) { return `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`; },
  pips(c) { return '★'.repeat(c) + '☆'.repeat(3 - c); },                                  // 깬 난이도 단계 (이지 · 하드 · 헬)
  diffTag(d) { return `<b style="color:${DIFFS[d].col}">${DIFFS[d].name}</b>`; },
  // 클리어 화면의 현상금 줄: 번 돈 · (이미 받은 만큼을 뺀) 실제 입금액 · 가진 돈
  payLine() {
    const p = this.game.payout || { got: 0, gain: 0 };
    return `<br>현상금 <b class="nb">$${p.got}</b>${p.gain < p.got ? ` · 전에 받은 $${p.got - p.gain} 을 뺀 <b class="nb">+$${p.gain}</b> 입금` : ' 입금'} · 가진 돈 <b class="nb">$${Save.data.money}</b>`;
  },
  keysTable() {
    return `<table class="keys">
      <tr><td>A / D</td><td>이동</td><td>Space</td><td>점프 (S+Space 백플립)</td></tr>
      <tr><td>마우스</td><td>조준</td><td>좌클릭</td><td>발사 (길게 눌러 파워 충전)</td></tr>
      <tr><td>1~0 / 휠</td><td>무기 교체</td><td>우클릭 / E</td><td>닌자로프 (A/D 흔들기 · W/S 길이 · Space 놓기)</td></tr>
      <tr><td>F</td><td>공습 요청 (무전기)</td><td>Esc / P</td><td>일시정지 · M 음소거</td></tr>
    </table>`;
  },
  btn(label, act, o = {}) {
    return `<button class="mbtn${o.cls ? ' ' + o.cls : ''}" data-act="${act}"${o.arg !== undefined ? ` data-arg="${o.arg}"` : ''}${o.disabled ? ' disabled' : ''}>${label}${o.note ? `<small>${o.note}</small>` : ''}</button>`;
  },

  // 화면 열기. push = 뒤로 가기로 돌아올 수 있게 이전 화면을 기억한다
  show(kind, push = false) {
    const g = this.game, s = g.stats, D = Save.data;
    if (push && this.kind) this.stack.push(this.kind); else if (!push) this.stack = [];
    this.kind = kind;
    let html = '', cls = '';
    if (kind === 'main') {
      const n = D.cleared.filter(Boolean).length;
      cls = 'main';
      html = `<div class="panel title">
        <div class="logo">
          <img class="mascot" src="${g.mascot('player', 'w_bazooka', -0.5)}" alt="">
          <h1><small>WORM</small>COMMANDO</h1>
          <img class="mascot flip" src="${g.mascot('grunt', 'w_bazooka', -0.3)}" alt="">
        </div>
        <div class="sub">웜 코만도 — 실시간 포격 액션</div>
        <div class="mlist">
          ${this.btn(n ? '작전 계속' : '작전 시작', 'map', { cls: 'primary', note: n ? `클리어 ${n} / 5` : '월드맵으로' })}
          ${this.btn('업그레이드', 'skills', { note: '$' + D.money })}
          ${this.btn('그래픽', 'gfx', { note: GFX_NAMES[D.gfx] + (GLX.ok ? '' : ' (WebGL 없음)') })}
          ${this.btn('설정', 'settings')}
          ${this.btn('조작법', 'help')}
        </div>
        <div class="hint">↑↓ 선택 · Enter 확인</div>
      </div>`;
    } else if (kind === 'settings') {
      const seg = GFX_ORDER.map((m) => `<button class="seg${D.gfx === m ? ' on' : ''}" data-act="setgfx" data-arg="${m}"${m !== 'pixel' && !GLX.ok ? ' disabled' : ''}>${GFX_NAMES[m]}</button>`).join('');
      const vol = Math.round(D.vol * 10), dot = D.gfx === 'pixel' || D.gfx === '25d';
      const res = [1, 2].map((k) => `<button class="seg${D.pxres === k ? ' on' : ''}" data-act="setres" data-arg="${k}"${dot ? '' : ' disabled'}>${RES_NAMES[k]}</button>`).join('');
      html = `<div class="panel"><h2>설정</h2>
        <div class="srow"><span>그래픽</span><div class="segs">${seg}</div></div>
        <div class="sdesc">${GFX_DESC[D.gfx]}${GLX.ok ? '' : ' — 이 브라우저는 WebGL2를 쓸 수 없어 도트 모드만 됩니다'}</div>
        <div class="srow"><span>도트 해상도</span><div class="segs">${res}</div></div>
        <div class="sdesc">${dot ? RES_DESC[D.pxres] : '도트 · 2.5D 그래픽에서만 쓰입니다'}</div>
        <div class="mlist wide">
          ${this.btn('소리', 'mute', { note: D.mute ? '꺼짐' : '켜짐' })}
          ${this.btn('음량', 'vol', { note: '◀ ' + '■'.repeat(vol) + '□'.repeat(10 - vol) + ' ▶' })}
          ${this.btn('화면 흔들림', 'shake', { note: D.shake ? '켜짐' : '꺼짐' })}
          ${this.btn('진행 상황 초기화', 'reset', { note: this.confirmReset ? '한 번 더 누르면 지워집니다' : '' })}
          ${this.btn('뒤로', 'back', { cls: 'primary' })}
        </div>
        <div class="hint">←→ 값 바꾸기 · Esc 뒤로</div></div>`;
    } else if (kind === 'help') {
      html = `<div class="panel"><h2>조작법</h2>${this.keysTable()}
        <div class="items">무기 1 권총 · 2 소총 · 3 기관총 · 4 저격총 · 5 수류탄 · 6 바주카 · 7 다연장 · 8 유도 미사일 · 9 다이너마이트 · 0 메가 바주카<br>
          <span class="i-h">구급상자</span> 체력 · <span class="i-w">무기 상자</span> 무기 탄약 · <span class="i-g">황금 상자</span> 강력한 무기 ·
          <span class="i-r">무전기</span> 공습 · <span class="i-p">파워 코어</span> 15초 오버차지 · 죽으면 탄약 절반</div>
        <div class="goal">목표: 각 스테이지의 <b>보스를 처치</b>하고 <b>탈출 지점</b>에 도착<br>월드맵: ←→ 이동 · ↑↓ 난이도(이지 → 하드 → 헬) · Enter 출격 · Z 전체 보기 · U 업그레이드<br>적을 처치하면 <b>현상금</b> — 클리어하면 받아서 업그레이드에 쓴다</div>
        <div class="mlist">${this.btn('뒤로', 'back', { cls: 'primary' })}</div></div>`;
    } else if (kind === 'pause') {
      html = `<div class="panel"><h2>일시정지</h2><div class="stats">${STAGES[g.stageIdx].title} · ${this.diffTag(g.diffIdx)}</div>
        <div class="mlist">
          ${this.btn('계속하기', 'resume', { cls: 'primary' })}
          ${this.btn('처음부터 다시', 'restart')}
          ${this.btn('설정', 'settings')}
          ${this.btn('조작법', 'help')}
          ${this.btn('월드맵으로', 'quit')}
        </div></div>`;
    } else if (kind === 'over') {
      html = `<div class="panel"><h2 class="bad">작전 실패</h2>
        <div class="stats">${STAGES[g.stageIdx].title} · ${this.diffTag(g.diffIdx)}<br>처치 ${s.kills} / ${s.total} · 진행도 ${Math.round(g.progress() * 100)}% · 시간 ${this.fmt(s.time)}</div>
        <div class="goal">이번에 번 현상금 <b>$${s.money}</b> 은 클리어해야 받을 수 있습니다</div>
        <div class="mlist">${this.btn('재도전', 'restart', { cls: 'primary' })}${this.btn('월드맵으로', 'quit')}</div></div>`;
    } else if (kind === 'clear') {
      const i = g.stageIdx, d = g.diffIdx, best = D.best[i][d], canNext = Save.maxDiff(i + 1) >= d;
      html = `<div class="panel"><h2 class="good">${STAGES[i].title} 클리어!</h2>
        <div class="stats">${this.diffTag(d)} · 처치 ${s.kills} / ${s.total} · 사망 ${s.deaths} · 시간 ${this.fmt(s.time)}${g.newBest ? ' <b class="nb">신기록!</b>' : best ? ` (최고 ${this.fmt(best)})` : ''}${this.payLine()}</div>
        ${g.newRank && d < 2 ? `<div class="goal">이 스테이지의 <b>${DIFFS[d + 1].name}</b> 난이도가 열렸습니다</div>` : ''}
        <div class="goal">${canNext ? `다음: <b>${STAGES[i + 1].title}</b> — 남은 탄약과 무전기를 가져갑니다` : `다음 스테이지는 <b>${DIFFS[d - 1].name}</b> 난이도를 먼저 깨야 ${DIFFS[d].name}로 갈 수 있습니다`}</div>
        <div class="mlist">${canNext ? this.btn('다음 스테이지로', 'next', { cls: 'primary', note: DIFFS[d].name }) : ''}${this.btn('업그레이드', 'skills', { note: '$' + D.money })}${this.btn('월드맵으로', 'tomap', { cls: canNext ? '' : 'primary' })}</div></div>`;
    } else if (kind === 'win') {
      html = `<div class="panel"><h2 class="good">작전 성공!</h2>
        <div class="stats">ADMIRAL 격파 — 공중 함대를 무너뜨렸습니다<br>${this.diffTag(g.diffIdx)} · 처치 ${s.kills} / ${s.total} · 사망 ${s.deaths} · 시간 ${this.fmt(s.time)}${g.newBest ? ' <b class="nb">신기록!</b>' : ''}${this.payLine()}</div>
        ${g.newRank && g.diffIdx < 2 ? `<div class="goal">이 스테이지의 <b>${DIFFS[g.diffIdx + 1].name}</b> 난이도가 열렸습니다 — 더 센 적, 더 큰 현상금</div>` : ''}
        <div class="mlist">${this.btn('월드맵으로', 'tomap', { cls: 'primary' })}${this.btn('업그레이드', 'skills', { note: '$' + D.money })}</div></div>`;
    } else if (kind === 'stages') {      // WebGL을 못 쓸 때의 스테이지 고르기
      const segs = DIFFS.map((q, k) => `<button class="seg${D.diff === k ? ' on' : ''}" data-act="setdiff" data-arg="${k}">${q.name}</button>`).join('');
      html = `<div class="panel"><h2>스테이지 선택</h2>
        <div class="srow"><span>난이도</span><div class="segs">${segs}</div></div>
        <div class="sdesc">이지를 깬 스테이지는 하드, 하드를 깬 스테이지는 헬이 열립니다 · 아직 안 열린 스테이지는 열린 난이도로 출격합니다</div>
        <div class="mlist wide">
        ${STAGES.map((st, i) => { const d = Save.diffFor(i), b = D.best[i][d]; return this.btn(st.title, 'stage', { arg: i, cls: i === (Save.unlocked(D.last) ? D.last : 0) ? 'primary' : '', disabled: !Save.unlocked(i),
          note: Save.unlocked(i) ? DIFFS[d].name + (D.cleared[i] ? ' · ' + this.pips(D.cleared[i]) : '') + (b ? ' · ' + this.fmt(b) : '') : '잠김' }); }).join('')}
        ${this.btn('업그레이드', 'skills', { note: '$' + D.money })}
        ${this.btn('뒤로', 'tomenu')}</div></div>`;
    } else if (kind === 'skills') {      // 업그레이드(스킬트리): 가지마다 위에서 아래로
      let own = 0;
      for (const q of SKILLS) if (Save.has(q.id)) own += q.cost;
      const node = (q) => {
        const has = Save.has(q.id), reqOk = !q.req.length || q.req.some((r) => Save.has(r)), can = Save.canBuy(q);
        const note = has ? '보유' : !reqOk ? '윗단계 필요' : '$' + q.cost;
        return this.btn(`<span><b>${q.name}</b><em>${q.desc}</em></span>`, 'buy', { arg: q.id, cls: 'sk ' + (has ? 'own' : can ? 'can' : reqOk ? 'poor' : 'lock'), note });
      };
      html = `<div class="panel skills"><h2>업그레이드</h2>
        <div class="stats">가진 돈 <b class="nb">$${D.money}</b> · 적을 처치하고 스테이지를 클리어하면 현상금을 받습니다</div>
        <div class="tree">${SKILL_BRANCHES.map(([k, nm]) => `<div class="branch"><h3>${nm}</h3>${SKILLS.filter((q) => q.id[0] === k).map(node).join('')}</div>`).join('')}</div>
        <div class="sdesc">산 업그레이드는 다음 출격부터 적용됩니다 · 맨 아래 단계는 바로 윗단계 둘 중 하나만 있으면 살 수 있습니다</div>
        <div class="mlist wide row">${this.btn('모두 되팔기', 'respec', { note: own ? '+$' + own + ' (전액 환불)' : '산 것이 없습니다', disabled: !own })}${this.btn('뒤로', 'back', { cls: 'primary' })}</div>
        <div class="hint">↑↓ 선택 · Enter 구매 · Esc 뒤로</div></div>`;
    }
    this.el.innerHTML = html;
    this.el.className = 'show ' + cls;
    this.buttons = [...this.el.querySelectorAll('.mbtn')];
    this.focus = clamp(this.keepFocus !== undefined ? this.keepFocus : this.buttons.findIndex((b) => b.classList.contains('primary')), 0, Math.max(0, this.buttons.length - 1));
    this.keepFocus = undefined;
    this.paintFocus();
  },
  hide() { this.el.className = ''; this.kind = null; this.stack = []; this.buttons = []; },
  refresh() { this.keepFocus = this.focus; const st = this.stack; this.show(this.kind); this.stack = st; },
  paintFocus() { this.buttons.forEach((b, i) => b.classList.toggle('focus', i === this.focus)); },

  // 키보드 조작 (Game.frameInput 이 메뉴가 떠 있을 때 부른다). 입력을 처리했으면 true
  input() {
    if (!this.kind) return false;
    const n = this.buttons.length;
    const move = (d) => { if (!n) return; let i = this.focus; for (let k = 0; k < n; k++) { i = (i + d + n) % n; if (!this.buttons[i].disabled) break; } this.focus = i; this.paintFocus(); SFX.play('empty', { vol: 0.25, pitch: 1.6 }); };
    if (Input.hit('ArrowDown', 'KeyS')) move(1);
    else if (Input.hit('ArrowUp', 'KeyW')) move(-1);
    else if (Input.hit('Enter', 'Space')) { const b = this.buttons[this.focus]; if (b && !b.disabled) this.act(b.dataset.act, b.dataset.arg); }
    else if (Input.hit('ArrowLeft', 'KeyA', 'ArrowRight', 'KeyD')) {
      const b = this.buttons[this.focus], dir = Input.hit('ArrowLeft', 'KeyA') ? -1 : 1;
      if (b && ['gfx', 'vol', 'mute', 'shake'].includes(b.dataset.act)) this.act(b.dataset.act, undefined, dir);
      else if (this.kind === 'settings') this.act('gfx', undefined, dir);
    } else if (Input.hit('Escape', 'KeyP')) {
      if (this.kind === 'pause') this.act('resume');
      else if (this.stack.length || this.kind === 'settings' || this.kind === 'help' || this.kind === 'skills') this.act('back');
      else if (this.kind === 'stages') this.act('tomenu');
    } else return false;
    return true;
  },

  act(a, arg, dir = 1) {
    const g = this.game, D = Save.data;
    const click = () => SFX.play('pickup', { vol: 0.35, pitch: 1.3 });
    if (a !== 'reset') this.confirmReset = false;
    switch (a) {
      case 'map': click(); g.openMap(D.last); break;
      case 'gfx': case 'setgfx': {
        const order = GFX_ORDER;
        let m = arg || order[(order.indexOf(D.gfx) + dir + order.length) % order.length];
        if (!GLX.ok) m = 'pixel';
        g.setGfx(m); click(); this.refresh();
        break;
      }
      case 'setres': g.setRes(+arg === 1 ? 1 : 2); click(); this.refresh(); break;
      case 'settings': click(); this.show('settings', true); break;
      case 'help': click(); this.show('help', true); break;
      case 'mute': D.mute = !D.mute; SFX.setMuted(D.mute); Save.save(); click(); this.refresh(); break;
      case 'vol': D.vol = clamp(Math.round((D.vol + dir * 0.1) * 10) / 10, 0, 1); SFX.setVolume(D.vol); Save.save(); click(); this.refresh(); break;
      case 'shake': D.shake = !D.shake; Save.save(); click(); this.refresh(); break;
      case 'reset':
        if (!this.confirmReset) { this.confirmReset = true; this.refresh(); }
        else { this.confirmReset = false; Save.resetProgress(); SFX.play('gameover', { vol: 0.4 }); this.refresh(); }
        break;
      case 'back': {
        click();
        if (this.kind === 'skills' && !this.stack.length && g.skillsFromMap) { g.skillsFromMap = false; g.openMap(WorldMap.cur); break; }   // 월드맵에서 연 업그레이드 화면
        const prev = this.stack.pop(); const st = this.stack; if (prev) { this.show(prev); this.stack = st; } else g.openMenu(); break; }
      case 'resume': g.resume(); break;
      case 'restart': g.restart(); break;
      case 'quit': case 'tomap': click(); g.openMap(g.stageIdx, a === 'tomap' && g.stageIdx < STAGES.length - 1 ? g.stageIdx + 1 : undefined); break;
      case 'next': g.nextStage(); break;
      case 'tomenu': click(); g.openMenu(); break;
      case 'stage': g.enterStage(+arg); break;
      case 'enter': g.mapClick(WorldMap.cur); break;
      case 'skills':
        click();
        if (g.state === 'map') { g.skillsFromMap = true; g.state = 'menu'; this.show('skills'); }
        else { g.skillsFromMap = false; this.show('skills', true); }
        break;
      case 'buy':
        if (Save.buy(arg)) SFX.play('pickup', { vol: 0.5, pitch: 1.6 }); else SFX.play('empty');
        this.refresh();
        break;
      case 'respec': if (Save.respec()) SFX.play('pickup', { vol: 0.4, pitch: 0.8 }); this.refresh(); break;
      case 'setdiff': g.setDiff(+arg, g.state === 'map' ? WorldMap.sel() : undefined); if (this.kind) this.refresh(); break;
      case 'zoom': click(); WorldMap.zoom = !WorldMap.zoom; break;
    }
  },

  // ── 월드맵 이름표 · 안내판 ──
  mapLabels(show) {
    const L = this.ui.maplabels, info = this.ui.mapinfo, D = Save.data;
    if (!show) { if (this.mapShown) { L.classList.remove('show'); info.classList.remove('show'); this.mapShown = false; } return; }
    if (!this.mapShown || this.mapSig === undefined) {
      L.innerHTML = MAP_NODES.map((n, i) => `<button class="mnode" data-node="${i}"><i>${i + 1}</i><span>${n.name}</span><u></u></button>`).join('');
      L.classList.add('show'); info.classList.add('show'); this.mapShown = true; this.mapSig = '';
    }
    const sel = Math.round(WorldMap.moving() ? WorldMap.target : WorldMap.pos), sig = sel + '|' + D.cleared.join('') + '|' + WorldMap.moving() + '|' + D.diff + '|' + D.money + '|' + WorldMap.zoom;
    const kids = L.children;
    for (let i = 0; i < kids.length; i++) {
      const p = WorldMap.screenOf(i), k = kids[i];
      if (!p) { k.style.display = 'none'; continue; }
      k.style.display = ''; k.style.left = (p.x * 100).toFixed(2) + '%'; k.style.top = (p.y * 100).toFixed(2) + '%';
    }
    if (sig === this.mapSig) return;
    this.mapSig = sig;
    for (let i = 0; i < kids.length; i++) {
      kids[i].className = 'mnode ' + (D.cleared[i] ? 'cleared' : Save.unlocked(i) ? 'open' : 'locked') + (i === sel ? ' sel' : '');
      kids[i].lastChild.textContent = D.cleared[i] ? this.pips(D.cleared[i]) : '';
    }
    const n = MAP_NODES[sel], open = Save.unlocked(sel), d = Save.diffFor(sel), mx = Save.maxDiff(sel), best = D.best[sel][d];
    // 난이도 고르기: 이지를 깨야 하드, 하드를 깨야 헬
    const segs = DIFFS.map((q, k) => `<button class="seg${k === d ? ' on' : ''}" data-act="setdiff" data-arg="${k}"${k > mx ? ' disabled' : ''}>${q.name}${k > mx ? ' 🔒' : ''}</button>`).join('');
    info.innerHTML = `<div class="mi-head"><b>STAGE ${sel + 1}</b> ${n.name}${D.cleared[sel] ? `<em class="ok">클리어 ${this.pips(D.cleared[sel])}</em>` : open ? '' : '<em class="no">잠김</em>'}</div>
      <div class="mi-desc">${open ? n.desc : '앞 스테이지를 클리어하면 열립니다'}</div>
      <div class="mi-meta">보스 <b>${open ? n.boss : '???'}</b>${best ? ` · ${DIFFS[d].name} 최고 기록 <b>${this.fmt(best)}</b>` : ''}${open && D.earned[sel][d] ? ` · 받은 현상금 <b>$${D.earned[sel][d]}</b>` : ''}</div>
      ${open ? `<div class="mi-diff"><span>난이도</span><div class="segs">${segs}</div><small>${mx < 2 ? `${DIFFS[mx].name}를 깨면 ${DIFFS[mx + 1].name}가 열립니다 · ` : ''}↑↓ 바꾸기</small></div>` : ''}
      <div class="mi-keys">${open ? '<button class="mi-go" data-act="enter">Enter 출격</button>' : ''}<button class="mi-btn" data-act="skills">U 업그레이드 · $${D.money}</button><button class="mi-btn" data-act="zoom">Z ${WorldMap.zoom ? '가까이 보기' : '전체 보기'}</button><span>←→ 이동 · Esc 메뉴</span></div>`;
  },
};
