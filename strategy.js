/* ==========================================================================
   전략 윷놀이 (AI 대결 · 온라인 2인 전용)
   - 윷가락 4개를 두 사람이 2개씩 나눠 갖고, 매 라운드 "내 가락 중 앞면 몇 개를 낼지"
     (2개 / 1개 / 0개) 15초 안에 고릅니다.
   - 둘 다 [준비 완료]를 누르면 즉시, 아니면 15초가 지나면 두 선택을 합쳐 결과가 나옵니다.
   - 합친 앞면 4개=모, 3개=도, 2개=개, 1개=걸, 0개=윷 (도는 빽도로도 쓸 수 있음)
   - 온라인에서는 방장이 선택을 모아 결과를 정합니다. (상대가 무엇을 골랐는지는 결과가 나오기 전까지 알 수 없음)
   ========================================================================== */
const STRATEGY_ROUND_MS = 15000;
const STRATEGY_CHOICES = [2, 1, 0]; // 내 가락 2개 중 앞면의 개수
let strategyPicks = [null, null];   // 권한자(AI 대결=내 기기 / 온라인=방장)만 가지는 비공개 선택
let strategyMine = { round: 0, choice: null, ready: false };
let strategyAiPlan = null;
let strategyLastTick = Date.now();

function isStrategyMode() { return Boolean(state.rules && state.rules.strategy); }
function strategyActive() { return isStrategyMode() && Boolean(state.strategy && state.strategy.active); }
function strategySeat() {
    if (state.mode === 'ai') return 0;
    if (state.mode === 'online' && Number.isInteger(state.myTeam)) return state.myTeam;
    return null;
}
function strategyIsAuthority() {
    return state.mode === 'ai' || (state.mode === 'online' && state.myTeam === 0);
}

function strategyReset() {
    state.strategy = null;
    strategyPicks = [null, null];
    strategyMine = { round: 0, choice: null, ready: false };
    strategyAiPlan = null;
}

function strategySync() {
    if (state.mode === 'online' && window.syncOnlineRoomState) window.syncOnlineRoomState();
}

function strategyStartRound() {
    const prev = state.strategy ? state.strategy.round : 0;
    strategyPicks = [null, null];
    state.strategy = {
        active: true,
        round: prev + 1,
        picked: [false, false],
        ready: [false, false],
        deadline: Date.now() + STRATEGY_ROUND_MS
    };
    strategyAiPlan = state.mode === 'ai'
        ? { choice: STRATEGY_CHOICES[Math.floor(Math.random() * 3)], at: Date.now() + 1500 + Math.random() * 5500 }
        : null;
    addLog(`🧠 전략 윷: ${getTeamMeta(state.currentTurn).name}이(가) 이동할 윷을 정합니다. (제한 15초)`);
    strategySync();
    renderAll();
}

// 권한자(AI 대결 / 온라인 방장)가 선택을 받습니다.
function strategySetPick(seat, choice, ready) {
    if (!strategyActive() || !(seat === 0 || seat === 1)) return;
    if (!STRATEGY_CHOICES.includes(choice)) return;
    const s = state.strategy;
    if (s.ready[seat]) return;
    strategyPicks[seat] = choice;
    s.picked[seat] = true;
    if (ready) s.ready[seat] = true;
    strategySync();
    renderAll();
    if (s.ready[0] && s.ready[1]) strategyResolve();
}

function strategyChoose(choice) {
    const seat = strategySeat();
    if (!strategyActive() || seat === null || strategyMine.ready || state.strategy.ready[seat]) return;
    strategyMine.choice = choice;
    if (strategyIsAuthority()) strategySetPick(seat, choice, false);
    else if (window.sendStrategyPick) window.sendStrategyPick(choice, false);
    renderStrategyPanel();
}

