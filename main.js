// 직접 웹 호스팅에 배포해 Firebase 방식을 쓰시려면 아래 null 대신 Firebase 설정 객체를 넣으세요.
        // (비워두면 6자리 방 코드 + 실시간 중계 서버(MQTT) 방식으로 동작합니다.)
        const CUSTOM_FIREBASE_CONFIG = null;

        const appId = typeof __app_id !== 'undefined' ? __app_id : 'default-app-id';
        let db = null;
        let auth = null;
        let currentUser = null;
        let roomUnsubscribe = null;

        /* --------------------------------------------------------------------------
           온라인 대전 공통 상태
           - roomLink : 방 통신 채널 (MQTT 서버 + 같은 브라우저 탭 BroadcastChannel 동시 사용)
           - onlineInfo : 입장 인원 / 연결 상태 표시용
           -------------------------------------------------------------------------- */
        let roomLink = null;
        let onlineHeartbeatTimer = null;
        let onlineWatchTimer = null;
        const onlineInfo = { joined: 1, total: 2, hostSeenAt: 0, hostSilent: false, closed: false };

        /* --------------------------------------------------------------------------
           새로고침 후 재접속
           - 이 탭(sessionStorage)에 방 코드 / 내 진영 / 접속 키를 저장해 두었다가,
             새로고침하면 같은 방, 같은 진영으로 자동으로 다시 들어갑니다.
           - 방장은 입장 슬롯과 마지막 게임 상태까지 저장해서 방을 그대로 복구합니다.
           -------------------------------------------------------------------------- */
        const SESSION_KEY = 'yut_online_session_v1';
        const RESUME_MIN_TIME_MS = 15000; // 재접속한 내 차례에는 최소 15초를 보장
        let onlineSession = null;
        let hostSlotOwners = null;
        let lobbyData = { started: false, picks: [null, null, null, null] };
        let hostRematchVote = null;
        let hostApplyPick = null;

        function persistOnlineSession(payload) {
            if (!onlineSession) return;
            const data = { ...onlineSession, savedAt: Date.now() };
            if (onlineSession.role === 'host') {
                data.slotOwners = hostSlotOwners;
                data.lobby = lobbyData;
                data.payload = payload || serializeGameState();
                data.timerDeadlineAbs = state.timerDeadline;
            }
            try { sessionStorage.setItem(SESSION_KEY, JSON.stringify(data)); } catch (e) { /* 저장 불가 환경 */ }
        }

        function clearOnlineSession() {
            onlineSession = null;
            hostSlotOwners = null;
            hostApplyPick = null;
            lobbyData = { started: false, picks: [null, null, null, null] };
            try { sessionStorage.removeItem(SESSION_KEY); } catch (e) {}
        }

        function hasCloudConfig() {
            return (typeof __firebase_config !== 'undefined' && __firebase_config) || Boolean(CUSTOM_FIREBASE_CONFIG);
        }

        async function initOnlineBackend() {
            if (!hasCloudConfig()) return null;
            if (currentUser && db) return currentUser;
            const rawCfg = typeof __firebase_config !== 'undefined'
                ? JSON.parse(__firebase_config)
                : CUSTOM_FIREBASE_CONFIG;
            if (!rawCfg) return null;

            const { initializeApp } = await import("https://www.gstatic.com/firebasejs/11.6.1/firebase-app.js");
            const { getAuth, signInAnonymously, signInWithCustomToken } = await import("https://www.gstatic.com/firebasejs/11.6.1/firebase-auth.js");
            const { getFirestore } = await import("https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js");

            if (!db) {
                const app = initializeApp(rawCfg);
                db = getFirestore(app);
                auth = getAuth(app);
            }
            if (!auth.currentUser) {
                if (typeof __initial_auth_token !== 'undefined' && __initial_auth_token) {
                    await signInWithCustomToken(auth, __initial_auth_token);
                } else {
                    await signInAnonymously(auth);
                }
            }
            currentUser = auth.currentUser;
            return currentUser;
        }

        function generateRoomCode() {
            const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
            let code = '';
            for (let i = 0; i < 6; i++) {
                code += chars[Math.floor(Math.random() * chars.length)];
            }
            return code;
        }

        function setOnlineModalMessage(msg, isError = true) {
            const el = document.getElementById('onlineModalMessage');
            if (!el) return;
            if (!msg) {
                el.classList.add('hidden');
                el.textContent = '';
                return;
            }
            el.textContent = msg;
            el.className = `text-xs font-bold text-center ${isError ? 'text-[#b8332a]' : 'text-[#2f5d3a]'}`;
            el.classList.remove('hidden');
        }

        /* --------------------------------------------------------------------------
           상태 직렬화 / 수신 적용
           - 기기마다 시계가 달라 Date.now() 비교로 최신 여부를 판단하면 업데이트가 버려질 수 있으므로
             시계와 무관한 증가 번호(rev)로 순서를 판단합니다.
           -------------------------------------------------------------------------- */
        function serializeGameState() {
            return {
                playerCount: state.playerCount,
                currentTurn: state.currentTurn,
                throwsLeft: state.throwsLeft,
                pendingMoves: JSON.stringify(state.pendingMoves),
                gameOver: state.gameOver,
                finished: JSON.stringify(state.finished || []),
                winPending: Boolean(state.winPending),
                timeoutStrikes: JSON.stringify(state.timeoutStrikes || [false, false, false, false]),
                timerLimitMs: state.timerLimitMs || 45000,
                pieces: JSON.stringify(state.pieces),
                turnStartPiecesSnapshot: JSON.stringify(state.turnStartPiecesSnapshot),
                lastAction: state.lastAction ? JSON.stringify(state.lastAction) : null,
                rev: state.rev || 0,
                turnOrder: JSON.stringify(state.turnOrder || []),
                orderDraw: (state.orderDraw && state.orderDraw.active) ? JSON.stringify(state.orderDraw) : null,
                ruleset: state.ruleset,
                nicknames: state.nicknames || ['', '', '', ''],
                skins: state.skins || [0, 1, 2, 3],
                strategy: state.strategy ? {
                    active: Boolean(state.strategy.active),
                    round: state.strategy.round,
                    picked: state.strategy.picked,
                    ready: state.strategy.ready,
                    remainingMs: (state.strategy.deadline === null || state.strategy.deadline === undefined) ? null : Math.max(0, state.strategy.deadline - Date.now())
                } : null,
                paused: Boolean(state.paused),
                pausedBy: state.pausedBy,
                pausedRemainingMs: state.pausedRemainingMs,
                timerRemainingMs: (state.timerDeadline === null || state.timerDeadline === undefined)
                    ? null
                    : Math.max(0, state.timerDeadline - Date.now()),
                updatedAt: Date.now()
            };
        }

        window.sendStrategyPick = function (choice, ready) {
            if (roomLink && onlineSession) roomLink.send('STRAT_PICK', { clientKey: onlineSession.clientKey, choice, ready });
        };

        window.requestRematch = function () {
            if (state.mode !== 'online' || !state.gameOver || !onlineSession) return;
            if (onlineSession.role === 'host') {
                if (hostRematchVote) hostRematchVote(0);
            } else if (roomLink) {
                if (!rematchState.votes.includes(state.myTeam)) rematchState.votes.push(state.myTeam);
                roomLink.send('REMATCH', { clientKey: onlineSession.clientKey });
                updateRematchUI();
            }
        };

        window.sendOrderThrow = function (opts) {
            if (roomLink && onlineSession) roomLink.send('ORDER_THROW', { clientKey: onlineSession.clientKey, isNak: Boolean(opts && opts.isNak) });
        };

        window.isOnlineHost = function () { return Boolean(onlineSession && onlineSession.role === 'host'); };

        window.syncOnlineRoomState = async function (extraAction = null) {
            if (state.mode !== 'online') return;
            if (extraAction) {
                state.lastAction = { ...extraAction, id: `${Date.now()}_${Math.random()}` };
            }
            state.rev = (state.rev || 0) + 1;
            const payload = serializeGameState();
            persistOnlineSession(payload);

            // 1) 6자리 코드 방: MQTT 서버 + 같은 브라우저 탭 채널로 전송
            if (roomLink) {
                roomLink.send('SYNC_STATE', { senderTeam: state.myTeam, payload });
                return;
            }

            // 2) 클라우드 Firestore 동기화
            if (hasCloudConfig() && state.roomCode && db && currentUser) {
                try {
                    const { doc, updateDoc } = await import("https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js");
                    const roomRef = doc(db, 'artifacts', appId, 'public', 'data', 'yutnori_rooms', state.roomCode);
                    await updateDoc(roomRef, payload);
                } catch (err) {
                    console.error('온라인 상태 동기화 오류:', err);
                }
            }
        };

        // 내가 말을 움직일 때 호출: 다른 참가자 화면에서 같은 이동 연출을 재생하도록 알림
        window.broadcastMoveAnim = function (ev) {
            if (roomLink) roomLink.send('ANIM', { event: ev });
        };

        function applyIncomingRemoteState(data, forceApply = false, retry = 0) {
            if (!data) return;
            const incomingRev = Number(data.rev) || 0;
            // 이미 반영한 상태이거나 더 오래된 상태는 무시
            if (!forceApply && incomingRev <= (state.rev || 0)) return;

            // 내 화면에서 애니메이션 중이면 버리지 않고 잠시 뒤에 다시 적용
            if (state.isAnimating || state.remoteAnimating) {
                if (retry < 100) setTimeout(() => applyIncomingRemoteState(data, forceApply, retry + 1), 100);
                return;
            }
            state.rev = incomingRev;
            if (data.ruleset && data.ruleset !== state.ruleset) applyRuleset(data.ruleset);
            if (Array.isArray(data.nicknames)) state.nicknames = data.nicknames.slice(0, 4).map(cleanNickname);
            if (Array.isArray(data.skins)) state.skins = completeSkins(data.skins.map(Number));

            let pendingKnockout = null;
            if (data.lastAction) {
                try {
                    const parsedAction = JSON.parse(data.lastAction);
                    if (parsedAction && parsedAction.id !== state.lastProcessedActionId) {
                        state.lastProcessedActionId = parsedAction.id;
                        if (!forceApply && (parsedAction.byTeam !== state.myTeam || (parsedAction.outcome && parsedAction.outcome.picks) || parsedAction.draw) && parsedAction.type === 'THROW') {
                            playWoodSound();
                            triggerBoardYutThrowAnimation(parsedAction.sticks, parsedAction.outcome, parsedAction.byTeam);
                            if (parsedAction.outcome && parsedAction.outcome.picks) {
                                const pk = parsedAction.outcome.picks;
                                addLog(`🧠 ${getTeamMeta(0).name} 앞면 ${pk[0]}개 + ${getTeamMeta(1).name} 앞면 ${pk[1]}개 = 앞면 ${pk[0] + pk[1]}개 → [${parsedAction.outcome.name}]`);
                            }
                        }
                        if (!forceApply && parsedAction.byTeam !== state.myTeam && parsedAction.type === 'MOVE' && parsedAction.knockout) {
                            pendingKnockout = { k: parsedAction.knockout, byTeam: parsedAction.byTeam };
                        }
                    }
                } catch (e) { /* 무시 */ }
            }

            const prevGameOver = state.gameOver;
            const prevWinPending = Boolean(state.winPending);
            if (data.playerCount) state.playerCount = data.playerCount;
            state.currentTurn = data.currentTurn ?? 0;
            state.throwsLeft = data.throwsLeft ?? 1;
            // 방 참가자 화면의 남은 시간도 현재 차례인 사람의 기기와 맞춤
            state.timerDeadline = (data.timerRemainingMs === null || data.timerRemainingMs === undefined)
                ? null
                : Date.now() + data.timerRemainingMs;
            state.pendingMoves = data.pendingMoves ? JSON.parse(data.pendingMoves) : [];
            try { const to = data.turnOrder ? JSON.parse(data.turnOrder) : null; state.turnOrder = (Array.isArray(to) && to.length === state.playerCount) ? to : Array.from({ length: state.playerCount }, (_, i) => i); } catch (e) { state.turnOrder = Array.from({ length: state.playerCount }, (_, i) => i); }
            // 선 정하기 진행 상태 (새로고침 복원 시에는 이어가지 않고 건너뜀)
            try { state.orderDraw = (!forceApply && data.orderDraw) ? JSON.parse(data.orderDraw) : null; } catch (e) { state.orderDraw = null; }
            state.gameOver = Boolean(data.gameOver);
            try { state.finished = data.finished ? JSON.parse(data.finished) : []; } catch (e) { state.finished = []; }
            state.winPending = Boolean(data.winPending);
            try { state.timeoutStrikes = data.timeoutStrikes ? JSON.parse(data.timeoutStrikes) : [false, false, false, false]; } catch (e) { state.timeoutStrikes = [false, false, false, false]; }
            state.timerLimitMs = data.timerLimitMs || 45000;
            if (state.rules && state.rules.strategy && !(state.mode === 'online' && state.myTeam === 0 && !forceApply)) {
                state.strategy = data.strategy ? {
                    active: Boolean(data.strategy.active),
                    round: data.strategy.round,
                    picked: data.strategy.picked || [false, false],
                    ready: data.strategy.ready || [false, false],
                    deadline: (data.strategy.remainingMs === null || data.strategy.remainingMs === undefined) ? null : Date.now() + data.strategy.remainingMs
                } : null;
            }
            state.paused = Boolean(data.paused);
            state.pausedBy = (data.pausedBy === undefined) ? null : data.pausedBy;
            state.pausedRemainingMs = (data.pausedRemainingMs === undefined) ? null : data.pausedRemainingMs;
            state.pieces = data.pieces ? JSON.parse(data.pieces) : state.pieces;
            state.turnStartPiecesSnapshot = data.turnStartPiecesSnapshot
                ? JSON.parse(data.turnStartPiecesSnapshot)
                : clonePiecesSnapshot(state.pieces);

            if (state.selectedMoveId && !state.pendingMoves.some(m => m.id === state.selectedMoveId)) {
                state.selectedMoveId = state.pendingMoves.length > 0 ? state.pendingMoves[0].id : null;
            }
            if (state.currentTurn !== state.myTeam) {
                state.selectedPieceKey = null;
            }

            renderAll();
            clearRemoteGhost();
            if (onlineSession && onlineSession.role === 'host') persistOnlineSession();

            // 상대에게 잡힌 말이 날아가는 연출 (상태 반영 직후 재생)
            if (pendingKnockout) {
                playCaptureSound();
                animateCapturedPieceKnockout(pendingKnockout.k.pos, pendingKnockout.k.prevPos, pendingKnockout.k.oppTeam, pendingKnockout.k.count, pendingKnockout.byTeam);
            }

            if (prevGameOver && !state.gameOver) {
                rematchState.votes = [];
                document.getElementById('winModal').classList.add('hidden');
                const logEl = document.getElementById('gameLog');
                if (logEl) logEl.innerHTML = '';
                addLog('재대결이 시작되었습니다.');
            }

            if (state.finished.length > 0 && ((state.winPending && !prevWinPending) || (state.gameOver && !prevGameOver))) {
                showWinModal();
            } else if (prevWinPending && !state.winPending && !state.gameOver) {
                document.getElementById('winModal').classList.add('hidden');
            }
        }

        async function subscribeToCloudRoom(roomCode) {
            if (roomUnsubscribe) {
                roomUnsubscribe();
                roomUnsubscribe = null;
            }
            const { doc, onSnapshot } = await import("https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js");
            const roomRef = doc(db, 'artifacts', appId, 'public', 'data', 'yutnori_rooms', roomCode);
            let firstSnapshot = true;
            roomUnsubscribe = onSnapshot(roomRef, (snap) => {
                if (!snap.exists()) return;
                const data = snap.data();

                const total = data.playerCount || 2;
                const joined = 1 + (data.guestUid ? 1 : 0) + (data.guest2Uid ? 1 : 0);
                onlineInfo.joined = joined;
                onlineInfo.total = total;
                renderOnlineStatus();

                applyIncomingRemoteState(data, firstSnapshot);
                firstSnapshot = false;
            });
        }

        /* --------------------------------------------------------------------------
           방 통신 채널 (RoomLink)
           - 같은 6자리 코드를 쓰는 모든 기기가 한 채널을 공유합니다.
           - 전송 경로 2개를 동시에 사용하고 중복 메시지는 mid 로 걸러냅니다.
               ① MQTT(WSS) 중계 서버 : 서로 다른 기기 간 연결
               ② BroadcastChannel     : 같은 브라우저의 다른 탭/창 (서버 연결이 막혀도 동작)
           - 입장 순서에 따라 진영(청팀/녹팀)은 "방장"이 한 곳에서만 배정합니다.
           -------------------------------------------------------------------------- */
        const MQTT_BROKER_URLS = [
            'wss://broker.emqx.io:8084/mqtt',
            'wss://broker.hivemq.com:8884/mqtt'
        ];
        const MQTT_TOPIC_PREFIX = 'cheongsa/yutnori/v3/room/';

        class RoomLink {
            constructor(roomCode, onMessage) {
                this.roomCode = roomCode;
                this.onMessage = onMessage;
                this.clientId = `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
                this.links = [];
                this.mqttClients = [];
                this.seen = new Set();
                this.seq = 0;
                this.closed = false;
                this.mqttState = 'connecting'; // 'connecting' | 'ok' | 'failed'
                this.onStateChange = null;
            }

            _setMqttState(s) {
                this.mqttState = s;
                if (this.onStateChange) this.onStateChange(s);
            }

            _deliver(raw) {
                if (this.closed) return;
                let msg = raw;
                if (typeof raw === 'string') {
                    try { msg = JSON.parse(raw); } catch (e) { return; }
                }
                if (!msg || !msg.mid || msg.from === this.clientId) return;
                if (this.seen.has(msg.mid)) return;
                this.seen.add(msg.mid);
                if (this.seen.size > 500) this.seen.delete(this.seen.values().next().value);
                try { this.onMessage(msg); } catch (e) { console.error(e); }
            }

            start() {
                if ('BroadcastChannel' in window) {
                    try {
                        const bc = new BroadcastChannel(`cheongsa_yutnori_v3_${this.roomCode}`);
                        bc.onmessage = (ev) => this._deliver(ev.data);
                        this.links.push({ name: 'tab', publish: (m) => bc.postMessage(m), close: () => bc.close() });
                    } catch (e) { /* 탭 채널 사용 불가 */ }
                }
                this._connectMqtt();
            }

            _connectMqtt() {
                if (typeof mqtt === 'undefined') {
                    this._setMqttState('failed');
                    return;
                }
                const topic = `${MQTT_TOPIC_PREFIX}${this.roomCode}`;
                let pending = MQTT_BROKER_URLS.length;
                let okCount = 0;
                const finishOne = (ok) => {
                    pending -= 1;
                    if (ok) okCount += 1;
                    if (pending === 0 && okCount === 0 && !this.closed) this._setMqttState('failed');
                };

                // 모든 중계 서버에 동시에 접속해서 사용 (방장과 참가자가 서로 다른 서버에 붙는 일을 막기 위함)
                MQTT_BROKER_URLS.forEach((url, idx) => {
                    let client;
                    try {
                        client = mqtt.connect(url, {
                            clientId: `${this.clientId}_${idx}`,
                            clean: true,
                            connectTimeout: 4500,
                            reconnectPeriod: 2500
                        });
                    } catch (e) {
                        finishOne(false);
                        return;
                    }
                    this.mqttClients.push(client);

                    let settled = false;
                    const giveUp = () => {
                        if (settled) return;
                        settled = true;
                        try { client.end(true); } catch (e) {}
                        finishOne(false);
                    };
                    const timer = setTimeout(giveUp, 5200);

                    client.on('error', () => {
                        if (!settled) { clearTimeout(timer); giveUp(); }
                    });
                    client.on('message', (t, buf) => {
                        if (t === topic) this._deliver(buf.toString());
                    });
                    client.on('connect', () => {
                        if (settled) return; // 재연결 시에는 mqtt.js 가 구독을 자동 복구
                        settled = true;
                        clearTimeout(timer);
                        if (this.closed) {
                            try { client.end(true); } catch (e) {}
                            return;
                        }
                        client.subscribe(topic, { qos: 1 }, (err) => {
                            if (err || this.closed) {
                                try { client.end(true); } catch (e) {}
                                finishOne(false);
                                return;
                            }
                            this.links.push({
                                name: 'mqtt',
                                publish: (m) => client.publish(topic, JSON.stringify(m), { qos: 1, retain: false }),
                                close: () => { try { client.end(true); } catch (e) {} }
                            });
                            finishOne(true);
                            this._setMqttState('ok');
                        });
                    });
                });
            }

            send(type, body = {}) {
                if (this.closed) return;
                const msg = { type, from: this.clientId, mid: `${this.clientId}_${++this.seq}`, ...body };
                this.links.forEach(l => { try { l.publish(msg); } catch (e) {} });
            }

            close() {
                this.closed = true;
                this.links.forEach(l => l.close());
                this.links = [];
                this.mqttClients.forEach(c => { try { c.end(true); } catch (e) {} });
                this.mqttClients = [];
            }
        }

        function closeRoomLink(announce = false) {
            if (onlineHeartbeatTimer) { clearInterval(onlineHeartbeatTimer); onlineHeartbeatTimer = null; }
            if (onlineWatchTimer) { clearInterval(onlineWatchTimer); onlineWatchTimer = null; }
            const link = roomLink;
            roomLink = null;
            if (!link) return;
            if (announce && state.mode === 'online' && state.myTeam === 0) {
                link.send('ROOM_CLOSED');
                setTimeout(() => link.close(), 500);
            } else {
                link.close();
            }
        }

        function allSeatsJoined() {
            const total = onlineInfo.total || state.playerCount || 2;
            for (let t = 0; t < total; t++) if (!(state.nicknames && state.nicknames[t])) return false;
            return true;
        }

        function renderLobby() {
            const ov = document.getElementById('lobbyOverlay');
            if (!ov) return;
            const show = state.mode === 'online' && Boolean(roomLink) && !lobbyData.started;
            state.lobbyOpen = show;
            ov.classList.toggle('hidden', !show);
            if (!show) return;
            const total = onlineInfo.total || state.playerCount || 2;
            const me = state.myTeam;
            const picks = lobbyData.picks || [];
            document.getElementById('lobbyCode').textContent = state.roomCode || '';
            const joinedAll = allSeatsJoined();
            const joinedN = Array.from({ length: total }, (_, t) => t).filter(t => state.nicknames && state.nicknames[t]).length;
            const pickedN = Array.from({ length: total }, (_, t) => t).filter(t => picks[t] !== null && picks[t] !== undefined).length;
            const st = document.getElementById('lobbyStatus');
            if (onlineInfo.closed) st.textContent = '🔴 방장이 방을 닫았습니다';
            else if (!joinedAll) st.textContent = `⏳ 다른 플레이어를 기다리는 중… (${joinedN}/${total}명)`;
            else st.textContent = `🎯 팀을 골라주세요 (${pickedN}/${total}명 선택 완료)`;

            const list = document.getElementById('lobbyPlayers');
            list.innerHTML = '';
            for (let t = 0; t < total; t++) {
                const nick = state.nicknames && state.nicknames[t];
                const row = document.createElement('div');
                row.className = 'flex items-center gap-2 px-3 py-2 rounded-xl border-2 ' + (t === me ? 'bg-[#fff0ef] border-[#c83e37]' : 'bg-[#f3e6ce] border-[#d6c19c]');
                const icon = document.createElement('div');
                icon.className = 'w-8 h-8 shrink-0 rounded-full flex items-center justify-center bg-white/70 text-sm';
                const pk = picks[t];
                if (pk !== null && pk !== undefined) icon.appendChild(pieceIconSvg({ ...TEAM_META[pk], skin: pk }, 30));
                else icon.textContent = nick ? '…' : '·';
                const nm = document.createElement('div');
                nm.className = 'flex-1 min-w-0 text-sm font-extrabold truncate ' + (nick ? 'text-[#2b211b]' : 'text-[#a8917a]');
                nm.textContent = nick ? (nick + (t === 0 ? ' (방장)' : '') + (t === me ? ' · 나' : '')) : '입장 대기 중…';
                const tag = document.createElement('div');
                tag.className = 'text-[11px] font-bold text-[#6b533e] shrink-0';
                tag.textContent = (pk !== null && pk !== undefined) ? TEAM_META[pk].name : (nick ? (joinedAll ? '고르는 중' : '입장 완료') : '');
                row.appendChild(icon); row.appendChild(nm); row.appendChild(tag);
                list.appendChild(row);
            }

            const wrap = document.getElementById('lobbyTeamsWrap');
            wrap.classList.toggle('hidden', !joinedAll || onlineInfo.closed);
            const grid = document.getElementById('lobbyTeams');
            grid.innerHTML = '';
            if (joinedAll && !onlineInfo.closed) {
                for (let k = 0; k < 4; k++) {
                    const owner = Array.from({ length: total }, (_, t) => t).find(t => t !== me && picks[t] === k);
                    const b = document.createElement('button');
                    b.type = 'button';
                    b.className = 'team-btn' + (picks[me] === k ? ' selected' : '');
                    b.disabled = owner !== undefined;
                    b.appendChild(pieceIconSvg({ ...TEAM_META[k], skin: k }, 34));
                    const n1 = document.createElement('span');
                    n1.textContent = TEAM_META[k].name;
                    b.appendChild(n1);
                    if (owner !== undefined) {
                        const n2 = document.createElement('span');
                        n2.className = 'text-[10px] font-medium';
                        n2.textContent = (state.nicknames[owner] || '') ;
                        b.appendChild(n2);
                    }
                    b.onclick = () => window.pickLobbyTeam(k);
                    grid.appendChild(b);
                }
            }
        }

        window.pickLobbyTeam = function (skin) {
            if (!roomLink || state.mode !== 'online' || lobbyData.started || !allSeatsJoined()) return;
            if (onlineSession && onlineSession.role === 'host') {
                if (hostApplyPick) hostApplyPick(0, skin);
            } else if (onlineSession) {
                roomLink.send('TEAM_PICK', { clientKey: onlineSession.clientKey, skin });
            }
        };

        window.leaveLobby = function () {
            window.leaveOnlineRoom();
            const ov = document.getElementById('lobbyOverlay');
            if (ov) ov.classList.add('hidden');
            state.lobbyOpen = false;
            openModeModal();
        };

        // 게스트: 방장이 보낸 대기실 정보 반영 (시작 신호 포함)
        function applyLobbyFromHost(lobby) {
            if (!lobby || !Array.isArray(lobby.picks)) return;
            const wasStarted = lobbyData.started;
            lobbyData = { started: Boolean(lobby.started), picks: lobby.picks.slice(0, 4).map(v => (Number.isInteger(v) ? v : null)) };
            if (lobbyData.started && !wasStarted) {
                const total = onlineInfo.total || state.playerCount || 2;
                state.skins = completeSkins(lobbyData.picks.slice(0, total));
                refreshNameUI();
            }
            renderLobby();
        }

        // 닉네임 목록이 바뀌었을 때 화면 전체의 이름 표시를 갱신
        function refreshNameUI() {
            renderLobby();
            renderAll();
            if (state.roomCode && state.myTeam !== null && state.myTeam !== undefined) updateOnlineBanner(state.roomCode, state.myTeam);
            renderOnlineStatus();
        }

        function applyNamesFromHost(names, skins) {
            let changed = false;
            if (Array.isArray(names)) {
                const next = names.slice(0, 4).map(cleanNickname);
                const cur = state.nicknames || [];
                if (!(next.length === cur.length && next.every((n, i) => n === cur[i]))) { state.nicknames = next; changed = true; }
            }
            if (Array.isArray(skins)) {
                const nextS = completeSkins(skins.map(Number));
                const curS = state.skins || [];
                if (!nextS.every((n, i) => n === curS[i])) { state.skins = nextS; changed = true; }
            }
            if (changed) refreshNameUI();
        }

        function uniqueNickname(nick, slot) {
            const used = (state.nicknames || []).filter((n, i) => i !== slot && n);
            let name = nick || `플레이어${slot + 1}`;
            let candidate = name, k = 2;
            while (used.includes(candidate)) {
                const suffix = String(k++);
                candidate = Array.from(name).slice(0, Math.max(1, 8 - suffix.length)).join('') + suffix;
            }
            return candidate;
        }

        function renderOnlineStatus() {
            const el = document.getElementById('onlineConnectionStatus');
            if (!el) return;
            const { joined, total } = onlineInfo;
            let text;
            let cls;
            if (onlineInfo.closed) {
                text = '🔴 방장이 방을 닫았습니다';
                cls = 'text-red-300 font-bold';
            } else if (joined >= total) {
                text = `🟢 ${Array.from({ length: total }, (_, i) => getTeamMeta(i).name).join(' · ')} 연결 완료`;
                cls = 'text-emerald-300 font-bold';
            } else {
                text = `⏳ 입장 현황 (${joined}/${total}명)`;
                cls = 'text-amber-200 font-medium';
            }
            if (roomLink && !onlineInfo.closed) {
                if (roomLink.mqttState === 'connecting') text += ' · 서버 연결 중…';
                else if (roomLink.mqttState === 'failed') text += ' · ⚠ 서버 연결 실패 (같은 탭끼리만)';
                if (onlineInfo.hostSilent) text += ' · ⚠ 방장 응답 없음';
            }
            el.textContent = text;
            el.className = cls;
            renderLobby();
        }

        /* ------------------------------ 방장 ------------------------------ */
        function startRoomHost(playerCount = 2, resume = null, ruleset = 'variant', nickname = '', skin = 0) {
            window.leaveOnlineRoom();
            const roomCode = resume ? resume.roomCode : generateRoomCode();
            const rulesKey = (resume && resume.payload && resume.payload.ruleset) ? resume.payload.ruleset : ruleset;
            // 0: 방장(홍팀) / 1: 청팀 / 2: 녹팀 / 3: 황팀 — 슬롯을 차지한 참가자 키를 기록
            const slotOwners = { 0: 'HOST', 1: null, 2: null, 3: null };
            if (resume && resume.slotOwners) {
                for (let t = 1; t < 4; t++) slotOwners[t] = resume.slotOwners[t] || null;
            }
            hostSlotOwners = slotOwners;
            const hostNick = cleanNickname(nickname || (resume && resume.nickname) || '') || '방장';
            const hostSkin = Number.isInteger(skin) && skin >= 0 && skin < 4 ? skin : 0;
            onlineSession = { role: 'host', roomCode, myTeam: 0, playerCount, nickname: hostNick, skin: hostSkin };
            const joinedCount = () => Object.entries(slotOwners)
                .filter(([t, owner]) => Number(t) < playerCount && owner).length;

            startNewGame('online', { roomCode, myTeam: 0, playerCount, ruleset: rulesKey, skipModalClose: true });
            if (resume && resume.payload) {
                applyIncomingRemoteState(resume.payload, true);
                if (state.timerDeadline !== null && state.timerDeadline !== undefined) {
                    state.timerDeadline = Math.max(resume.timerDeadlineAbs || 0, Date.now() + RESUME_MIN_TIME_MS);
                }
            }
            lobbyData = (resume && resume.lobby && Array.isArray(resume.lobby.picks))
                ? { started: Boolean(resume.lobby.started), picks: resume.lobby.picks.slice(0, 4) }
                : { started: Boolean(resume), picks: [null, null, null, null] };
            if (!lobbyData.started) state.timerDeadline = null;
            state.nicknames = Array.isArray(state.nicknames) ? state.nicknames.slice() : ['', '', '', ''];
            state.nicknames[0] = hostNick;
            if (!(resume && resume.payload && resume.payload.skins)) state.skins = completeSkins([hostSkin]);
            onlineInfo.joined = joinedCount();
            onlineInfo.total = playerCount;
            onlineInfo.hostSilent = false;
            onlineInfo.closed = false;

            const link = new RoomLink(roomCode, (msg) => {
                if (msg.type === 'JOIN_REQUEST' && msg.clientKey) {
                    let assigned = null;
                    let fresh = false;
                    for (let t = 1; t < playerCount; t++) {
                        if (slotOwners[t] === msg.clientKey) { assigned = t; break; }
                    }
                    if (assigned === null) {
                        for (let t = 1; t < playerCount; t++) {
                            if (!slotOwners[t]) { assigned = t; fresh = true; break; }
                        }
                    }
                    if (assigned === null) {
                        link.send('JOIN_REJECTED', { clientKey: msg.clientKey, reason: 'full' });
                        return;
                    }
                    // 팀(말 모양) 선택: 이미 다른 사람이 고른 팀은 고를 수 없음
                    const taken = [];
                    for (let t = 0; t < playerCount; t++) if (t !== assigned && slotOwners[t]) taken.push(state.skins[t]);
                    const want = Number.isInteger(msg.skin) && msg.skin >= 0 && msg.skin < 4 ? msg.skin : null;
                    if (want !== null && taken.includes(want)) {
                        link.send('JOIN_REJECTED', { clientKey: msg.clientKey, reason: 'team_taken', taken });
                        return;
                    }
                    if (want !== null && state.skins[assigned] !== want) {
                        const other = state.skins.indexOf(want);
                        const sk = state.skins.slice();
                        sk[other] = sk[assigned];
                        sk[assigned] = want;
                        state.skins = sk;
                    } else if (want === null && taken.includes(state.skins[assigned])) {
                        const freeSkin = [0, 1, 2, 3].find(k => !taken.includes(k));
                        const other = state.skins.indexOf(freeSkin);
                        const sk = state.skins.slice();
                        sk[other] = sk[assigned];
                        sk[assigned] = freeSkin;
                        state.skins = sk;
                    }
                    slotOwners[assigned] = msg.clientKey;
                    state.nicknames[assigned] = uniqueNickname(cleanNickname(msg.nickname), assigned);
                    onlineInfo.joined = joinedCount();
                    refreshNameUI();
                    persistOnlineSession();
                    link.send('JOIN_ASSIGNED', {
                        names: state.nicknames, skins: state.skins, lobby: lobbyData,
                        clientKey: msg.clientKey,
                        assignedTeam: assigned,
                        playerCount,
                        ruleset: state.ruleset,
                        joinedCount: onlineInfo.joined,
                        payload: serializeGameState()
                    });
                    link.send('PRESENCE', { joinedCount: onlineInfo.joined, playerCount, rev: state.rev || 0, names: state.nicknames, skins: state.skins, lobby: lobbyData });
                } else if (msg.type === 'TEAM_PICK' && msg.clientKey) {
                    let seat = null;
                    for (let t = 1; t < playerCount; t++) if (slotOwners[t] === msg.clientKey) seat = t;
                    if (seat !== null) hostApplyPick(seat, msg.skin);
                } else if (msg.type === 'STRAT_PICK' && msg.clientKey) {
                    let seat = null;
                    for (let t = 1; t < playerCount; t++) if (slotOwners[t] === msg.clientKey) seat = t;
                    if (seat !== null && typeof strategySetPick === 'function') strategySetPick(seat, Number(msg.choice), Boolean(msg.ready));
                } else if (msg.type === 'ORDER_THROW' && msg.clientKey) {
                    let seat = null;
                    for (let t = 1; t < playerCount; t++) if (slotOwners[t] === msg.clientKey) seat = t;
                    if (seat !== null && typeof orderDrawReceive === 'function') orderDrawReceive(seat, { isNak: Boolean(msg.isNak) });
                } else if (msg.type === 'REMATCH' && msg.clientKey) {
                    let seat = null;
                    for (let t = 1; t < playerCount; t++) if (slotOwners[t] === msg.clientKey) seat = t;
                    if (seat !== null && hostRematchVote) hostRematchVote(seat);
                } else if (msg.type === 'SYNC_STATE' && msg.payload) {
                    applyIncomingRemoteState(msg.payload);
                } else if (msg.type === 'ANIM' && msg.event) {
                    playRemoteMoveAnimation(msg.event);
                } else if (msg.type === 'CHAT') {
                    receiveChat(msg);
                } else if (msg.type === 'STATE_REQUEST') {
                    if ((state.rev || 0) > (Number(msg.rev) || 0)) {
                        link.send('SYNC_STATE', { senderTeam: 0, payload: serializeGameState() });
                    }
                }
            });
            link.onStateChange = renderOnlineStatus;
            roomLink = link;

            hostApplyPick = (seat, skin) => {
                if (lobbyData.started || !Number.isInteger(skin) || skin < 0 || skin > 3) return;
                if (!allSeatsJoined()) return;
                const taken = lobbyData.picks.some((v, i) => i < playerCount && i !== seat && v === skin);
                if (!taken) lobbyData.picks[seat] = skin;
                const done = Array.from({ length: playerCount }, (_, t) => lobbyData.picks[t]).every(v => Number.isInteger(v));
                if (done) {
                    lobbyData.started = true;
                    state.skins = completeSkins(lobbyData.picks.slice(0, playerCount));
                    resetTurnTimer();
                    refreshNameUI();
                    persistOnlineSession();
                    // 선 정하기: 각 팀이 윷을 던져 차례 순서를 정한 뒤 시작 (진행 중에 방 전체에 동기화)
                    if (!(typeof beginOrderDraw === 'function' && beginOrderDraw())) window.syncOnlineRoomState();
                } else {
                    renderLobby();
                    persistOnlineSession();
                }
                link.send('PRESENCE', { joinedCount: onlineInfo.joined, playerCount, rev: state.rev || 0, names: state.nicknames, skins: state.skins, lobby: lobbyData });
            };
            hostRematchVote = (seat) => {
                if (!state.gameOver || !Number.isInteger(seat)) return;
                if (!rematchState.votes.includes(seat)) rematchState.votes.push(seat);
                if (rematchState.votes.length >= playerCount) {
                    rematchState.votes = [];
                    state.pieces = createInitialPieces();
                    state.turnStartPiecesSnapshot = clonePiecesSnapshot(state.pieces);
                    state.currentTurn = 0;
                    state.throwsLeft = 1;
                    state.pendingMoves = [];
                    state.selectedMoveId = null;
                    state.selectedPieceKey = null;
                    state.isAnimating = false;
                    state.remoteAnimating = false;
                    state.autoPlaying = false;
                    state.gameOver = false;
                    state.finished = [];
                    state.winPending = false;
                    state.timeoutStrikes = [false, false, false, false];
                    strategyReset();
                    state.paused = false;
                    state.pausedBy = null;
                    state.pausedRemainingMs = null;
                    state.lastSticks = [true, false, false, false];
                    document.getElementById('winModal').classList.add('hidden');
                    const logEl = document.getElementById('gameLog');
                    if (logEl) logEl.innerHTML = '';
                    addLog('재대결이 시작되었습니다.');
                    resetTurnTimer();
                    renderAll();
                    link.send('REMATCH_STATUS', { votes: [] });
                    if (!(typeof beginOrderDraw === 'function' && beginOrderDraw())) window.syncOnlineRoomState();
                } else {
                    link.send('REMATCH_STATUS', { votes: rematchState.votes.slice() });
                    updateRematchUI();
                }
            };
            link.start();

            onlineHeartbeatTimer = setInterval(() => {
                link.send('PRESENCE', { joinedCount: onlineInfo.joined, playerCount, rev: state.rev || 0, names: state.nicknames, skins: state.skins, lobby: lobbyData });
            }, 3000);

            document.getElementById('modeModal').classList.add('hidden');
            setOnlineModalMessage('');
            updateOnlineBanner(roomCode, 0);
            renderOnlineStatus();
            persistOnlineSession();
            if (resume) {
                renderAll();
                link.send('PRESENCE', { joinedCount: onlineInfo.joined, playerCount, rev: state.rev || 0, names: state.nicknames, skins: state.skins, lobby: lobbyData });
            }
            return roomCode;
        }

        /* ----------------------------- 참가자 ----------------------------- */
        function startRoomGuest(roomCode, resumeKey = null, nickname = '', skin = null) {
            window.leaveOnlineRoom();
            const guestNick = cleanNickname(nickname);
            const guestSkin = Number.isInteger(skin) && skin >= 0 && skin < 4 ? skin : null;
            const clientKey = resumeKey || `g${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

            return new Promise((resolve, reject) => {
                let joined = false;
                let finished = false;
                let retryTimer = null;
                let timeoutTimer = null;

                const stopTimers = () => {
                    if (retryTimer) { clearInterval(retryTimer); retryTimer = null; }
                    if (timeoutTimer) { clearTimeout(timeoutTimer); timeoutTimer = null; }
                };
                const fail = (message) => {
                    if (finished) return;
                    finished = true;
                    stopTimers();
                    closeRoomLink();
                    reject(new Error(message));
                };

                const link = new RoomLink(roomCode, (msg) => {
                    if (!joined) {
                        // 입장 응답은 내 clientKey 가 적힌 것만 처리
                        if (msg.clientKey !== clientKey) return;
                        if (msg.type === 'JOIN_REJECTED') {
                            if (msg.reason === 'team_taken') {
                                if (window.markTakenTeams) window.markTakenTeams(msg.taken || []);
                                fail('이미 다른 플레이어가 고른 팀이에요. 다른 팀을 골라주세요.');
                            } else {
                                fail('이미 정원이 모두 입장한 방입니다.');
                            }
                        } else if (msg.type === 'JOIN_ASSIGNED') {
                            const assignedTeam = msg.assignedTeam;
                            const total = msg.playerCount || 2;
                            if (assignedTeam === null || assignedTeam === undefined || assignedTeam < 1 || assignedTeam >= total) {
                                fail('이미 정원이 모두 입장한 방입니다.');
                                return;
                            }
                            joined = true;
                            finished = true;
                            stopTimers();

                            startNewGame('online', { roomCode, myTeam: assignedTeam, playerCount: total, ruleset: msg.ruleset, skipModalClose: true });
                            applyIncomingRemoteState(msg.payload, true);
                            if (Array.isArray(msg.names)) state.nicknames = msg.names.slice(0, 4).map(cleanNickname);
                            if (Array.isArray(msg.skins)) state.skins = completeSkins(msg.skins.map(Number));
                            if (msg.lobby && Array.isArray(msg.lobby.picks)) {
                                lobbyData = { started: Boolean(msg.lobby.started), picks: msg.lobby.picks.slice(0, 4).map(v => (Number.isInteger(v) ? v : null)) };
                            } else {
                                lobbyData = { started: true, picks: [null, null, null, null] };
                            }
                            if (resumeKey && state.currentTurn === assignedTeam && state.timerDeadline !== null && state.timerDeadline !== undefined) {
                                state.timerDeadline = Math.max(state.timerDeadline, Date.now() + RESUME_MIN_TIME_MS);
                            }
                            onlineSession = { role: 'guest', roomCode, clientKey, myTeam: assignedTeam, playerCount: total, nickname: guestNick, skin: guestSkin };
                            persistOnlineSession();

                            onlineInfo.joined = msg.joinedCount || (assignedTeam + 1);
                            onlineInfo.total = total;
                            onlineInfo.hostSeenAt = Date.now();
                            onlineInfo.hostSilent = false;
                            onlineInfo.closed = false;

                            document.getElementById('modeModal').classList.add('hidden');
                            setOnlineModalMessage('');
                            updateOnlineBanner(roomCode, assignedTeam);
                            renderOnlineStatus();

                            onlineWatchTimer = setInterval(() => {
                                const silent = Date.now() - onlineInfo.hostSeenAt > 10000;
                                if (silent !== onlineInfo.hostSilent) {
                                    onlineInfo.hostSilent = silent;
                                    renderOnlineStatus();
                                }
                            }, 2000);
                            resolve();
                        }
                        return;
                    }

                    // 입장 이후
                    if (msg.type === 'REMATCH_STATUS') {
                        rematchState.votes = Array.isArray(msg.votes) ? msg.votes.map(Number) : [];
                        updateRematchUI();
                    } else if (msg.type === 'SYNC_STATE' && msg.payload) {
                        applyIncomingRemoteState(msg.payload);
                    } else if (msg.type === 'ANIM' && msg.event) {
                        playRemoteMoveAnimation(msg.event);
                    } else if (msg.type === 'CHAT') {
                        receiveChat(msg);
                    } else if (msg.type === 'PRESENCE') {
                        onlineInfo.joined = msg.joinedCount || onlineInfo.joined;
                        onlineInfo.total = msg.playerCount || onlineInfo.total;
                        onlineInfo.hostSeenAt = Date.now();
                        onlineInfo.hostSilent = false;
                        renderOnlineStatus();
                        applyNamesFromHost(msg.names, msg.skins);
                        applyLobbyFromHost(msg.lobby);
                        // 메시지를 놓쳤다면 방장에게 최신 상태 요청
                        if ((Number(msg.rev) || 0) > (state.rev || 0)) {
                            link.send('STATE_REQUEST', { rev: state.rev || 0 });
                        }
                    } else if (msg.type === 'JOIN_ASSIGNED' && msg.joinedCount) {
                        onlineInfo.joined = msg.joinedCount;
                        renderOnlineStatus();
                        applyNamesFromHost(msg.names, msg.skins);
                        applyLobbyFromHost(msg.lobby);
                    } else if (msg.type === 'ROOM_CLOSED') {
                        onlineInfo.closed = true;
                        clearOnlineSession();
                        renderOnlineStatus();
                    }
                });
                roomLink = link;
                link.onStateChange = renderOnlineStatus;
                link.start();

                const sendJoinReq = () => {
                    if (joined || finished) return;
                    link.send('JOIN_REQUEST', { clientKey, nickname: guestNick, skin: guestSkin });
                };
                sendJoinReq();
                retryTimer = setInterval(sendJoinReq, 1000);

                timeoutTimer = setTimeout(() => {
                    if (joined) return;
                    if (resumeKey) {
                        fail('이전 방에 다시 연결하지 못했습니다. 방장이 방을 닫았거나 접속이 끊겼을 수 있어요.');
                    } else if (link.mqttState === 'failed') {
                        fail('실시간 서버에 연결할 수 없습니다. 같은 브라우저의 다른 탭에서 만든 방만 입장할 수 있어요. 방 코드를 확인해주세요.');
                    } else {
                        fail('해당 6자리 방 코드를 찾을 수 없습니다. 방장이 먼저 방을 만들었는지 확인해주세요.');
                    }
                }, 10000);
            });
        }


        /* --------------------------------------------------------------------------
           온라인 채팅
           - 방 통신 채널(RoomLink)로 'CHAT' 메시지를 주고받습니다. (6자리 방 코드 방식에서만 동작)
           - 메시지는 textContent 로만 그려서 HTML/스크립트가 실행되지 않습니다.
           -------------------------------------------------------------------------- */
        const chatState = { open: false, unread: 0, lastSentAt: 0 };

        function updateChatVisibility() {
            const fab = document.getElementById('chatFab');
            const panel = document.getElementById('chatPanel');
            if (!fab || !panel) return;
            const visible = Boolean(roomLink) && state.mode === 'online';
            fab.classList.toggle('hidden', !visible);
            fab.classList.toggle('flex', visible);
            if (!visible) {
                panel.classList.add('hidden');
                panel.classList.remove('flex');
                chatState.open = false;
            }
        }

        function resetChat() {
            const list = document.getElementById('chatMessages');
            if (list) {
                list.innerHTML = '<p id="chatEmptyHint" class="text-center text-[11px] text-[#8c735b] py-6">아직 메시지가 없어요.<br>인사를 건네 보세요! 👋</p>';
            }
            chatState.unread = 0;
            chatState.open = false;
            renderChatUnread();
            updateChatVisibility();
        }

        function renderChatUnread() {
            const badge = document.getElementById('chatUnreadBadge');
            if (!badge) return;
            if (chatState.unread > 0) {
                badge.textContent = chatState.unread > 9 ? '9+' : String(chatState.unread);
                badge.classList.remove('hidden');
            } else {
                badge.classList.add('hidden');
            }
        }

        window.toggleChat = function () {
            const panel = document.getElementById('chatPanel');
            if (!panel) return;
            chatState.open = !chatState.open;
            panel.classList.toggle('hidden', !chatState.open);
            panel.classList.toggle('flex', chatState.open);
            if (chatState.open) {
                // 헤더 바로 아래, 오른쪽 위에 붙여서 윷 던지기 버튼을 가리지 않게 함
                const chrome = document.getElementById('topChrome');
                panel.style.top = `${Math.max(0, chrome ? chrome.getBoundingClientRect().bottom : 48) + 6}px`;
                chatState.unread = 0;
                renderChatUnread();
                const list = document.getElementById('chatMessages');
                if (list) list.scrollTop = list.scrollHeight;
                const input = document.getElementById('chatInput');
                if (input && window.matchMedia('(pointer: fine)').matches) input.focus();
            }
        };

        function appendChatMessage(team, text, isMine) {
            const list = document.getElementById('chatMessages');
            if (!list) return;
            const hint = document.getElementById('chatEmptyHint');
            if (hint) hint.remove();

            const tMeta = getTeamMeta(team);
            const row = document.createElement('div');
            row.className = `flex flex-col ${isMine ? 'items-end' : 'items-start'}`;

            const name = document.createElement('span');
            name.className = 'text-[10px] font-extrabold mb-0.5';
            name.style.color = tMeta.hex;
            name.textContent = isMine ? `${tMeta.name} (나)` : tMeta.name;

            const bubble = document.createElement('span');
            bubble.className = 'max-w-[85%] px-2.5 py-1.5 rounded-xl border text-[12px] leading-snug break-words';
            bubble.style.borderColor = tMeta.hex;
            bubble.style.background = isMine ? tMeta.hex : '#ffffff';
            bubble.style.color = isMine ? '#ffffff' : '#2b211b';
            bubble.textContent = text;

            row.appendChild(name);
            row.appendChild(bubble);
            list.appendChild(row);
            while (list.children.length > 120) list.removeChild(list.firstChild);

            const nearBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 80;
            if (isMine || nearBottom || !chatState.open) list.scrollTop = list.scrollHeight;
        }

        function receiveChat(msg) {
            const text = String(msg.text || '').trim().slice(0, 100);
            const team = Number(msg.team);
            if (!text || ![0, 1, 2, 3].includes(team) || team === state.myTeam) return;
            appendChatMessage(team, text, false);
            if (!chatState.open) {
                chatState.unread += 1;
                renderChatUnread();
            }
            playTone(740, 'sine', 0.09, 0.1, 0);
        }

        function sendChatText(raw) {
            const text = String(raw || '').trim().slice(0, 100);
            if (!text || !roomLink || state.myTeam === null || state.myTeam === undefined) return false;
            const now = Date.now();
            if (now - chatState.lastSentAt < 400) return false; // 도배 방지
            chatState.lastSentAt = now;
            roomLink.send('CHAT', { team: state.myTeam, text });
            appendChatMessage(state.myTeam, text, true);
            return true;
        }

        window.submitChat = function (ev) {
            if (ev) ev.preventDefault();
            const input = document.getElementById('chatInput');
            if (!input) return false;
            if (sendChatText(input.value)) input.value = '';
            return false;
        };

        window.sendChatQuick = function (text) {
            sendChatText(text);
        };

        /* --------------------------------------------------------------------------
           방 만들기 / 입장 / 나가기
           -------------------------------------------------------------------------- */
        window.createOnlineRoom = async function (playerCount = 2, ruleset = 'variant') {
            const nick = readNicknameInput();
            if (!nick) {
                setOnlineModalMessage('닉네임을 입력해주세요.');
                const ni = document.getElementById('nicknameInput');
                if (ni) ni.focus();
                return;
            }
            rememberNickname(nick);
            const pickedSkin = null;
            const btn2 = document.getElementById('createOnlineRoomBtn');
            const btn3 = document.getElementById('createOnlineRoom3Btn');
            try {
                if (btn2) btn2.disabled = true;
                if (btn3) btn3.disabled = true;
                setOnlineModalMessage(`${playerCount}인 온라인 방을 생성하는 중입니다...`, false);

                if (hasCloudConfig() && playerCount <= 3) {
                    try {
                        const user = await initOnlineBackend();
                        if (user) {
                            const { doc, setDoc } = await import("https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js");
                            window.leaveOnlineRoom();
                            const roomCode = generateRoomCode();
                            startNewGame('online', { roomCode, myTeam: 0, playerCount, ruleset, skipModalClose: true });
                            onlineInfo.joined = 1;
                            onlineInfo.total = playerCount;
                            onlineInfo.closed = false;

                            const initialData = {
                                roomCode,
                                playerCount,
                                hostUid: user.uid,
                                guestUid: null,
                                guest2Uid: null,
                                ...serializeGameState()
                            };

                            await setDoc(doc(db, 'artifacts', appId, 'public', 'data', 'yutnori_rooms', roomCode), initialData);
                            await subscribeToCloudRoom(roomCode);

                            document.getElementById('modeModal').classList.add('hidden');
                            setOnlineModalMessage('');
                            updateOnlineBanner(roomCode, 0);
                            renderOnlineStatus();
                            return;
                        }
                    } catch (err) {
                        console.warn('클라우드 방 생성 실패, 6자리 실시간 모드로 전환:', err);
                    }
                }

                startRoomHost(playerCount, null, ruleset, nick, pickedSkin);
            } catch (err) {
                setOnlineModalMessage(err.message || '방 생성에 실패했습니다. 잠시 후 다시 시도해주세요.');
            } finally {
                if (btn2) btn2.disabled = false;
                if (btn3) btn3.disabled = false;
            }
        };

        window.joinOnlineRoom = async function () {
            const inputEl = document.getElementById('joinRoomCodeInput');
            const btn = document.getElementById('joinOnlineRoomBtn');
            const shortCode = (inputEl?.value || '').trim().toUpperCase();
            const nick = readNicknameInput();
            if (!nick) {
                setOnlineModalMessage('닉네임을 입력해주세요.');
                const ni = document.getElementById('nicknameInput');
                if (ni) ni.focus();
                return;
            }
            rememberNickname(nick);
            const pickedSkin = null;

            if (shortCode.length !== 6) {
                setOnlineModalMessage('6자리 방 코드를 정확히 입력해주세요.');
                return;
            }

            try {
                if (btn) btn.disabled = true;
                setOnlineModalMessage('방에 입장하는 중입니다...', false);

                if (hasCloudConfig()) {
                    let user = null;
                    try { user = await initOnlineBackend(); } catch (e) { user = null; }
                    if (user) {
                        const { doc, getDoc, updateDoc } = await import("https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js");
                        const roomRef = doc(db, 'artifacts', appId, 'public', 'data', 'yutnori_rooms', shortCode);
                        const snap = await getDoc(roomRef);

                        if (!snap.exists()) {
                            setOnlineModalMessage('존재하지 않는 방 코드입니다. 6자리 코드를 다시 확인해주세요.');
                            return;
                        }

                        const data = snap.data();
                        const roomPlayerCount = data.playerCount || 2;
                        let assignedTeam = 1;
                        if (data.hostUid === user.uid) {
                            assignedTeam = 0;
                        } else if (!data.guestUid || data.guestUid === user.uid) {
                            assignedTeam = 1;
                            await updateDoc(roomRef, { guestUid: user.uid });
                        } else if (roomPlayerCount === 3 && (!data.guest2Uid || data.guest2Uid === user.uid)) {
                            assignedTeam = 2;
                            await updateDoc(roomRef, { guest2Uid: user.uid });
                        } else {
                            setOnlineModalMessage('이미 정원이 모두 입장한 방입니다.');
                            return;
                        }

                        window.leaveOnlineRoom();
                        startNewGame('online', { roomCode: shortCode, myTeam: assignedTeam, playerCount: roomPlayerCount, skipModalClose: true });
                        onlineInfo.total = roomPlayerCount;
                        await subscribeToCloudRoom(shortCode);

                        document.getElementById('modeModal').classList.add('hidden');
                        setOnlineModalMessage('');
                        updateOnlineBanner(shortCode, assignedTeam);
                        renderOnlineStatus();
                        return;
                    }
                }

                await startRoomGuest(shortCode, null, nick, pickedSkin);
            } catch (err) {
                setOnlineModalMessage(err.message || '방 입장에 실패했습니다. 6자리 코드를 다시 확인해주세요.');
            } finally {
                if (btn) btn.disabled = false;
            }
        };

        window.leaveOnlineRoom = function () {
            if (roomUnsubscribe) {
                roomUnsubscribe();
                roomUnsubscribe = null;
            }
            closeRoomLink(true);
            clearOnlineSession();
            state.roomCode = null;
            state.myTeam = null;
            state.lobbyOpen = false;
            renderLobby();
            const bar = document.getElementById('onlineStatusBar');
            if (bar) bar.classList.add('hidden');
            resetChat();
        };

        function updateOnlineBanner(roomCode, myTeam) {
            const bar = document.getElementById('onlineStatusBar');
            const codeEl = document.getElementById('onlineRoomCodeText');
            const roleEl = document.getElementById('onlineRoleBadge');
            if (!bar || !codeEl || !roleEl) return;

            bar.classList.remove('hidden');
            codeEl.textContent = roomCode;
            const meta = getTeamMeta(myTeam);
            roleEl.textContent = meta.name !== meta.teamName ? `${meta.teamName} · ${meta.name}` : `내 팀: ${meta.teamName}`;
            roleEl.className = 'px-2 py-0.5 rounded text-white font-bold';
            roleEl.style.background = meta.skin === 3 ? '#75706a' : (meta.skin === 1 ? '#b7791f' : meta.hex);
            updateChatVisibility();
        }

        // 페이지가 열릴 때 이전 온라인 대국이 남아 있으면 같은 방 · 같은 진영으로 복귀
        window.tryResumeOnlineSession = function () {
            if (hasCloudConfig()) return;
            let saved = null;
            try { saved = JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null'); } catch (e) { saved = null; }
            if (!saved || !saved.roomCode || !saved.role) return;

            setOnlineModalMessage('이전 대국에 다시 연결하는 중입니다...', false);
            if (saved.role === 'host') {
                try {
                    startRoomHost(saved.playerCount || 2, saved);
                } catch (err) {
                    clearOnlineSession();
                    setOnlineModalMessage('이전 방을 복구하지 못했습니다. 새로 시작해주세요.');
                }
            } else if (saved.clientKey) {
                startRoomGuest(saved.roomCode, saved.clientKey, saved.nickname || '', Number.isInteger(saved.skin) ? saved.skin : null).catch((err) => {
                    clearOnlineSession();
                    setOnlineModalMessage(err.message || '이전 방에 다시 연결하지 못했습니다.');
                });
            } else {
                clearOnlineSession();
                setOnlineModalMessage('');
            }
        };

        window.copyRoomCode = function () {
            if (!state.roomCode) return;
            const showToast = () => {
                ['copyToast', 'lobbyCopyToast'].forEach((id) => {
                    const toast = document.getElementById(id);
                    if (toast) {
                        toast.classList.remove('hidden');
                        setTimeout(() => toast.classList.add('hidden'), 1500);
                    }
                });
            };
            const legacyCopy = () => {
                try {
                    const tempInput = document.createElement('input');
                    tempInput.value = state.roomCode;
                    document.body.appendChild(tempInput);
                    tempInput.select();
                    document.execCommand('copy');
                    document.body.removeChild(tempInput);
                    showToast();
                } catch (e) { /* 복사 불가: 방 코드는 화면에서 직접 선택 가능 */ }
            };
            if (navigator.clipboard && navigator.clipboard.writeText) {
                navigator.clipboard.writeText(state.roomCode).then(showToast).catch(legacyCopy);
            } else {
                legacyCopy();
            }
        };
    
