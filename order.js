/* ==========================================================================
   선 정하기: 게임 시작 때 각 팀이 윷을 한 번씩 던져 차례 순서를 정합니다.
   낙 < 꽝 < 빽도 < 도 < 개 < 걸 < 윷 < 모 — 모에 가까울수록 먼저 시작.
   같은 결과가 나온 팀끼리는 다시 던져 순서를 가립니다.
   윷은 게이지 바로 던집니다 (전통 윷놀이는 게이지 없이 버튼만 눌러 던짐).
   (AI 대결 · 온라인 대전에 적용, 전략 윷놀이 포함 / 여럿이 함께는 제외)
   팀 색은 그대로 두고 차례 순서(state.turnOrder)만 바뀝니다.
   ========================================================================== */
const ORDER_RANK = { NAK: 0, KKWANG: 1, BACKDO: 2, DO: 3, GAE: 4, GEOL: 5, YUT: 6, MO: 7 };
const ORDER_THROW_GAP_MS = 2800;
let orderDrawSeq = 0;
let orderResolver = null; // { team, resolve } — 지금 던질 차례인 사람의 입력을 기다리는 중

function defaultTurnOrder(n) {
    return Array.from({ length: n }, (_, i) => i);
}

function orderDrawApplies() {
    return state.mode === 'ai' || state.mode === 'online';
}

// 선 정하기는 색다른 윷놀이와 전략 윷놀이에서 게이지로 던집니다.
function orderDrawUsesGauge() {
    return Boolean(state.rules && (state.rules.gauge || state.rules.strategy));
}

// 이 기기에서 조작하는 팀 (AI 대결: 내 팀=0 / 온라인: 내 진영)
function orderDrawLocalSeat() {
    if (state.mode === 'ai') return 0;
    if (state.mode === 'online' && Number.isInteger(state.myTeam)) return state.myTeam;
    return null;
}

function orderDrawLocalCanThrow() {
    const d = state.orderDraw;
    if (!d || !d.active || d.stage !== 'throw') return false;
    const seat = orderDrawLocalSeat();
    return seat !== null && d.waitTeam === seat;
}

// 게이지(또는 전통 규칙의 버튼)로 던진 입력을 처리
window.orderDrawSubmit = function (opts) {
    if (!orderDrawLocalCanThrow()) return;
    const seat = orderDrawLocalSeat();
    if (orderDrawIsDriver()) {
        if (orderResolver && orderResolver.team === seat) {
            const r = orderResolver.resolve;
            orderResolver = null;
            r({ isNak: Boolean(opts && opts.isNak) });
        }
    } else if (window.sendOrderThrow) {
        window.sendOrderThrow({ isNak: Boolean(opts && opts.isNak) });
        state.orderDraw.waitTeam = null; // 중복 입력 방지 (다음 동기화에서 갱신됨)
        renderAll();
    }
};

// 방장이 다른 참가자의 던지기 입력을 받음
window.orderDrawReceive = function (seat, opts) {
    const d = state.orderDraw;
    if (!d || !d.active || d.waitTeam !== seat) return;
    if (orderResolver && orderResolver.team === seat) {
        const r = orderResolver.resolve;
        orderResolver = null;
        r({ isNak: Boolean(opts && opts.isNak) });
    }
};

function orderDrawActive() {
    return Boolean(state.orderDraw && state.orderDraw.active);
}

// 이 기기가 선 정하기를 진행하는 쪽인가 (AI 대결: 항상 / 온라인: 방장만)
function orderDrawIsDriver() {
    if (state.mode === 'ai') return true;
    return state.mode === 'online' && typeof window.isOnlineHost === 'function' && window.isOnlineHost();
}

function orderSleep(ms) { return new Promise(r => setTimeout(r, ms)); }

function orderTeamName(t) {
    try { return getTeamMeta(t).name; } catch (e) { return `팀${t + 1}`; }
}