function strategyConfirm() {
    const seat = strategySeat();
    if (!strategyActive() || seat === null || strategyMine.ready || strategyMine.choice === null) return;
    strategyMine.ready = true;
    if (strategyIsAuthority()) strategySetPick(seat, strategyMine.choice, true);
    else if (window.sendStrategyPick) window.sendStrategyPick(strategyMine.choice, true);
    renderStrategyPanel();
}

function strategyOutcome(frontTotal, picks) {
    const table = {
        4: { code: 'MO', name: '모', steps: 5, bonus: true },
        3: { code: 'DO', name: '도', steps: 1, bonus: false },
        2: { code: 'GAE', name: '개', steps: 2, bonus: false },
        1: { code: 'GEOL', name: '걸', steps: 3, bonus: false },
        0: { code: 'YUT', name: '윷', steps: 4, bonus: true }
    };
    const sticks = [];
    picks.forEach(f => { for (let i = 0; i < 2; i++) sticks.push(i < f); });
    for (let i = sticks.length - 1; i > 0; i--) { // 보기 좋게 섞기 (앞면 개수는 그대로)
        const j = Math.floor(Math.random() * (i + 1));
        [sticks[i], sticks[j]] = [sticks[j], sticks[i]];
    }
    return { ...table[frontTotal], sticks, picks: picks.slice() };
}

function strategyResolve() {
    if (!strategyActive()) return;
    const picks = [0, 1].map(seat => (strategyPicks[seat] === null || strategyPicks[seat] === undefined)
        ? STRATEGY_CHOICES[Math.floor(Math.random() * 3)]
        : strategyPicks[seat]);
    const total = picks[0] + picks[1];
    const outcome = strategyOutcome(total, picks);
    state.strategy.active = false;
    strategyPicks = [null, null];
    addLog(`🧠 ${getTeamMeta(0).name} 앞면 ${picks[0]}개 + ${getTeamMeta(1).name} 앞면 ${picks[1]}개 = 앞면 ${total}개 → [${outcome.name}]`);
    strategySync(); // 선택 화면을 모두에게 먼저 닫기
    renderAll();
    performThrow({ forcedOutcome: outcome });
}

function strategyTick() {
    const now = Date.now();
    const dt = now - strategyLastTick;
    strategyLastTick = now;
    if (!isStrategyMode()) return;
    updateStrategyCountdown();
    if (!strategyIsAuthority()) return;
    if (state.gameOver || state.winPending || state.lobbyOpen) return;
    if (document.getElementById('modeModal') && !document.getElementById('modeModal').classList.contains('hidden')) return;
    if (state.paused) {
        if (strategyActive()) state.strategy.deadline += dt; // 일시정지 중에는 시간도 멈춤
        return;
    }
    if (strategyActive()) {
        const s = state.strategy;
        if (strategyAiPlan && now >= strategyAiPlan.at) {
            const plan = strategyAiPlan;
            strategyAiPlan = null;
            strategySetPick(1, plan.choice, true);
            return;
        }
        if (s.ready[0] && s.ready[1]) strategyResolve();
        else if (now >= s.deadline) strategyResolve();
        return;
    }
    if (state.throwsLeft > 0 && !state.isAnimating && !state.remoteAnimating && !state.autoPlaying) {
        strategyStartRound();
    }
}
setInterval(strategyTick, 250);

/* ----- 화면 ----- */
function strategyStickHtml(front) {
    const bg = front ? '#ecd6a4' : '#b48a56';
    const mark = front ? '<span style="font-size:10px;font-weight:900;color:#704b24;line-height:1">✕</span>'.repeat(2) : '';
    return `<span style="display:inline-flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;width:15px;height:38px;border-radius:8px;background:${bg};border:1.5px solid #704b24">${mark}</span>`;
}

function updateStrategyCountdown() {
    const el = document.getElementById('strategyTimer');
    if (!el || !strategyActive() || state.strategy.deadline === null || state.strategy.deadline === undefined) return;
    const sec = Math.max(0, Math.ceil((state.strategy.deadline - Date.now()) / 1000));
    el.textContent = `⏱ ${sec}초`;
    el.style.color = sec <= 5 ? '#b8332a' : '#5a4636';
}

