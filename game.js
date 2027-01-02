/* ==========================================================================
           1. 효과음 합성 엔진 (Web Audio API - 외부 파일 불필요)
           ========================================================================== */
        let soundEnabled = true;
        let audioCtx = null;

        function ensureAudio() {
            if (!audioCtx) {
                const AudioContext = window.AudioContext || window.webkitAudioContext;
                if (AudioContext) audioCtx = new AudioContext();
            }
            if (audioCtx && audioCtx.state === 'suspended') {
                audioCtx.resume();
            }
        }

        function toggleSound() {
            soundEnabled = !soundEnabled;
            document.getElementById('soundToggleBtn').textContent = soundEnabled ? '🔊 효과음 켜짐' : '🔇 효과음 꺼짐';
        }

        function playTone(freq, type, duration, vol = 0.15, delay = 0) {
            if (!soundEnabled) return;
            try {
                ensureAudio();
                if (!audioCtx) return;
                const osc = audioCtx.createOscillator();
                const gain = audioCtx.createGain();
                osc.type = type;
                osc.frequency.setValueAtTime(freq, audioCtx.currentTime + delay);
                gain.gain.setValueAtTime(vol, audioCtx.currentTime + delay);
                gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + delay + duration);
                osc.connect(gain);
                gain.connect(audioCtx.destination);
                osc.start(audioCtx.currentTime + delay);
                osc.stop(audioCtx.currentTime + delay + duration);
            } catch (e) { /* 오디오 차단 무시 */ }
        }

        function playWoodSound() {
            [0, 0.08, 0.16, 0.24].forEach((d, idx) => {
                playTone(260 + idx * 55, 'triangle', 0.11, 0.18, d);
            });
        }

        function playMoveSound() {
            playTone(340, 'sine', 0.12, 0.15, 0);
        }

        function playCaptureSound() {
            playTone(523.25, 'triangle', 0.14, 0.2, 0);
            playTone(659.25, 'triangle', 0.14, 0.2, 0.1);
            playTone(783.99, 'triangle', 0.22, 0.22, 0.2);
        }

        function playBonusSound() {
            playTone(587.33, 'sine', 0.15, 0.18, 0);
            playTone(880, 'sine', 0.25, 0.2, 0.12);
        }

        function playFailSound() {
            playTone(320, 'sawtooth', 0.16, 0.16, 0);
            playTone(230, 'sawtooth', 0.28, 0.18, 0.14);
        }

        function createEl(tag, attrs = {}) {
            const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
            for (const [k, v] of Object.entries(attrs)) {
                el.setAttribute(k, v);
            }
            return el;
        }

        function renderAll() {
            renderBoard();
            renderBoardCorners();
            renderControls();
            updatePauseUI();
            if (typeof renderOrderDraw === 'function') renderOrderDraw();
        }

        /* ----- 일시정지 -----
           - 제한 시간과 AI / 자동 진행이 멈추고, 던지기·말 이동이 막힙니다.
           - 온라인에서는 방 전체에 같이 적용됩니다 (누구나 멈추고 계속할 수 있음). */
        const pausedQueue = [];

        // 일시정지 중이면 fn 을 보관했다가 계속하기 때 실행합니다. (보관했으면 true)
        function deferIfPaused(fn) {
            if (!state.paused) return false;
            if (!pausedQueue.includes(fn)) pausedQueue.push(fn);
            return true;
        }

        function canPauseNow() {
            const modeOpen = !document.getElementById('modeModal').classList.contains('hidden');
            if (modeOpen || state.gameOver || state.lobbyOpen) return false;
            if (state.mode === 'online' && !(window.syncOnlineRoomState)) return false;
            return true;
        }

        function pauseGame() {
            if (state.paused || !canPauseNow()) return;
            state.paused = true;
            state.pausedBy = state.mode === 'online' ? state.myTeam : state.currentTurn;
            state.pausedRemainingMs = (state.timerDeadline === null || state.timerDeadline === undefined)
                ? null : Math.max(0, state.timerDeadline - Date.now());
            state.timerDeadline = null;
            if (gaugeState && gaugeState.charging) {
                gaugeState.charging = false;
                if (gaugeState.rafId) { cancelAnimationFrame(gaugeState.rafId); gaugeState.rafId = null; }
                updateGaugeVisual(0);
            }
            renderAll();
            if (state.mode === 'online') window.syncOnlineRoomState();
        }

        function resumeGame() {
            if (!state.paused) return;
            state.paused = false;
            state.pausedBy = null;
            if (state.pausedRemainingMs !== null && state.pausedRemainingMs !== undefined) {
                state.timerDeadline = Date.now() + state.pausedRemainingMs;
            }
            state.pausedRemainingMs = null;
            renderAll();
            if (state.mode === 'online') window.syncOnlineRoomState();
        }

        function settingsTogglePause() {
            closeSettingsMenu();
            if (state.paused) resumeGame(); else pauseGame();
        }

        function updatePauseUI() {
            const ov = document.getElementById('pauseOverlay');
            const btn = document.getElementById('pauseToggleBtn');
            if (btn) {
                btn.textContent = state.paused ? '▶ 계속하기' : '⏸ 일시정지';
                btn.classList.toggle('opacity-40', !state.paused && !canPauseNow());
            }
            // 계속하기가 되면(내가 누르든 방 다른 사람이 누르든) 보류했던 진행을 이어서 실행
            if (!state.paused && pausedQueue.length) pausedQueue.splice(0).forEach(fn => setTimeout(fn, 0));
            if (!ov) return;
            const show = Boolean(state.paused) && !state.gameOver;
            ov.classList.toggle('hidden', !show);
            if (show) {
                const sub = document.getElementById('pauseSubtitle');
                if (sub) {
                    const who = (state.mode === 'online' && state.pausedBy !== null && state.pausedBy !== undefined)
                        ? `${getTeamMeta(state.pausedBy).name}님이 일시정지했어요.` : '게임이 잠시 멈췄어요.';
                    sub.textContent = `${who} 제한 시간도 멈춰 있습니다.`;
                }
            }
        }

        function renderControls() {
            if (typeof renderStrategyPanel === 'function') renderStrategyPanel();
            const tMeta = getTeamMeta(state.currentTurn);
            const teamName = tMeta.name;
            const isHumanTurn = canLocalUserAct();

            const throwBtn = document.getElementById('throwBtn');
            if (!throwBtn) return;

            const baseBtnLayout = 'row-span-2 w-full h-full px-3 py-2.5 rounded-xl font-extrabold text-sm sm:text-base flex items-center justify-center text-center leading-snug select-none';

            if (typeof orderDrawActive === 'function' && orderDrawActive()) {
                const d = state.orderDraw;
                if (orderDrawLocalCanThrow()) {
                    const wm = getTeamMeta(d.waitTeam);
                    throwBtn.disabled = false;
                    throwBtn.innerHTML = `<span class="pointer-events-none select-none">${escapeHtml(wm.name)} 윷 던지기!</span>`;
                    throwBtn.className = `${baseBtnLayout} text-white shadow-lg border-b-4 transition cursor-pointer touch-none ${wm.bgClass} ${wm.hoverClass} ${wm.borderClass}`;
                } else {
                    throwBtn.disabled = true;
                    throwBtn.innerHTML = '<span class="pointer-events-none select-none">🎲 순서 정하는 중...</span>';
                    throwBtn.className = `${baseBtnLayout} text-[#8c735b] bg-[#efe4cc] border-2 border-dashed border-[#bfa47a] cursor-not-allowed`;
                }
            } else if (state.gameOver) {
                throwBtn.disabled = true;
                throwBtn.innerHTML = '<span class="pointer-events-none select-none">게임 종료</span>';
                throwBtn.className = `${baseBtnLayout} text-white/70 bg-stone-400 cursor-not-allowed`;
            } else if (!isHumanTurn) {
                throwBtn.disabled = true;
                const waitingOpponentText = (typeof strategyActive === 'function' && strategyActive())
                    ? '🧠 전략 윷<br>고르는 중...'
                    : state.autoPlaying
                    ? '시간 초과<br>자동 진행 중...'
                    : state.mode === 'online'
                    ? `${escapeHtml(teamName)} 차례<br>기다리는 중...`
                    : (state.mode === 'ai' && state.currentTurn !== 0 ? escapeHtml(getTeamMeta(state.currentTurn).name) + '(AI)<br>생각 중...' : '진행 중...');
                throwBtn.innerHTML = `<span class="pointer-events-none select-none">${waitingOpponentText}</span>`;
                throwBtn.className = `${baseBtnLayout} text-[#8c735b] bg-[#efe4cc] border-2 border-dashed border-[#bfa47a] cursor-not-allowed`;
            } else if (state.throwsLeft > 0 && !state.isAnimating && !(state.rules && state.rules.strategy)) {
                throwBtn.disabled = false;
                throwBtn.innerHTML = `<span class="pointer-events-none select-none">${escapeHtml(teamName)} 윷 던지기!</span>`;
                throwBtn.className = `${baseBtnLayout} text-white shadow-lg border-b-4 transition cursor-pointer touch-none ${tMeta.bgClass} ${tMeta.hoverClass} ${tMeta.borderClass}`;
            } else {
                throwBtn.disabled = true;
                const waitLabel = state.isAnimating ? '윷가락 날아가는 중...' : ((state.rules && state.rules.strategy && state.throwsLeft > 0) ? '🧠 전략 윷<br>고르는 중...' : '말을 선택해<br>이동하세요');
                throwBtn.innerHTML = `<span class="pointer-events-none select-none">${waitLabel}</span>`;
                throwBtn.className = `${baseBtnLayout} text-[#6b533e] bg-[#dfd0b4] border border-[#c7b08b] cursor-not-allowed`;
            }

            const movesContainer = document.getElementById('pendingMovesContainer');
            if (movesContainer) {
                movesContainer.innerHTML = '';
                if (state.pendingMoves.length === 0) {
                    movesContainer.innerHTML = '<span class="text-[11px] text-[#8c735b]">없음</span>';
                } else {
                    state.pendingMoves.forEach(m => {
                        const isBonus = m.code === 'YUT' || m.code === 'MO';
                        const isBackdo = m.code === 'BACKDO';
                        const chip = document.createElement('span');
                        chip.className = `px-2.5 py-0.5 rounded-lg text-xs font-extrabold border shadow-2xs ${
                            isBonus
                                ? 'bg-[#fff0ef] text-[#b8332a] border-[#c83e37]'
                                : (isBackdo
                                    ? 'bg-[#ebf4fd] text-[#1e4e79] border-[#235789]'
                                    : 'bg-[#f3e6ce] text-[#2b211b] border-[#b89b72]')
                        }`;
                        chip.textContent = m.name;
                        movesContainer.appendChild(chip);
                    });
                }
            }
        }

        function renderTeamPickers() {
            const og = document.getElementById('onlineTeamGrid');
            if (og) {
                og.innerHTML = '';
                [0, 1, 2, 3].forEach(k => {
                    const taken = setupSel.takenTeams.includes(k);
                    const b = teamBtnEl(k, taken);
                    b.classList.toggle('selected', setupSel.onlineTeam === k);
                    b.onclick = () => { setupSel.onlineTeam = k; renderTeamPickers(); };
                    og.appendChild(b);
                });
            }
            const lg = document.getElementById('localTeamGrid');
            if (lg) {
                const together = setupSel.localOpp === 'together';
                const cnt = Number(setupSel.localCount);
                if (together) setupSel.localTeams = setupSel.localTeams.slice(0, cnt);
                else setupSel.localTeams = setupSel.localTeams.slice(0, 1);
                lg.innerHTML = '';
                [0, 1, 2, 3].forEach(k => {
                    const idx = setupSel.localTeams.indexOf(k);
                    const b = teamBtnEl(k, false, together && idx >= 0 ? idx + 1 : 0);
                    b.classList.toggle('selected', idx >= 0);
                    b.onclick = () => {
                        if (!together) { setupSel.localTeams = [k]; }
                        else if (idx >= 0) { setupSel.localTeams.splice(idx, 1); }
                        else if (setupSel.localTeams.length < cnt) { setupSel.localTeams.push(k); }
                        renderTeamPickers();
                    };
                    lg.appendChild(b);
                });
                const lab = document.getElementById('localTeamLabel');
                const hint = document.getElementById('localTeamHint');
                if (lab) lab.textContent = together ? `참가할 팀 ${cnt}개를 골라주세요` : '내 팀을 골라주세요';
                if (hint) hint.textContent = together
                    ? `고른 순서(${setupSel.localTeams.length}/${cnt})대로 차례가 진행돼요.`
                    : '상대 AI는 남은 팀 중에서 자동으로 정해져요.';
            }
        }

        window.markTakenTeams = function (list) {
            setupSel.takenTeams = Array.isArray(list) ? list.slice() : [];
            if (setupSel.takenTeams.includes(setupSel.onlineTeam)) setupSel.onlineTeam = null;
            renderTeamPickers();
        };
        renderTeamPickers();

        function pickOpt(btn) {
            const group = btn.dataset.group;
            setupSel[group] = btn.dataset.value;
            document.querySelectorAll(`[data-group="${group}"]`).forEach(b => b.classList.toggle('selected', b === btn));
            if (group === 'localOpp') {
                const wrap = document.getElementById('localCountWrap');
                if (wrap) wrap.classList.toggle('hidden', btn.dataset.value !== 'together');
            }
            if (group === 'localOpp') {
                const sb = document.getElementById('localStrategyBtn');
                if (sb) sb.classList.toggle('hidden', btn.dataset.value === 'together');
                if (btn.dataset.value === 'together' && setupSel.localRules === 'strategy') {
                    const v = document.querySelector('[data-group="localRules"][data-value="variant"]');
                    if (v) pickOpt(v);
                }
            }
            if (group === 'localRules') {
                const w = document.getElementById('localMapWrap');
                if (w) w.classList.toggle('hidden', btn.dataset.value !== 'strategy');
                const pw = document.getElementById('localPiecesWrap');
                if (pw) pw.classList.toggle('hidden', btn.dataset.value === 'strategy');
            }
            if (group === 'onlineRules') {
                const w = document.getElementById('onlineMapWrap');
                if (w) w.classList.toggle('hidden', btn.dataset.value !== 'strategy');
                const pw = document.getElementById('onlinePiecesWrap');
                if (pw) pw.classList.toggle('hidden', btn.dataset.value === 'strategy');
                const c = document.getElementById('onlineCountWrap');
                if (c) c.classList.toggle('hidden', btn.dataset.value === 'strategy');
            }
            if (group === 'localOpp' || group === 'localCount') renderTeamPickers();
        }

        function setSetupTab(tab) {
            ['local', 'online'].forEach(name => {
                const panel = document.getElementById(`setupPanel_${name}`);
                const tabBtn = document.getElementById(`setupTab_${name}`);
                if (panel) panel.classList.toggle('hidden', name !== tab);
                if (tabBtn) tabBtn.classList.toggle('active', name === tab);
            });
            if (tab === 'online') prefillNickname();
            renderTeamPickers();
            if (typeof setOnlineModalMessage === 'function') setOnlineModalMessage('');
        }

        function resolveRulesKey(rules, map, pieces) {
            if (rules === 'strategy') return `strategy_${map || 'original'}`;
            const n = Number(pieces);
            return (n >= 2 && n < 4) ? `${rules}@${n}` : rules;
        }

        function startLocalFromUI() {
            if (setupSel.localOpp === 'ai') {
                startNewGame('ai', { ruleset: resolveRulesKey(setupSel.localRules, setupSel.localMap, setupSel.localPieces), skins: setupSel.localTeams.slice(0, 1) });
            } else {
                const cnt = Number(setupSel.localCount);
                if (setupSel.localTeams.length !== cnt) {
                    const hint = document.getElementById('localTeamHint');
                    if (hint) { hint.textContent = `팀을 ${cnt}개 골라주세요. (현재 ${setupSel.localTeams.length}개)`; hint.style.color = '#b8332a'; setTimeout(() => { hint.style.color = ''; renderTeamPickers(); }, 1800); }
                    return;
                }
                startNewGame('pvp', { playerCount: cnt, ruleset: resolveRulesKey(setupSel.localRules, null, setupSel.localPieces), skins: setupSel.localTeams.slice() });
            }
        }

        function createOnlineRoomFromUI() {
            if (window.createOnlineRoom) window.createOnlineRoom(setupSel.onlineRules === 'strategy' ? 2 : Number(setupSel.onlineCount), resolveRulesKey(setupSel.onlineRules, setupSel.onlineMap, setupSel.onlinePieces));
        }

        /* ----- 설정 메뉴 (효과음 / 규칙 안내 / 새 게임) ----- */
        function closeSettingsMenu() {
            const menu = document.getElementById('settingsMenu');
            if (menu) menu.classList.add('hidden');
        }

        function toggleSettingsMenu(ev) {
            if (ev) ev.stopPropagation();
            const menu = document.getElementById('settingsMenu');
            if (menu) menu.classList.toggle('hidden');
        }

        function settingsOpenRules() {
            closeSettingsMenu();
            openRulesModal();
        }

        function settingsNewGame() {
            closeSettingsMenu();
            openModeModal();
        }

        document.addEventListener('click', (e) => {
            if (!e.target.closest || !e.target.closest('#settingsWrap')) closeSettingsMenu();
        });

        // 새 게임: 하던 게임(온라인 방 포함)을 모두 초기화하고 설정 화면으로
        function openModeModal() {
            startNewGame('pvp', { playerCount: 2, skipModalClose: true });
            state.timerDeadline = null; // 설정 화면 뒤에서 타이머가 돌지 않게
            document.getElementById('winModal').classList.add('hidden');
            document.getElementById('modeModal').classList.remove('hidden');
        }

        function openRulesModal() {
            document.getElementById('rulesModal').classList.remove('hidden');
        }

        function closeRulesModal() {
            document.getElementById('rulesModal').classList.add('hidden');
        }

        window.onload = function () {
            state.playerCount = 2;
            applyRuleset(state.ruleset);
            state.pieces = createInitialPieces();
            state.turnStartPiecesSnapshot = clonePiecesSnapshot(state.pieces);
            renderAll();
            if (window.tryResumeOnlineSession) window.tryResumeOnlineSession();
        };
    