function beginOrderDraw() {
    const n = state.playerCount;
    state.turnOrder = defaultTurnOrder(n);
    state.currentTurn = 0;
    if (!orderDrawApplies()) {
        state.orderDraw = null;
        return false;
    }
    const seq = ++orderDrawSeq;
    state.orderDraw = {
        active: true, stage: 'throw', round: 1, seq,
        current: null, waitTeam: null, note: '', rounds: [], order: null
    };
    state.timerDeadline = null;
    state.throwsLeft = 0;
    renderAll();
    if (state.mode === 'online' && window.syncOnlineRoomState) window.syncOnlineRoomState();
    if (orderDrawIsDriver()) runOrderDraw(seq);
    return true;
}

async function runOrderDraw(seq) {
    const alive = () => state.orderDraw && state.orderDraw.active && state.orderDraw.seq === seq;
    const d = state.orderDraw;
    await orderSleep(700);

    async function throwFor(t, roundObj) {
        if (!alive()) return null;
        d.current = t;
        let opts = { isNak: false };
        if (state.mode === 'ai' && t === 1) {
            // AI 차례: 잠깐 생각한 뒤 자동으로 던짐
            d.waitTeam = null;
            renderAll();
            await orderSleep(900);
        } else {
            // 사람 차례: 게이지로 던질 때까지 기다림 (온라인은 25초가 지나면 자동으로 던짐)
            d.waitTeam = t;
            renderAll();
            if (state.mode === 'online' && window.syncOnlineRoomState) window.syncOnlineRoomState();
            opts = await new Promise(res => {
                orderResolver = { team: t, resolve: res };
                if (state.mode === 'online') {
                    setTimeout(() => {
                        if (orderResolver && orderResolver.resolve === res) { orderResolver = null; res({ isNak: false }); }
                    }, 25000);
                }
            });
            d.waitTeam = null;
            renderAll();
        }
        if (!alive()) return null;
        const outcome = rollYutSticks(opts);
        state.lastSticks = outcome.sticks;
        playWoodSound();
        triggerBoardYutThrowAnimation(outcome.sticks, outcome, t);
        renderAll();
        if (state.mode === 'online' && window.syncOnlineRoomState) {
            window.syncOnlineRoomState({ type: 'THROW', byTeam: t, sticks: outcome.sticks, outcome, draw: true });
        }
        // 윷이 판에 다 떨어진 뒤에 결과를 위 칸에 표시
        const showAfter = (window.lastYutBadgeDelayMs || 1400) + 500; // 큰 결과 글씨가 뜬 뒤에 위 칸에 기록
        await orderSleep(showAfter);
        if (!alive()) return null;
        roundObj.throws.push({ team: t, code: outcome.code, name: outcome.name });
        addLog(`🎲 선 정하기 · ${orderTeamName(t)}: [${outcome.name}]`);
        renderAll();
        if (state.mode === 'online' && window.syncOnlineRoomState) window.syncOnlineRoomState();
        await orderSleep(Math.max(900, ORDER_THROW_GAP_MS - showAfter));
        return outcome;
    }

    async function resolve(group, roundNo) {
        if (!alive()) return [];
        const roundObj = { round: roundNo, tie: roundNo > 1, throws: [] };
        d.rounds.push(roundObj);
        d.round = roundNo;
        d.note = roundNo > 1 ? `동점! ${group.map(orderTeamName).join(' · ')} 다시 던져요` : '';
        renderOrderDraw();
        if (state.mode === 'online' && window.syncOnlineRoomState) window.syncOnlineRoomState();
        for (const t of group) {
            if (!(await throwFor(t, roundObj)) && !alive()) return [];
        }
        const buckets = {};
        roundObj.throws.forEach(x => {
            const r = ORDER_RANK[x.code] ?? 0;
            (buckets[r] = buckets[r] || []).push(x.team);
        });
        const out = [];
        const ranks = Object.keys(buckets).map(Number).sort((a, b) => b - a);
        for (const r of ranks) {
            const tied = buckets[r];
            if (tied.length === 1) out.push(tied[0]);
            else out.push(...(await resolve(tied, roundNo + 1)));
        }
        return out;
    }

    const all = defaultTurnOrder(state.playerCount);
    const order = await resolve(all, 1);
    if (!alive()) return;

    state.turnOrder = order;
    state.currentTurn = order[0];
    d.stage = 'result';
    d.order = order.slice();
    d.current = null;
    d.note = '';
    addLog(`🏁 선 정하기 결과 · ${order.map(orderTeamName).join(' → ')} 순서로 진행합니다.`);
    renderAll();
    if (state.mode === 'online' && window.syncOnlineRoomState) window.syncOnlineRoomState();
    await orderSleep(3200);
    if (!alive()) return;

    d.active = false;
    state.orderDraw = null;
    state.throwsLeft = 1;
    state.pendingMoves = [];
    state.selectedMoveId = null;
    state.selectedPieceKey = null;
    state.turnStartPiecesSnapshot = clonePiecesSnapshot(state.pieces);
    addLog(`--- ${orderTeamName(state.currentTurn)} 차례입니다 ---`);
    resetTurnTimer();
    renderAll();
    if (state.mode === 'online' && window.syncOnlineRoomState) window.syncOnlineRoomState();
    if (state.mode === 'ai' && state.currentTurn === 1 && !state.gameOver) setTimeout(runAiStep, 750);
}