function renderStrategyPanel() {
    const el = document.getElementById('strategyPanel');
    if (!el) return;
    const seat = strategySeat();
    const show = strategyActive() && seat !== null && (seat === 0 || seat === 1) && !state.gameOver;
    el.classList.toggle('hidden', !show);
    if (!show) { el.innerHTML = ''; return; }

    const s = state.strategy;
    if (strategyMine.round !== s.round) strategyMine = { round: s.round, choice: null, ready: false };
    const ready = strategyMine.ready || s.ready[seat];
    const opp = 1 - seat;
    const mover = getTeamMeta(state.currentTurn);
    const my = getTeamMeta(seat);
    el.style.border = `3px solid ${mover.hex}`;
    el.style.overflow = 'hidden';
    const labels = { 2: '앞면 2개', 1: '앞면 1개<br>뒷면 1개', 0: '뒷면 2개' };
    const sticks = { 2: [true, true], 1: [true, false], 0: [false, false] };
    const oppText = s.ready[opp] ? '준비 완료 ✅' : (s.picked[opp] ? '선택했어요 (아직 고민 중)' : '고르는 중…');

    const btns = STRATEGY_CHOICES.map(c => {
        const sel = strategyMine.choice === c;
        const style = `flex:1;padding:8px 4px;border-radius:12px;font-weight:800;font-size:12px;line-height:1.3;cursor:${ready ? 'default' : 'pointer'};` +
            `border:2px solid ${sel ? my.hex : '#cbb694'};background:${sel ? '#fff4dd' : '#fff'};color:#3d2e24;` +
            (sel ? `box-shadow:0 0 0 3px ${my.hex}33;` : '') + (ready && !sel ? 'opacity:.5;' : '');
        return `<button type="button" onclick="strategyChoose(${c})" ${ready ? 'disabled' : ''} style="${style}">` +
            `<div style="display:flex;gap:6px;justify-content:center;margin-bottom:5px">${sticks[c].map(strategyStickHtml).join('')}</div>${labels[c]}</button>`;
    }).join('');

    const canConfirm = strategyMine.choice !== null && !ready;
    const confirmStyle = `width:100%;margin-top:8px;padding:10px;border-radius:12px;font-weight:900;font-size:14px;border:none;color:#fff;` +
        `background:${ready ? '#6b8f71' : (canConfirm ? '#2f5d3a' : '#a8a08f')};cursor:${canConfirm ? 'pointer' : 'default'}`;
    el.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;margin:-12px -12px 10px;padding:9px 12px;border-radius:12px 12px 0 0;background:${mover.hex};color:#fff">
            <div style="font-size:14px;font-weight:900;line-height:1.25">🎯 ${escapeHtml(mover.name)} 차례<br><span style="font-size:11px;font-weight:700;opacity:.95">${state.currentTurn === seat ? '이번 윷으로 내가 말을 움직여요' : '이번 윷은 상대가 말을 움직여요'}</span></div>
            <div id="strategyTimer" style="font-size:14px;font-weight:900;background:#fff;border-radius:10px;padding:3px 9px;color:#5a4636"></div>
        </div>
        <div style="font-size:11px;color:#6b533e;margin-bottom:8px">내 윷가락 2개로 낼 모양을 고르세요. 상대와 합쳐서 결과가 나오고, 도가 나오면 뒤로 1칸(빽도)이에요.</div>
        <div style="display:flex;gap:8px">${btns}</div>
        <button type="button" onclick="strategyConfirm()" ${canConfirm ? '' : 'disabled'} style="${confirmStyle}">${ready ? '준비 완료! 상대를 기다리는 중…' : '✅ 준비 완료'}</button>
        <div style="margin-top:6px;text-align:center;font-size:11px;font-weight:700;color:#6b533e">상대: ${oppText}</div>`;
    updateStrategyCountdown();
}
