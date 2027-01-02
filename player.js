/* ==========================================================================
           3. 게임 상태 관리 & 진영(홍팀 · 청팀 · 녹팀) 메타데이터
           ========================================================================== */
        const TEAM_META = [
            { id: 0, name: '전사', short: '전', hex: '#c83e37', light: '#e9766f', dark: '#7f1f1a', bgClass: 'bg-[#c83e37]', hoverClass: 'hover:bg-[#b0322b]', borderClass: 'border-[#8c231e]', textClass: 'text-[#b8332a]', activeCardClass: 'bg-[#fff0ef] border-[#c83e37] ring-4 ring-[#c83e37]/25 shadow-lg scale-[1.03]' },
            { id: 1, name: '도적', short: '적', hex: '#d4a02a', light: '#f3d57a', dark: '#7a5410', bgClass: 'bg-[#b7791f]', hoverClass: 'hover:bg-[#9a6412]', borderClass: 'border-[#7c5210]', textClass: 'text-[#9a6412]', activeCardClass: 'bg-[#fff8e6] border-[#b7791f] ring-4 ring-[#b7791f]/25 shadow-lg scale-[1.03]' },
            { id: 2, name: '주술사', short: '술', hex: '#235789', light: '#5b8fc4', dark: '#12304f', bgClass: 'bg-[#235789]', hoverClass: 'hover:bg-[#1b456e]', borderClass: 'border-[#143454]', textClass: 'text-[#235789]', activeCardClass: 'bg-[#ebf4fd] border-[#235789] ring-4 ring-[#235789]/25 shadow-lg scale-[1.03]' },
            { id: 3, name: '도사', short: '사', hex: '#8a857c', light: '#c4bfb5', dark: '#4a463f', bgClass: 'bg-[#75706a]', hoverClass: 'hover:bg-[#5e5a55]', borderClass: 'border-[#46423e]', textClass: 'text-[#5e5a55]', activeCardClass: 'bg-[#f1efec] border-[#75706a] ring-4 ring-[#75706a]/25 shadow-lg scale-[1.03]' }
        ];

        function escapeHtml(v) {
            return String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
        }

        function cleanNickname(raw) {
            let t = String(raw || '')
                .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff]/g, '')
                .replace(/\s+/g, ' ')
                .trim();
            return Array.from(t).slice(0, 8).join('').trim();
        }

        function nicknameInitial(nick) {
            const c = Array.from(nick)[0] || '';
            return c.toUpperCase();
        }

        const NICK_STORE_KEY = 'yut_nickname_v1';
        function readNicknameInput() {
            const el = document.getElementById('nicknameInput');
            return cleanNickname(el ? el.value : '');
        }
        function rememberNickname(n) {
            try { localStorage.setItem(NICK_STORE_KEY, n); } catch (e) {}
        }
        function prefillNickname() {
            const el = document.getElementById('nicknameInput');
            if (!el || el.value) return;
            try { el.value = cleanNickname(localStorage.getItem(NICK_STORE_KEY) || ''); } catch (e) {}
        }

        // seat(차례 순번) -> skin(병뚜껑/동전/칩/조약돌) 매핑. 닉네임이 있으면 이름만 닉네임으로 표시
        function completeSkins(chosen) {
            const out = [];
            (chosen || []).forEach(k => { if ([0, 1, 2, 3].includes(k) && !out.includes(k)) out.push(k); });
            for (let k = 0; k < 4; k++) if (!out.includes(k)) out.push(k);
            return out.slice(0, 4);
        }

        function getTeamMeta(seat) {
            const skins = (state && state.skins) || [0, 1, 2, 3];
            const skin = [0, 1, 2, 3].includes(skins[seat]) ? skins[seat] : (TEAM_META[seat] ? seat : 0);
            const base = TEAM_META[skin];
            const nick = (state.mode === 'online' && state.nicknames) ? state.nicknames[seat] : '';
            return { ...base, skin, teamName: base.name, name: nick || base.name };
        }

        // 말 모양: 병뚜껑 / 동전 / 칩 / 조약돌
        function drawPiece(parent, meta, cx, cy, r, count, stroke, sw) {
            const g = createEl('g', {});
            const skin = meta.skin;
            // 픽셀마을 말: 도트 캐릭터 (0 전사 · 1 도적 · 2 주술사 · 3 도사)
            const SPR = [
              [ // 전사: 투구 + 검
                '...oooo....','..oddddo..w','..odlldo..w','..oseseo..w','..osssso..w','.occccccoow','oscccccsoow','oocgggcoow.','..occccoo..','..oddoddo..','..obbobbo..','..ooo.ooo..'],
              [ // 도적: 두건 + 복면 + 단검
                '...oooo....','..occcco...','.occccccdo.','.ocseseco..','.ocddddco..','.occccccoo.','ooscccccsow','.occgggcooW','..occccoo..','..oddoddo..','..obbobbo..','..ooo.ooo..'],
              [ // 주술사: 뾰족모자 + 수염 + 지팡이
                '....oo...g.','...oddo..gg','..oddddo.gb','.oooooooobo','..oseseo.ob','..owwwwo.ob','.occcwccoob','oscccwcccsb','.occcccco.b','.occcccco.b','.odcccdo..b','..ooooo...o'],
              [ // 도사: 상투 + 긴 도포 + 부적
                '...ooo.....','..ohhho....','..oseseo...','..osssso...','.occccccco.','oscclcclcso','.occgggcco.','.occcccco.W','.occcccco.W','.odcccccdo.','.odddddddo.','.ooooooooo.']
            ];
            const spr = SPR[((meta.skin | 0) % 4 + 4) % 4];
            const sw0 = 11, sh0 = spr.length;
            const pal = { o: '#2a1608', s: '#f6c9a0', e: '#2a1608', h: '#3a2414', c: meta.hex, d: meta.dark, l: meta.light, g: '#f2c04a', w: '#eeeeee', W: '#fff3c0', b: '#7a4d27' };
            const sprite = (px, py, rr, shadow) => {
                const cell = (rr * 3.1) / sh0;
                const x0 = px - (sw0 * cell) / 2, y1 = py + rr * 1.15, y0 = y1 - sh0 * cell;
                if (shadow) g.appendChild(createEl('ellipse', { cx: px + 1, cy: y1 - cell * 0.3, rx: rr * 0.95, ry: rr * 0.26, fill: 'rgba(40,20,5,0.38)' }));
                const grp = createEl('g', { 'shape-rendering': 'crispEdges' });
                for (let ry = 0; ry < sh0; ry++) {
                    const row = spr[ry];
                    for (let rx = 0; rx < row.length; rx++) {
                        const ch = row[rx];
                        if (ch === '.' || !pal[ch]) continue;
                        grp.appendChild(createEl('rect', { x: (x0 + rx * cell).toFixed(2), y: (y0 + ry * cell).toFixed(2), width: (cell + 0.35).toFixed(2), height: (cell + 0.35).toFixed(2), fill: pal[ch] }));
                    }
                }
                g.appendChild(grp);
                return { cell, x0, y0 };
            };
            if (count > 1) {
                // 업기: 업힌 말이 등 뒤에서 목을 감싸고, 다리는 업은 말 옆구리로 늘어짐. 2개든 4개든 그림은 같고 숫자만 다름
                const rr = r * 0.92;
                sprite(cx + r * 0.08, cy - r * 0.62, rr, false);
                const car = sprite(cx - r * 0.04, cy + r * 0.3, rr, true);
                const C = (col, row) => [(car.x0 + col * car.cell).toFixed(2), (car.y0 + row * car.cell).toFixed(2)];
                const R = (col, row, w, h, fill) => {
                    const [x, y] = C(col, row);
                    g.appendChild(createEl('rect', { x, y, width: (w * car.cell + 0.3).toFixed(2), height: (h * car.cell + 0.3).toFixed(2), fill, stroke: '#2a1608', 'stroke-width': 0.9, 'shape-rendering': 'crispEdges' }));
                };
                // 업힌 말의 다리(양옆으로 늘어짐) + 신발
                R(-0.7, 7.6, 1.5, 2.6, meta.dark);  R(-0.7, 10.2, 1.5, 0.9, '#7a4d27');
                R(10.2, 7.6, 1.5, 2.6, meta.dark);  R(10.2, 10.2, 1.5, 0.9, '#7a4d27');
                // 업힌 말의 팔(어깨 위로 앞으로 감싸 안음) + 손
                R(1.6, 4.5, 2.3, 1.2, meta.hex);   R(3.4, 5.4, 1.2, 1.2, '#f6c9a0');
                R(6.9, 4.5, 2.3, 1.2, meta.hex);   R(6.4, 5.4, 1.2, 1.2, '#f6c9a0');
                const bx = cx + r * 0.95, by = cy + r * 1.05;
                g.appendChild(createEl('rect', { x: bx - 9, y: by - 9, width: 18, height: 18, fill: '#2b211b', stroke: '#ffd166', 'stroke-width': 2, 'shape-rendering': 'crispEdges' }));
                const bt = createEl('text', { x: bx, y: by + 4.5, 'text-anchor': 'middle', fill: '#ffffff', 'font-size': '13', 'font-weight': 'bold' });
                bt.textContent = String(count);
                g.appendChild(bt);
            } else {
                sprite(cx, cy, r, true);
            }
            parent.appendChild(g);
            return g;
        }

        // 대기석 등에 쓰는 작은 말 아이콘(SVG 요소)
        function pieceIconSvg(meta, px = 32) {
            const svg = createEl('svg', { viewBox: '-28 -37 56 60', width: px, height: Math.round(px * 60 / 56) });
            svg.style.display = 'block';
            drawPiece(svg, meta, 0, 0, 17, 1, '#ffffff', 2);
            return svg;
        }

        const state = {
            mode: 'ai',           // 'ai' | 'pvp' | 'online'
            playerCount: 2,       // 2 ~ 4인
            roomCode: null,
            myTeam: null,         // 온라인 모드일 때 내 진영 (0: 홍팀, 1: 청팀, 2: 녹팀)
            lastAction: null,
            lastProcessedActionId: null,
            rev: 0,               // 온라인 상태 순서 번호 (기기 시계와 무관)
            currentTurn: 0,       // 0: 홍팀, 1: 청팀, 2: 녹팀
            throwsLeft: 1,
            pendingMoves: [],     // [{ id, code, name, steps, bonus }]
            selectedMoveId: null,
            selectedPieceKey: null, // 'waiting' | 'board-{pos}'
            isAnimating: false,
            remoteAnimating: false, // 온라인: 다른 참가자의 이동 연출을 재생 중
            timerDeadline: null,    // 제한 시간 종료 시각 (null: 타이머 없음)
            autoPlaying: false,     // 시간 초과로 자동 진행 중
            gameOver: false,
            finished: [],
            timeoutStrikes: [false, false, false, false],
            timerLimitMs: 45000,
            winPending: false,
            lastSticks: [true, false, false, false],
            pieces: [[], [], [], []],
            turnOrder: [0, 1, 2, 3], // 차례 순서 (선 정하기 결과)
            orderDraw: null,         // 선 정하기 진행 상태
            ruleset: 'variant',
            rules: RULESETS.variant,
            turnStartPiecesSnapshot: null,
            paused: false,          // 일시정지 중
            pausedBy: null,         // 일시정지한 자리(온라인)
            pausedRemainingMs: null // 일시정지 시점의 남은 제한 시간
        };

        // 팀당 말 개수: 전략 윷놀이는 2개, 나머지는 방 설정(2~4개, 기본 4개)
        function piecesPerTeam() {
            if (state.rules && state.rules.strategy) return 2;
            const n = Number(state.pieceCount);
            return (n >= 2 && n <= 4) ? n : 4;
        }

        function createInitialPieces() {
            const n = piecesPerTeam();
            return [0, 1, 2, 3].map(teamId =>
                Array.from({ length: n }, (_, id) => ({ id, team: teamId, status: 'waiting', pos: null, prevPos: null }))
            );
        }

        function canLocalUserAct() {
            if (state.isAnimating || state.gameOver || state.winPending || state.autoPlaying || state.lobbyOpen || state.paused) return false;
            if (typeof orderDrawActive === 'function' && orderDrawActive()) return false;
            if (typeof strategyActive === 'function' && strategyActive()) return false;
            if (state.mode === 'ai') return state.currentTurn === 0;
            if (state.mode === 'online') return state.currentTurn === state.myTeam;
            return true;
        }

        function clonePiecesSnapshot(pieces) {
            return pieces.map(teamList => teamList.map(p => ({ ...p })));
        }

        /* ==========================================================================
           4. 경로 계산 엔진
           ========================================================================== */
        function calculateDestination(piece, steps) {
            if (piece.status === 'waiting') {
                if (steps <= 0) return null;
                let curr = 0;
                let prev = null;
                const path = [0];
                for (let s = 0; s < steps; s++) {
                    prev = curr;
                    curr = NEXT_NORMAL[curr];
                    path.push(curr);
                }
                return { status: 'board', pos: curr, prevPos: prev, path };
            }

            if (steps === -1) {
                if (piece.pos === 1) {
                    return { status: 'board', pos: 0, prevPos: 1, path: [1, 0] };
                }
                if (piece.prevPos !== null && piece.prevPos !== undefined) {
                    return {
                        status: 'board',
                        pos: piece.prevPos,
                        prevPos: guessPrevOf(piece.prevPos),
                        path: [piece.pos, piece.prevPos]
                    };
                }
                const fallbackPrev = guessPrevOf(piece.pos);
                return {
                    status: 'board',
                    pos: fallbackPrev,
                    prevPos: guessPrevOf(fallbackPrev),
                    path: [piece.pos, fallbackPrev]
                };
            }

            let curr = piece.pos;
            let prev = piece.prevPos;
            const path = [curr];

            if (curr === 0) {
                if (state.rules && state.rules.strategy) {
                    // 전략 윷놀이: 마지막 칸에서 '도'로 나오는 기능은 없음 (개 이상이면 완주)
                    if (steps >= 2) return { status: 'goal', pos: null, prevPos: 0, path: [0] };
                    return null;
                }
                if (steps === 1) {
                    return { status: 'goal', pos: null, prevPos: 0, path: [0] };
                }
                return null;
            }

            for (let s = 0; s < steps; s++) {
                if (curr === 0) {
                    return { status: 'goal', pos: null, prevPos: 0, path };
                }
                const came = prev;
                prev = curr;
                if (curr === 22) {
                    // 중앙에 멈춰 있다가 출발하면 항상 아래쪽(27 -> 28 -> 도착)으로 내려갑니다.
                    // 이동 도중 중앙을 지나갈 때만 들어온 방향대로 직진합니다
                    // (오른쪽 지름길에서 왔으면 왼쪽 15번으로, 위쪽에서 왔으면 아래쪽으로).
                    curr = (s > 0 && (came === 21 || came === 20)) ? 23 : 27;
                } else if (s === 0 && NEXT_SHORTCUT_START[curr] !== undefined) {
                    curr = NEXT_SHORTCUT_START[curr];
                } else {
                    curr = NEXT_NORMAL[curr];
                }
                path.push(curr);
            }

            return { status: 'board', pos: curr, prevPos: prev, path };
        }

        // 전략 윷놀이에서는 '도'가 빽도(뒤로 1칸) 역할만 합니다.
        function getMovableGroups(team, steps) {
            if (steps === 1 && state.rules && state.rules.strategy) {
                // 전략 윷놀이의 '도'는 앞으로 가는 기능 없이 빽도(뒤로 1칸)로만 씁니다.
                return getMovableGroupsBase(team, -1).map(g => { g.isBack = true; return g; });
            }
            return getMovableGroupsBase(team, steps);
        }

        function getMovableGroupsBase(team, steps) {
            const groups = [];
            const teamPieces = state.pieces[team];

            const waitingList = teamPieces.filter(p => p.status === 'waiting');
            if (waitingList.length > 0) {
                const dest = calculateDestination(waitingList[0], steps);
                if (dest) {
                    groups.push({
                        type: 'waiting',
                        rep: waitingList[0],
                        pieces: [waitingList[0]],
                        dest
                    });
                }
            }

            const boardByPos = {};
            teamPieces.filter(p => p.status === 'board').forEach(p => {
                if (!boardByPos[p.pos]) boardByPos[p.pos] = [];
                boardByPos[p.pos].push(p);
            });

            Object.values(boardByPos).forEach(stack => {
                const dest = calculateDestination(stack[0], steps);
                if (dest) {
                    groups.push({
                        type: 'board',
                        rep: stack[0],
                        pieces: stack,
                        dest
                    });
                }
            });

            return groups;
        }

        /* ==========================================================================
           5. 윷 던지기, 게이지 바 및 판정
           ========================================================================== */
        const GAUGE_SAFE_MIN = 60;
        const GAUGE_SAFE_MAX = 84;
        const gaugeState = {
            charging: false,
            value: 0,
            dir: 1,
            rafId: null,
            lastTime: 0
        };

        function updateGaugeVisual(val) {
            const fillEl = document.getElementById('yutGaugeFill');
            const markerEl = document.getElementById('yutGaugeMarker');
            if (fillEl) fillEl.style.width = `${val}%`;
            if (markerEl) markerEl.style.left = `calc(${val}% - 2px)`;
        }

        let gaugeFeedbackTimer = null;

        function showGaugeFeedback(inSafeZone) {
            const labelEl = document.getElementById('gaugeFeedbackLabel');
            if (!labelEl) return;

            if (gaugeFeedbackTimer) {
                clearTimeout(gaugeFeedbackTimer);
                gaugeFeedbackTimer = null;
            }

            labelEl.textContent = inSafeZone ? 'Good' : 'Bad';
            labelEl.className = `absolute -top-2.5 right-3 px-1.5 rounded text-[10px] font-black tracking-tight shadow-xs pointer-events-none select-none border ${
                inSafeZone
                    ? 'bg-emerald-100 text-emerald-700 border-emerald-400'
                    : 'bg-rose-100 text-rose-700 border-rose-400'
            }`;

            gaugeFeedbackTimer = setTimeout(() => {
                labelEl.classList.add('hidden');
            }, 1400);
        }

        function hideGaugeFeedback() {
            const labelEl = document.getElementById('gaugeFeedbackLabel');
            if (labelEl) labelEl.classList.add('hidden');
        }

        function startGaugeCharge(e) {
            if (e && e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
            const drawing = typeof orderDrawActive === 'function' && orderDrawActive();
            if (drawing) {
                // 선 정하기: 내 차례일 때만 던질 수 있음
                if (gaugeState.charging || !orderDrawLocalCanThrow()) return;
                if (!orderDrawUsesGauge()) {
                    ensureAudio();
                    orderDrawSubmit({ isNak: false });
                    return;
                }
            } else {
                if (state.isAnimating || state.gameOver || state.winPending || state.throwsLeft <= 0) return;
                if (!canLocalUserAct()) return;
                if (gaugeState.charging) return;

                // 전통 규칙: 게이지 없이 버튼을 누르면 바로 던짐
                if (!state.rules.gauge) {
                    ensureAudio();
                    performThrow({ isNak: false });
                    return;
                }
            }

            ensureAudio();
            hideGaugeFeedback();
            gaugeState.charging = true;
            gaugeState.value = 0;
            gaugeState.dir = 1;
            gaugeState.lastTime = performance.now();

            const step = (now) => {
                if (!gaugeState.charging) return;
                const dt = (now - gaugeState.lastTime) / 1000;
                gaugeState.lastTime = now;

                gaugeState.value += gaugeState.dir * dt * 280;
                if (gaugeState.value >= 100) {
                    gaugeState.value = 100;
                    gaugeState.dir = -1;
                } else if (gaugeState.value <= 0) {
                    gaugeState.value = 0;
                    gaugeState.dir = 1;
                }

                updateGaugeVisual(gaugeState.value);
                gaugeState.rafId = requestAnimationFrame(step);
            };

            gaugeState.rafId = requestAnimationFrame(step);
        }

        function releaseGaugeCharge() {
            if (!gaugeState.charging) return;
            gaugeState.charging = false;
            if (gaugeState.rafId) {
                cancelAnimationFrame(gaugeState.rafId);
                gaugeState.rafId = null;
            }

            const stoppedVal = gaugeState.value;
            const inSafeZone = stoppedVal >= GAUGE_SAFE_MIN && stoppedVal <= GAUGE_SAFE_MAX;
            const isNak = !inSafeZone && (Math.random() < 0.05);

            updateGaugeVisual(stoppedVal);
            showGaugeFeedback(inSafeZone);
            if (typeof orderDrawActive === 'function' && orderDrawActive()) orderDrawSubmit({ isNak });
            else performThrow({ isNak });
        }

        function cancelGaugeCharge() {
            if (!gaugeState.charging) return;
            releaseGaugeCharge();
        }