function cancelOrderDraw() {
    orderDrawSeq++;
    state.orderDraw = null;
    if (orderResolver) { const r = orderResolver.resolve; orderResolver = null; r({ isNak: false }); }
}

function renderOrderDraw() {
    // 전략 윷놀이는 평소 게이지가 없지만, 선 정하기 동안만 게이지를 보여줍니다.
    const track = document.getElementById('yutGaugeTrack');
    const note = document.getElementById('gaugeOriginalNote');
    const showGauge = Boolean(state.rules && state.rules.gauge) || (orderDrawActive() && orderDrawUsesGauge());
    if (track) track.classList.toggle('hidden', !showGauge);
    if (note) note.classList.toggle('hidden', showGauge);

    const panel = document.getElementById('orderDrawPanel');
    if (!panel) return;
    const d = state.orderDraw;
    if (!d || !d.active) {
        panel.classList.add('hidden');
        panel.innerHTML = '';
        return;
    }
    const esc = (typeof escapeHtml === 'function') ? escapeHtml : (s => String(s));
    const chip = (t) => {
        const m = getTeamMeta(t);
        return `<span style="display:inline-flex;align-items:center;gap:4px"><span style="width:10px;height:10px;border-radius:50%;background:${m.hex};display:inline-block"></span>${esc(m.name)}</span>`;
    };
    const rowsHtml = (list) => list.map(rd => {
        let r = '<div style="font-size:12.5px;margin:1px 0;color:#2b211b;line-height:1.35">';
        if (rd.tie) r += '<b style="color:#b8332a">동점 재대결</b> ';
        r += rd.throws.map(x => `${chip(x.team)} <b>${esc(x.name)}</b>`).join(' &nbsp;·&nbsp; ');
        return r + '</div>';
    }).join('');
    const all = (d.rounds || []).filter(rd => rd.throws.length || rd.tie);
    const orderHtml = (d.stage === 'result' && d.order)
        ? `<div style="margin-top:3px;padding:3px 8px;border-radius:9px;background:#fff1d6;border:1px solid #e0b36a;font-size:13px;font-weight:900;color:#2b211b">🏁 순서 &nbsp;${d.order.map(chip).join(' → ')}</div>` : '';
    const build = (list) => `<div style="font-weight:900;font-size:14px;color:#2b211b">🎲 순서 정하는 중…</div>${rowsHtml(list)}${orderHtml}`;
    let html = build(all);
    panel.innerHTML = html;
    panel.classList.remove('hidden');
    // 윷판(과 대기석 카드)을 가리지 않도록, 공간이 모자라면 지난 라운드 줄부터 접어서 위쪽에 맞춤
    const limitTop = () => {
        let top = Infinity;
        ['boardCornerTeam2', 'boardCornerTeam0', 'yutBoardSvg'].forEach(id => {
            const el = document.getElementById(id);
            if (!el) return;
            const r = (id === 'yutBoardSvg' ? el.parentElement : el).getBoundingClientRect();
            if (r.height > 0 && r.top > 40) top = Math.min(top, r.top);
        });
        return top;
    };
    let list = all.slice();
    while (list.length > 1 && panel.getBoundingClientRect().bottom > limitTop() - 4) {
        list = list.slice(1);
        panel.innerHTML = build(list);
    }
}
