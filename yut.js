function rollYutSticks(options = {}) {
            const sticks = [0, 1, 2, 3].map(() => Math.random() < 0.55);

            if (options.isNak && state.rules.fail) {
                return { sticks, code: 'NAK', name: '낙', steps: 0, bonus: false };
            }

            const frontCount = sticks.filter(Boolean).length;

            if (frontCount === 4) {
                return { sticks, code: 'MO', name: '모', steps: 5, bonus: true };
            }
            if (frontCount === 0) {
                return { sticks, code: 'YUT', name: '윷', steps: 4, bonus: true };
            }
            if (frontCount === 1) {
                return { sticks, code: 'GEOL', name: '걸', steps: 3, bonus: false };
            }
            if (frontCount === 2) {
                return { sticks, code: 'GAE', name: '개', steps: 2, bonus: false };
            }
            if (!sticks[0] && state.rules.backdo) {
                return { sticks, code: 'BACKDO', name: '빽도', steps: -1, bonus: false };
            }
            if (!sticks[3] && state.rules.fail) {
                return { sticks, code: 'KKWANG', name: '꽝', steps: 0, bonus: false };
            }
            return { sticks, code: 'DO', name: '도', steps: 1, bonus: false };
        }

        // 한 팀이 모든 말을 완주했을 때: 남은 팀이 둘 이상이면 이어서 진행, 한 팀만 남으면 경기 종료
        function handleTeamFinished(team) {
            if (!Array.isArray(state.finished)) state.finished = [];
            if (!state.finished.includes(team)) state.finished.push(team);
            if (state.playerCount - state.finished.length <= 1) {
                for (let t = 0; t < state.playerCount; t++) {
                    if (!state.finished.includes(t)) state.finished.push(t);
                }
                state.gameOver = true;
                state.winPending = false;
            } else {
                state.winPending = true;
            }
        }

        function switchTurn() {
            state.autoPlaying = false;
            const order = (Array.isArray(state.turnOrder) && state.turnOrder.length === state.playerCount)
                ? state.turnOrder : Array.from({ length: state.playerCount }, (_, i) => i);
            let idx = order.indexOf(state.currentTurn);
            let nextTurn = order[(idx + 1) % order.length];
            for (let guard = 0; guard < order.length && Array.isArray(state.finished) && state.finished.includes(nextTurn); guard++) {
                idx = order.indexOf(nextTurn);
                nextTurn = order[(idx + 1) % order.length]; // 이미 완주한 팀은 건너뜀
            }
            state.currentTurn = nextTurn;
            resetTurnTimer();
            state.throwsLeft = 1;
            state.pendingMoves = [];
            state.selectedMoveId = null;
            state.selectedPieceKey = null;
            state.turnStartPiecesSnapshot = clonePiecesSnapshot(state.pieces);

            const nextTeamName = getTeamMeta(state.currentTurn).name;
            addLog(`--- ${nextTeamName} 차례입니다 ---`);
            if ((state.timeoutStrikes || [])[state.currentTurn]) {
                addLog(`⚠️ ${nextTeamName}은(는) 지난 차례에 시간을 넘겨서 이번에는 ${Math.round(STRIKE_LIMIT_MS / 1000)}초만 기다립니다.`);
            }
            renderAll();

            if (state.mode === 'online' && window.syncOnlineRoomState) {
                window.syncOnlineRoomState();
            }

            if (state.mode === 'ai' && state.currentTurn === 1 && !state.gameOver) {
                setTimeout(runAiStep, 750);
            }
        }

        function performThrow(options = {}) {
            if (!state.autoPlaying && !options.forcedOutcome) clearTimeoutStrike(state.currentTurn);
            state.isAnimating = true;
            state.throwsLeft -= 1;
            playWoodSound();

            const outcome = options.forcedOutcome || rollYutSticks(options);
            state.lastSticks = outcome.sticks;
            triggerBoardYutThrowAnimation(outcome.sticks, outcome, state.currentTurn);

            renderControls();

            setTimeout(() => {
                state.isAnimating = false;
                const teamName = getTeamMeta(state.currentTurn).name;

                if (outcome.code === 'KKWANG' || outcome.code === 'NAK') {
                    playFailSound();
                    if (state.turnStartPiecesSnapshot) {
                        state.pieces = clonePiecesSnapshot(state.turnStartPiecesSnapshot);
                    }
                    state.throwsLeft = 0;
                    state.pendingMoves = [];
                    state.selectedMoveId = null;
                    state.selectedPieceKey = null;

                    addLog(`💥 ${teamName}이(가) [${outcome.name}]이(가) 나와 이번 턴의 모든 행동이 초기화되고 차례가 넘어갑니다!`);
                    renderAll();

                    if (state.mode === 'online' && window.syncOnlineRoomState) {
                        window.syncOnlineRoomState({
                            type: 'THROW',
                            byTeam: state.currentTurn,
                            sticks: outcome.sticks,
                            outcome
                        });
                    }

                    setTimeout(() => {
                        if (!state.gameOver) {
                            switchTurn();
                        }
                    }, 1250);
                    return;
                }

                const isYutOrMo = outcome.code === 'YUT' || outcome.code === 'MO';
                if (isYutOrMo) {
                    state.throwsLeft += 1;
                    playBonusSound();
                }

                const moveId = Date.now() + Math.random();
                state.pendingMoves.push({
                    id: moveId,
                    code: outcome.code,
                    name: outcome.name,
                    steps: outcome.steps,
                    bonus: isYutOrMo
                });

                if (!state.selectedMoveId) {
                    state.selectedMoveId = moveId;
                }
                if (state.autoPlaying) state.timerDeadline = null; // 자동 진행 중에는 타이머 없음
                else resetTurnTimer(); // 마지막 윷을 던진 시점 기준으로 다시 45초

                const bonusText = isYutOrMo ? ' (한 번 더!)' : '';
                addLog(`${teamName}이(가) 윷을 던져 [${outcome.name}]이(가) 나왔습니다.${bonusText}`);

                if (state.mode === 'online' && window.syncOnlineRoomState) {
                    window.syncOnlineRoomState({
                        type: 'THROW',
                        byTeam: state.currentTurn,
                        sticks: outcome.sticks,
                        outcome
                    });
                }

                if (state.throwsLeft === 0 && !hasAnyValidMove(state.currentTurn)) {
                    renderAll();
                    setTimeout(() => {
                        addLog(`${teamName}이(가) 이동할 수 있는 말이 없어 차례가 넘어갑니다.`);
                        switchTurn();
                    }, 900);
                    return;
                }

                renderAll();

                if (state.mode === 'ai' && state.currentTurn === 1 && !state.gameOver) {
                    setTimeout(runAiStep, 750);
                }
                if (state.autoPlaying && !state.gameOver) {
                    setTimeout(autoPlayStep, 700); // 자동으로 던진 윷의 패를 이어서 사용
                }
            }, 600);
        }

        let boardYutHideTimer = null;

        function triggerBoardYutThrowAnimation(sticks, outcome, throwerTeam) {
            const overlay = document.getElementById('boardYutOverlay');
            if (!overlay) return;

            if (boardYutHideTimer) {
                clearTimeout(boardYutHideTimer);
                boardYutHideTimer = null;
            }

            overlay.innerHTML = '';
            overlay.classList.remove('hidden');

            const isNakOutcome = outcome && outcome.code === 'NAK';
            const nakStickIdx = isNakOutcome ? 3 : -1;

            // 3D 윷가락 모델 + 판 위로 뿌려지듯 굴러가는 던지기 애니메이션 (yut3d.js)
            const rollMs = playYut3DThrow(overlay, sticks, nakStickIdx, idx => {
                if (idx === nakStickIdx) return 'nak';
                if (idx === 0 && state.rules.backdo) return 'back';
                if (idx === 3 && state.rules.fail) return 'fail';
                return '';
            });

            if (outcome) {
                const isYutOrMo = outcome.code === 'YUT' || outcome.code === 'MO';
                const isKkwang = outcome.code === 'KKWANG' || outcome.code === 'NAK';
                const isBackdo = outcome.code === 'BACKDO';

                const resultBadge = document.createElement('div');
                resultBadge.className = `absolute px-5 py-2.5 rounded-2xl border-2 shadow-2xl flex flex-col items-center justify-center transition-all duration-300 opacity-0 z-30 ${
                    isKkwang
                        ? 'bg-[#fee2e2]/95 border-[#991b1b] text-[#991b1b]'
                        : (isYutOrMo
                            ? 'bg-[#fff7e6]/95 border-[#b8332a] text-[#b8332a]'
                            : (isBackdo
                                ? 'bg-[#eff6ff]/95 border-[#1e4e79] text-[#1e4e79]'
                                : 'bg-[#fbf5ea]/95 border-[#7c5836] text-[#2b211b]'))
                }`;
                // 결과 글씨는 윷판 위쪽 가장자리에 걸쳐 띄워서 판 위의 칸을 가리지 않게 함
                resultBadge.style.left = '50%';
                resultBadge.style.top = '-8px';
                resultBadge.style.transform = 'translate(-50%, -100%) scale(0.75)';

                resultBadge.innerHTML = `
                    <span class="text-3xl sm:text-4xl font-black font-traditional leading-none">${outcome.name}</span>
                    ${outcome.picks ? `<span class="text-[11px] font-bold mt-1 opacity-80 whitespace-nowrap">${escapeHtml(getTeamMeta(0).name)} ${outcome.picks[0]} + ${escapeHtml(getTeamMeta(1).name)} ${outcome.picks[1]} = 앞면 ${outcome.picks[0] + outcome.picks[1]}개</span>` : ''}
                `;
                overlay.appendChild(resultBadge);

                const badgeDelayMs = Math.max(420, Math.round(rollMs * 0.7));
                window.lastYutBadgeDelayMs = badgeDelayMs; // 선 정하기가 결과 표시 시점을 맞추는 데 사용
                setTimeout(() => {
                    resultBadge.style.opacity = '1';
                    resultBadge.style.transform = 'translate(-50%, -100%) scale(1)';
                }, badgeDelayMs);
            }

            boardYutHideTimer = setTimeout(() => {
                overlay.classList.add('hidden');
                overlay.innerHTML = '';
            }, Math.max(2350, rollMs + 1300));
        }

        function hasAnyValidMove(team) {
            return state.pendingMoves.some(m => getMovableGroups(team, m.steps).length > 0);
        }

        /* ==========================================================================
           6. 말 이동 실행, 잡기, 업기, 완주 및 특수 칸 연출
           ========================================================================== */
        function animatePiecePath(group, team, onComplete, holdMover = false, captureAt = null) {
            const path = group.dest.path || [];
            if (path.length <= 1) {
                onComplete();
                return;
            }

            const svg = document.getElementById('yutBoardSvg');
            const tMeta = getTeamMeta(team);
            const count = group.pieces.length;

            if (group.type === 'board' && path[0] !== undefined) {
                svg.querySelectorAll('.board-piece-node').forEach(el => {
                    if (Number(el.getAttribute('data-pos')) === path[0] && Number(el.getAttribute('data-team')) === team) {
                        el.style.opacity = '0';
                    }
                });
            }

            const mover = createEl('g', {});
            drawPiece(mover, tMeta, 0, 0, 18, count, '#ffd166', 3);
            svg.appendChild(mover);

            let stepIdx = 0;
            const stepDuration = 150;

            function hopToNext() {
                // 잡는 이동: 도착 칸 바로 한 칸 전에서 멈추고 공격 모션 → 그 뒤 도착
                if (captureAt && stepIdx === path.length - 2) {
                    const cap = captureAt;
                    captureAt = null;
                    const stand = BOARD_NODES[path[stepIdx]];
                    mover.setAttribute('transform', `translate(${stand.x}, ${stand.y})`);
                    animateCapturedPieceKnockout(path[path.length - 1], path[stepIdx], cap.oppTeam, cap.count, team, () => {
                        mover.remove();
                        onComplete();
                    }, { mover });
                    return;
                }
                if (stepIdx >= path.length - 1) {
                    if (holdMover) {
                        // 최종 상태가 화면에 반영될 때까지 도착한 말을 그대로 남겨 둠 (깜빡임 방지)
                        onComplete(mover);
                    } else {
                        mover.remove();
                        onComplete();
                    }
                    return;
                }

                const fromNode = BOARD_NODES[path[stepIdx]];
                const toNode = BOARD_NODES[path[stepIdx + 1]];
                playTone(360 + stepIdx * 35, 'sine', 0.08, 0.12, 0);

                const startTime = performance.now();
                function frame(now) {
                    const t = Math.min(1, (now - startTime) / stepDuration);
                    const x = fromNode.x + (toNode.x - fromNode.x) * t;
                    const y = fromNode.y + (toNode.y - fromNode.y) * t - Math.sin(t * Math.PI) * 14;
                    const scale = 1 + Math.sin(t * Math.PI) * 0.18;
                    mover.setAttribute('transform', `translate(${x.toFixed(1)}, ${y.toFixed(1)}) scale(${scale.toFixed(3)})`);

                    if (t < 1) {
                        requestAnimationFrame(frame);
                    } else {
                        stepIdx += 1;
                        hopToNext();
                    }
                }
                requestAnimationFrame(frame);
            }

            hopToNext();
        }

        function animateCapturedPieceKnockout(pos, prevPos, oppTeam, count, attackerTeam, onComplete, opts) {
            const svg = document.getElementById('yutBoardSvg');
            const node = BOARD_NODES[pos];
            if (!svg || !node) {
                if (onComplete) onComplete();
                return;
            }

            const oppMeta = getTeamMeta(oppTeam);
            const prevNode = (prevPos !== null && prevPos !== undefined && BOARD_NODES[prevPos]) ? BOARD_NODES[prevPos] : null;
            let dx = prevNode ? (node.x - prevNode.x) : (node.x - CX);
            let dy = prevNode ? (node.y - prevNode.y) : (node.y - CY);
            const len = Math.hypot(dx, dy) || 1;
            dx /= len;
            dy /= len;

            const perpX = -dy;
            const perpY = dx;
            const dirSign = attackerTeam === 0 ? 1 : (attackerTeam === 1 ? -1 : 1);

            const flyX = (dx * 0.45 + perpX * dirSign * 0.85) * 135;
            const flyY = (dy * 0.45 + perpY * dirSign * 0.85) * 135;

            // 업힌 말(2개 이상)은 둘로 갈라져 서로 반대 방향으로 날아갑니다.
            const koSigns = count >= 2 ? [1, -1] : [1];
            const kos = koSigns.map((sg) => {
                const gk = createEl('g', {});
                drawPiece(gk, oppMeta, 0, 0, 17, 1, '#ffffff', 2.5);
                gk.setAttribute('transform', `translate(${node.x}, ${node.y})`);
                svg.appendChild(gk);
                return { g: gk, sg };
            });
            const prevOverflow = svg.style.overflow;
            svg.style.overflow = 'visible';

            // 공격하는 말: 날아차기 연출 (실제 말은 잠시 숨김)
            const atkMeta = getTeamMeta(attackerTeam);
            const hidden = [];
            const preMove = !!(opts && opts.mover);
            svg.querySelectorAll('.board-piece-node').forEach(el => {
                if (preMove) {
                    // 이동 전 공격: 맞는 말의 원래 그림만 숨깁니다(날아가는 그림이 대신 그려짐).
                    if (Number(el.getAttribute('data-pos')) === pos && Number(el.getAttribute('data-team')) === oppTeam) el.style.opacity = '0';
                } else if (Number(el.getAttribute('data-pos')) === pos && Number(el.getAttribute('data-team')) === attackerTeam) {
                    el.style.opacity = '0';
                    hidden.push(el);
                }
            });
            let atkG;
            if (preMove) {
                atkG = opts.mover;
            } else {
                atkG = createEl('g', {});
                drawPiece(atkG, atkMeta, 0, 0, 17, 1, '#ffffff', 2.5);
                svg.appendChild(atkG);
            }
            const fxG = createEl('g', {});
            svg.appendChild(fxG);

            // 직업별 공격 연출: 0 전사(베기) · 1 도적(표창) · 2 주술사(마법) · 3 도사(바람)
            const cls = (((atkMeta.skin | 0) % 4) + 4) % 4;
            const IMP = [340, 440, 520, 520][cls];       // 타격 시점
            const PH = [440, 560, 640, 640][cls];         // 공격 단계 길이
            const FLY_MS = cls === 3 ? 1150 : 900;
            const t0 = performance.now();
            let impacted = false;
            const ang = Math.atan2(dy, dx) * 180 / Math.PI;
            const bx = prevNode ? prevNode.x : node.x - dx * 66, by = (prevNode ? prevNode.y : node.y - dy * 66) - 4;     // 한 칸 떨어진 곳(직전 칸)에서 공격 모션
            const mk = (n, a2) => createEl(n, a2);
            const later = (el2, ms) => setTimeout(() => el2.remove(), ms);
            const STAR = '0,-9 2.5,-2.5 9,0 2.5,2.5 0,9 -2.5,2.5 -9,0 -2.5,-2.5';
            const px = (x, y2, s, col) => mk('rect', { x: x - s / 2, y: y2 - s / 2, width: s, height: s, fill: col, stroke: '#2a1608', 'stroke-width': 1, 'shape-rendering': 'crispEdges' });
            const sparks = (colA, colB, n, rad) => {
                const gs = mk('g', { transform: `translate(${node.x}, ${node.y - 8})` });
                for (let i = 0; i < n; i++) {
                    const an = (i / n) * Math.PI * 2;
                    gs.appendChild(px(Math.cos(an) * rad, Math.sin(an) * rad, 6, i % 2 ? colA : colB));
                }
                fxG.appendChild(gs);
                later(gs, 380);
            };
            const word = (txt, fill, stroke) => {
                const tx = mk('text', { x: node.x, y: node.y - 38, 'text-anchor': 'middle', 'font-size': '18', 'font-weight': 'bold', fill, stroke, 'stroke-width': 4, 'paint-order': 'stroke' });
                tx.textContent = txt;
                fxG.appendChild(tx);
                later(tx, 480);
            };
            // 연출용 도구 (필요한 직업에서만 생성)
            let magicCircle = null, orb = null, orbTrail = [], stars = [], gust = [], whirl = null;
            if (cls === 1) {
                for (let i = 0; i < 3; i++) { const s = mk('polygon', { points: STAR, fill: '#d7dde4', stroke: '#2a1608', 'stroke-width': 1.6, opacity: '0' }); fxG.appendChild(s); stars.push(s); }
            }
            if (cls === 2) {
                magicCircle = mk('g', { opacity: '0' });
                magicCircle.appendChild(mk('circle', { r: 26, fill: 'rgba(170,110,255,0.18)', stroke: '#c9a0ff', 'stroke-width': 3 }));
                magicCircle.appendChild(mk('rect', { x: -17, y: -17, width: 34, height: 34, fill: 'none', stroke: '#e8d4ff', 'stroke-width': 2.5, 'shape-rendering': 'crispEdges' }));
                const r2 = mk('rect', { x: -17, y: -17, width: 34, height: 34, fill: 'none', stroke: '#e8d4ff', 'stroke-width': 2.5, 'shape-rendering': 'crispEdges', transform: 'rotate(45)' });
                magicCircle.appendChild(r2);
                fxG.appendChild(magicCircle);
                orb = mk('g', { opacity: '0' });
                orb.appendChild(mk('circle', { r: 9, fill: '#ff9d3d', stroke: '#2a1608', 'stroke-width': 2 }));
                orb.appendChild(mk('circle', { r: 4, fill: '#fff1b0' }));
                fxG.appendChild(orb);
            }
            if (cls === 3) {
                for (let i = 0; i < 4; i++) {
                    const gp = mk('path', { d: 'M0 0 q 16 -12 32 0 t 32 0', fill: 'none', stroke: '#e6fbff', 'stroke-width': 3.5, 'stroke-linecap': 'round', opacity: '0' });
                    fxG.appendChild(gp); gust.push(gp);
                }
                whirl = mk('g', { opacity: '0' });
                [[0, 30, 8], [-2, 22, 12], [2, 14, 16], [0, 6, 20]].forEach(([ox, oy, w]) => {
                    whirl.appendChild(mk('ellipse', { cx: ox, cy: -oy, rx: w, ry: 5, fill: 'none', stroke: '#e6fbff', 'stroke-width': 3 }));
                });
                fxG.appendChild(whirl);
            }

            function frame(now) {
                const el = now - t0;
                if (el < PH) {
                    let ax, ay, rot = 0;
                    // 모든 직업 공통: 한 칸 떨어진 곳에서 모션 → 끝나면 목적지 칸으로 이동
                    ax = bx; ay = by + Math.sin(el / 90) * 1.5;
                    if (cls === 0) {
                        // 전사: 칼을 치켜들었다가 크게 베기
                        const k = Math.min(1, el / IMP);
                        rot = k < 0.55 ? -22 * (k / 0.55) : -22 + 52 * ((k - 0.55) / 0.45);
                        if (k >= 1 && !impacted) {

                            impacted = true;
                            const sl = mk('g', { transform: `translate(${node.x}, ${node.y - 6}) rotate(${ang - 90})` });
                            sl.appendChild(mk('path', { d: 'M -30 -26 Q 6 -8 30 26', fill: 'none', stroke: '#2a1608', 'stroke-width': 11, 'stroke-linecap': 'round' }));
                            sl.appendChild(mk('path', { d: 'M -30 -26 Q 6 -8 30 26', fill: 'none', stroke: '#ffffff', 'stroke-width': 7, 'stroke-linecap': 'round' }));
                            sl.appendChild(mk('path', { d: 'M -22 -24 Q 8 -6 26 20', fill: 'none', stroke: '#9fe3ff', 'stroke-width': 2.5, 'stroke-linecap': 'round' }));
                            fxG.appendChild(sl); later(sl, 320);
                            sparks('#ffd166', '#ffffff', 8, 16);
                            word('싹둑!', '#fff3b0', '#8a1c14');
                        }
                    } else {
                        if (cls === 1) {
                            stars.forEach((s, i) => {
                                const ls = i * 80, k = (el - ls) / 260;
                                if (k < 0 || k > 1) { s.setAttribute('opacity', '0'); return; }
                                const off = (i - 1) * 9;
                                const sx2 = bx + perpX * off + (node.x + perpX * off * 0.3 - bx - perpX * off) * k;
                                const sy2 = by + perpY * off + (node.y - 8 + perpY * off * 0.3 - by - perpY * off) * k;
                                s.setAttribute('opacity', '1');
                                s.setAttribute('transform', `translate(${sx2.toFixed(1)}, ${sy2.toFixed(1)}) rotate(${(el * 1.4).toFixed(0)})`);
                            });
                            if (el >= IMP && !impacted) {
                                impacted = true; stars.forEach(s => s.setAttribute('opacity', '0'));
                                sparks('#ffffff', '#cfd6dd', 6, 14);
                                word('슉! 퍽!', '#e6f4ff', '#26425e');
                            }
                        } else if (cls === 2) {
                            const k1 = Math.min(1, el / 260);
                            magicCircle.setAttribute('opacity', el < IMP ? '1' : '0');
                            magicCircle.setAttribute('transform', `translate(${node.x}, ${node.y - 4}) rotate(${(el * 0.35).toFixed(0)}) scale(${(0.4 + 0.6 * k1).toFixed(2)})`);
                            if (el > 200 && el < IMP) {
                                const k = (el - 200) / (IMP - 200);
                                const ox = bx + (node.x - bx) * k, oy = by - 10 + (node.y - 10 - by + 10) * k;
                                orb.setAttribute('opacity', '1');
                                orb.setAttribute('transform', `translate(${ox.toFixed(1)}, ${oy.toFixed(1)})`);
                                if (Math.random() < 0.8) { const tr = px(ox, oy, 6, Math.random() < 0.5 ? '#ffb347' : '#c9a0ff'); fxG.appendChild(tr); later(tr, 220); }
                            }
                            if (el >= IMP && !impacted) {
                                impacted = true; orb.setAttribute('opacity', '0');
                                sparks('#ff9d3d', '#c9a0ff', 12, 20);
                                const ring = mk('circle', { cx: node.x, cy: node.y - 8, r: 12, fill: 'none', stroke: '#ffd9a0', 'stroke-width': 5 });
                                fxG.appendChild(ring);
                                let rr2 = 12; const grow = setInterval(() => { rr2 += 4; ring.setAttribute('r', rr2); ring.setAttribute('opacity', Math.max(0, 1 - (rr2 - 12) / 36)); if (rr2 > 48) { clearInterval(grow); ring.remove(); } }, 30);
                                word('콰쾅!', '#ffe9a8', '#5a1a7a');
                            }
                        } else {
                            gust.forEach((gp, i) => {
                                const k = ((el - i * 70) / 380);
                                if (k < 0 || k > 1) { gp.setAttribute('opacity', '0'); return; }
                                const gx = bx + (node.x - bx) * k + perpX * (i - 1.5) * 8, gy = by + (node.y - 8 - by) * k + perpY * (i - 1.5) * 8;
                                gp.setAttribute('opacity', (1 - k * 0.4).toFixed(2));
                                gp.setAttribute('transform', `translate(${(gx - 22).toFixed(1)}, ${gy.toFixed(1)}) rotate(${ang.toFixed(0)}, 22, 0)`);
                            });
                            if (el >= IMP - 60) {
                                whirl.setAttribute('opacity', '1');
                                const wk = Math.min(1, (el - IMP + 60) / 200);
                                whirl.setAttribute('transform', `translate(${node.x}, ${node.y + 4}) scale(${(wk * (1 + Math.sin(el / 40) * 0.08)).toFixed(2)}, 1)`);
                            }
                            if (el >= IMP && !impacted) { impacted = true; word('휘이잉~', '#e6fbff', '#26566e'); }
                        }
                    }
                    atkG.setAttribute('transform', `translate(${ax.toFixed(1)}, ${ay.toFixed(1)}) rotate(${rot.toFixed(0)})`);
                    requestAnimationFrame(frame);
                    return;
                }
                // 2) 공격 말 원위치 + 맞은 말 날아감
                if (magicCircle && magicCircle.parentNode) magicCircle.remove();
                if (orb && orb.parentNode) orb.remove();
                // 효과가 다 끝나고 바로 목적지 칸으로 이동
                const GS = PH + FLY_MS, GD = 380;
                const gl = Math.max(0, Math.min(1, (el - GS) / GD));
                atkG.setAttribute('transform', `translate(${(bx + (node.x - bx) * gl).toFixed(1)}, ${(by + (node.y - by) * gl - Math.sin(gl * Math.PI) * 10 + (gl === 0 ? Math.sin(el / 90) * 1.5 : 0)).toFixed(1)})`);
                const t = Math.min(1, (el - PH) / FLY_MS);
                const e = 1 - Math.pow(1 - t, 1.8);
                if (whirl) {
                    whirl.setAttribute('opacity', t < 0.5 ? '1' : '0');
                    whirl.setAttribute('transform', `translate(${node.x}, ${node.y + 4 - t * 60}) scale(${(1 + t).toFixed(2)}, 1)`);
                }
                kos.forEach((ko, idx) => {
                    const s = dirSign * ko.sg;
                    const dist = kos.length > 1 ? 620 : 700;
                    let curX, curY, rotDeg;
                    if (cls === 3) {
                        // 도사: 회오리에 휘말려 빙글빙글 떠올라 날아감
                        const a2 = t * Math.PI * 5 * s + idx * Math.PI;
                        const rad = 70 * Math.min(1, t * 2.2) + 520 * Math.pow(t, 2.4);
                        curX = node.x + Math.cos(a2) * rad * 0.8 + perpX * s * 260 * t * t;
                        curY = node.y - 130 * Math.min(1, t * 2.5) + Math.sin(a2) * rad * 0.35 - 160 * t * t;
                        rotDeg = t * 1500 * s;
                    } else {
                        const rise = cls === 2 ? 190 : (idx ? 200 : 100);
                        const farX = (dx * 0.35 + perpX * s * 0.9) * dist;
                        const farY = (dy * 0.35 + perpY * s * 0.9) * dist - rise;
                        curX = node.x + farX * e;
                        curY = node.y + farY * e + 260 * t * t;
                        rotDeg = t * (idx ? 760 : 900) * s;
                    }
                    const sc = 1 - t * 0.5;
                    ko.g.setAttribute('transform', `translate(${curX.toFixed(1)}, ${curY.toFixed(1)}) rotate(${rotDeg.toFixed(0)}) scale(${sc.toFixed(3)})`);
                    ko.g.style.opacity = (1 - Math.pow(t, 3)).toFixed(2);
                });
                if (el < GS + GD) {
                    requestAnimationFrame(frame);
                } else {
                    atkG.remove();
                    hidden.forEach(h => { h.style.opacity = ''; });
                    kos.forEach(ko => ko.g.remove());
                    fxG.remove();
                    svg.style.overflow = prevOverflow;
                    if (onComplete) onComplete();
                }
            }
            requestAnimationFrame(frame);
        }

        function animateHeavenAscension(nodeId, prevPos, team, count, onComplete) {
            const svg = document.getElementById('yutBoardSvg');
            const node = BOARD_NODES[nodeId];
            if (!svg || !node) {
                onComplete();
                return;
            }

            if (prevPos !== null && prevPos !== undefined) {
                svg.querySelectorAll('.board-piece-node').forEach(el => {
                    if (Number(el.getAttribute('data-pos')) === prevPos && Number(el.getAttribute('data-team')) === team) {
                        el.style.opacity = '0';
                    }
                });
            }

            const tMeta = getTeamMeta(team);
            const fxGroup = createEl('g', {});

            const beam = createEl('rect', {
                x: node.x - 16,
                y: node.y - 78,
                width: 32,
                height: 82,
                rx: 16,
                fill: 'url(#heavenGlowGrad)',
                class: 'heaven-ascend-beam'
            });
            fxGroup.appendChild(beam);

            const halo = createEl('circle', {
                cx: node.x, cy: node.y, r: 22,
                fill: 'none',
                stroke: '#fbbf24',
                'stroke-width': '3'
            });
            fxGroup.appendChild(halo);

            const pieceG = createEl('g', {
                transform: `translate(${node.x}, ${node.y})`
            });
            drawPiece(pieceG, tMeta, 0, 0, 18, count, '#fde68a', 3.2);
            fxGroup.appendChild(pieceG);

            const stars = [
                { ox: -22, oy: -8, vx: -14, vy: -48 },
                { ox: 22, oy: -6, vx: 15, vy: -52 },
                { ox: -14, oy: 12, vx: -9, vy: -38 },
                { ox: 16, oy: 10, vx: 11, vy: -42 }
            ];
            const starEls = stars.map(s => {
                const st = createEl('circle', {
                    cx: node.x + s.ox,
                    cy: node.y + s.oy,
                    r: 3.4,
                    fill: '#fde047'
                });
                fxGroup.appendChild(st);
                return { el: st, ...s };
            });

            svg.appendChild(fxGroup);

            const duration = 900;
            const startTime = performance.now();

            function step(now) {
                const rawT = Math.min(1, (now - startTime) / duration);
                const easeOut = 1 - Math.pow(1 - rawT, 2.2);
                const swayX = Math.sin(rawT * Math.PI * 2.5) * 6;
                const riseY = -68 * easeOut;
                const scale = 1 + easeOut * 0.28;
                const opacity = rawT < 0.72 ? 1 : Math.max(0, 1 - (rawT - 0.72) / 0.28);

                pieceG.setAttribute('transform', `translate(${(node.x + swayX).toFixed(1)}, ${(node.y + riseY).toFixed(1)}) scale(${scale.toFixed(3)})`);
                pieceG.style.opacity = opacity.toFixed(2);

                halo.setAttribute('r', (22 + easeOut * 18).toFixed(1));
                halo.style.opacity = Math.max(0, 1 - rawT * 1.15).toFixed(2);

                starEls.forEach(s => {
                    s.el.setAttribute('cx', (node.x + s.ox + s.vx * easeOut).toFixed(1));
                    s.el.setAttribute('cy', (node.y + s.oy + s.vy * easeOut).toFixed(1));
                    s.el.style.opacity = Math.max(0, 1 - rawT * 1.1).toFixed(2);
                });

                if (rawT < 1) {
                    requestAnimationFrame(step);
                } else {
                    fxGroup.remove();
                    onComplete();
                }
            }

            requestAnimationFrame(step);
        }

        function animateHellPitDrop(nodeId, prevPos, team, count, onComplete) {
            const svg = document.getElementById('yutBoardSvg');
            const node = BOARD_NODES[nodeId];
            if (!svg || !node) {
                onComplete();
                return;
            }

            if (prevPos !== null && prevPos !== undefined) {
                svg.querySelectorAll('.board-piece-node').forEach(el => {
                    if (Number(el.getAttribute('data-pos')) === prevPos && Number(el.getAttribute('data-team')) === team) {
                        el.style.opacity = '0';
                    }
                });
            }

            const tMeta = getTeamMeta(team);
            const fxGroup = createEl('g', {});

            const vortex = createEl('circle', {
                cx: node.x, cy: node.y, r: 28,
                fill: 'url(#hellAbyssGrad)',
                stroke: '#c084fc',
                'stroke-width': '2.4',
                'stroke-dasharray': '6 4',
                class: 'hell-pit-vortex'
            });
            fxGroup.appendChild(vortex);

            const pieceG = createEl('g', {
                transform: `translate(${node.x}, ${node.y})`
            });
            drawPiece(pieceG, tMeta, 0, 0, 18, count, '#c084fc', 2.8);
            fxGroup.appendChild(pieceG);

            svg.appendChild(fxGroup);

            const duration = 840;
            const startTime = performance.now();

            function step(now) {
                const rawT = Math.min(1, (now - startTime) / duration);
                const pullT = Math.pow(rawT, 2.4);
                const spiralAngle = rawT * Math.PI * 3.5;
                const spiralRadius = (1 - pullT) * 14;
                const offsetX = Math.cos(spiralAngle) * spiralRadius;
                const offsetY = Math.sin(spiralAngle) * spiralRadius * 0.6 + pullT * 28;
                const rotDeg = rawT * 540;
                const scale = Math.max(0.15, 1 - pullT * 0.82);
                const opacity = rawT < 0.65 ? 1 : Math.max(0, 1 - (rawT - 0.65) / 0.35);

                pieceG.setAttribute(
                    'transform',
                    `translate(${(node.x + offsetX).toFixed(1)}, ${(node.y + offsetY).toFixed(1)}) rotate(${rotDeg.toFixed(0)}) scale(${scale.toFixed(3)})`
                );
                pieceG.style.opacity = opacity.toFixed(2);

                if (rawT < 1) {
                    requestAnimationFrame(step);
                } else {
                    fxGroup.remove();
                    onComplete();
                }
            }

            requestAnimationFrame(step);
        }

        function animateChurakFall(fromPos, toPos, team, count, onComplete) {
            const svg = document.getElementById('yutBoardSvg');
            const fromNode = BOARD_NODES[fromPos];
            const toNode = BOARD_NODES[toPos];
            if (!svg || !fromNode || !toNode) {
                onComplete();
                return;
            }

            svg.querySelectorAll('.board-piece-node').forEach(el => {
                if (Number(el.getAttribute('data-pos')) === fromPos && Number(el.getAttribute('data-team')) === team) {
                    el.style.opacity = '0';
                }
            });

            const ctrlX = fromPos === 8 ? fromNode.x + 112 : fromNode.x + 108;
            const ctrlY = fromPos === 8 ? fromNode.y - 44 : fromNode.y + 34;

            const tMeta = getTeamMeta(team);
            const flyingGroup = createEl('g', {});
            drawPiece(flyingGroup, tMeta, 0, 0, 18, count, '#fb7185', 3.2);
            svg.appendChild(flyingGroup);

            const duration = 640;
            const startTime = performance.now();

            function step(now) {
                const elapsed = now - startTime;
                const rawT = Math.min(1, elapsed / duration);
                const t = rawT < 0.45
                    ? (rawT / 0.45) * 0.42
                    : 0.42 + Math.pow((rawT - 0.45) / 0.55, 1.55) * 0.58;

                const invT = 1 - t;
                const x = invT * invT * fromNode.x + 2 * invT * t * ctrlX + t * t * toNode.x;
                const y = invT * invT * fromNode.y + 2 * invT * t * ctrlY + t * t * toNode.y;
                const flingLift = Math.sin(rawT * Math.PI) * 26;
                const rotDeg = rawT * 520;
                const scale = 1 + Math.sin(rawT * Math.PI) * 0.34;

                flyingGroup.setAttribute(
                    'transform',
                    `translate(${x.toFixed(1)}, ${(y - flingLift).toFixed(1)}) rotate(${rotDeg.toFixed(0)}) scale(${scale.toFixed(3)})`
                );

                if (rawT < 1) {
                    requestAnimationFrame(step);
                } else {
                    flyingGroup.remove();
                    onComplete();
                }
            }

            requestAnimationFrame(step);
        }

        /* 온라인: 다른 참가자가 한 이동을 내 화면에서 똑같이 재생 (게임 상태는 건드리지 않고 화면 연출만) */
        function playRemoteMoveAnimation(ev) {
            if (!ev || state.mode !== 'online' || state.gameOver) return;
            if (ev.team === state.myTeam) return;
            // 이미 최종 상태가 도착했다면(순서 역전) 연출을 건너뜀
            if ((ev.rev || 0) < (state.rev || 0)) return;
            const svg = document.getElementById('yutBoardSvg');
            if (!svg || !Array.isArray(ev.path) || ev.path.length === 0) return;
            if (state.remoteAnimating) return;
            // 다른 탭을 보고 있으면(화면이 숨겨져 애니메이션이 멈춤) 연출은 건너뛰고 상태만 반영
            if (document.hidden) return;

            state.remoteAnimating = true;
            const safetyTimer = setTimeout(() => { state.remoteAnimating = false; }, 4500);
            const done = () => {
                clearTimeout(safetyTimer);
                state.remoteAnimating = false;
            };

            const fakeGroup = {
                type: ev.pieceType,
                pieces: new Array(Math.max(1, ev.count || 1)).fill(null),
                dest: { path: ev.path }
            };

            const holdGhost = (ev.kind === 'normal' || ev.kind === undefined || ev.kind === null);
            animatePiecePath(fakeGroup, ev.team, (mover) => {
                if (mover) holdRemoteGhost(mover);
                if (ev.kind === 'heaven') {
                    playBonusSound();
                    animateHeavenAscension(HEAVEN_NODE, null, ev.team, fakeGroup.pieces.length, done);
                } else if (ev.kind === 'hell') {
                    playFailSound();
                    animateHellPitDrop(HELL_NODE, null, ev.team, fakeGroup.pieces.length, done);
                } else if (ev.kind === 'churak' && ev.churakTo !== null && ev.churakTo !== undefined) {
                    // 추락 칸에 잠시 멈춰 떨리다가 아래 칸으로 떨어짐
                    const from = BOARD_NODES[ev.destPos];
                    const tMeta = getTeamMeta(ev.team);
                    const ghost = createEl('g', { class: 'churak-shaking' });
                    drawPiece(ghost, tMeta, from.x, from.y, 17, fakeGroup.pieces.length, '#fb7185', 3);
                    svg.appendChild(ghost);
                    playFailSound();
                    setTimeout(() => {
                        ghost.remove();
                        animateChurakFall(ev.destPos, ev.churakTo, ev.team, fakeGroup.pieces.length, done);
                    }, 420);
                } else {
                    if (ev.kind === 'goal') playBonusSound(); else playMoveSound();
                    done();
                }
            }, holdGhost);
        }

        let remoteGhostEl = null;
        let remoteGhostTimer = null;
        function clearRemoteGhost() {
            if (remoteGhostTimer) { clearTimeout(remoteGhostTimer); remoteGhostTimer = null; }
            if (remoteGhostEl) { try { remoteGhostEl.remove(); } catch (e) {} remoteGhostEl = null; }
        }
        function holdRemoteGhost(el) {
            clearRemoteGhost();
            remoteGhostEl = el;
            remoteGhostTimer = setTimeout(clearRemoteGhost, 3000);
        }

        function executeMoveGroup(group) {
            if (state.isAnimating || state.gameOver) return;
            if (!state.autoPlaying) clearTimeoutStrike(state.currentTurn);
            const moveIdx = state.pendingMoves.findIndex(m => m.id === state.selectedMoveId);
            if (moveIdx === -1) return;

            const usedMove = state.pendingMoves[moveIdx];
            state.pendingMoves.splice(moveIdx, 1);

            const team = state.currentTurn;
            const teamName = getTeamMeta(team).name;
            const count = group.pieces.length;
            const countLabel = count > 1 ? `업힌 말 ${count}개` : '말';

            state.isAnimating = true;
            goalChoiceOpen = false;
            state.selectedMoveId = null;
            state.selectedPieceKey = null;

            renderAll();

            // 온라인: 다른 참가자 화면에서도 같은 이동 연출을 재생하도록 연출 정보를 먼저 보냅니다.
            if (state.mode === 'online' && window.broadcastMoveAnim) {
                const destPos = group.dest.pos;
                let animKind = 'normal';
                let churakTo = null;
                if (group.dest.status === 'goal') animKind = 'goal';
                else if (destPos === HEAVEN_NODE) animKind = 'heaven';
                else if (destPos === HELL_NODE) animKind = 'hell';
                else if (CHURAK_MAP[destPos] !== undefined) { animKind = 'churak'; churakTo = CHURAK_MAP[destPos]; }
                window.broadcastMoveAnim({
                    team,
                    count,
                    pieceType: group.type,
                    path: group.dest.path || [],
                    kind: animKind,
                    destPos: destPos ?? null,
                    churakTo,
                    rev: state.rev || 0
                });
            }

            // 상대 말을 잡는 이동이면, 도착 한 칸 전에서 공격 모션을 먼저 보여 줍니다.
            let captureAt = null;
            {
                const dp = group.dest.pos;
                const pth = group.dest.path || [];
                if (pth.length >= 2 && group.dest.status !== 'goal' && dp !== null && dp !== undefined && dp !== HEAVEN_NODE && dp !== HELL_NODE && CHURAK_MAP[dp] === undefined) {
                    for (let t = 0; t < state.playerCount; t++) {
                        if (t === team) continue;
                        const n = state.pieces[t].filter(p => p.status === 'board' && p.pos === dp).length;
                        if (n > 0) { captureAt = { oppTeam: t, count: n }; break; }
                    }
                }
            }
            const preCaptured = !!captureAt;

            animatePiecePath(group, team, () => {
                let capturedCount = 0;

                if (group.dest.status === 'goal') {
                    group.pieces.forEach(p => {
                        p.status = 'goal';
                        p.pos = null;
                        p.prevPos = null;
                    });
                    state.isAnimating = false;
                    playBonusSound();
                    addLog(`🎉 ${teamName}의 ${countLabel}이(가) [${usedMove.name}]로 완주했습니다!`);
                } else if (group.dest.pos === HEAVEN_NODE) {
                    const heavenPieces = [...group.pieces];
                    const heavenPrevPos = group.dest.prevPos;
                    playBonusSound();
                    animateHeavenAscension(HEAVEN_NODE, heavenPrevPos, team, count, () => {
                        heavenPieces.forEach(p => {
                            p.status = 'goal';
                            p.pos = null;
                            p.prevPos = null;
                        });
                        state.isAnimating = false;
                        addLog(`👼 ${teamName}의 ${countLabel}이(가) [${usedMove.name}]로 [천국]에 도착하여 승천하며 완주했습니다!`);
                        finishSpecialOutcome();
                    });
                    return;
                } else if (group.dest.pos === HELL_NODE) {
                    const hellPieces = [...group.pieces];
                    const hellPrevPos = group.dest.prevPos;
                    playFailSound();
                    animateHellPitDrop(HELL_NODE, hellPrevPos, team, count, () => {
                        hellPieces.forEach(p => {
                            p.status = 'waiting';
                            p.pos = null;
                            p.prevPos = null;
                        });
                        state.isAnimating = false;
                        addLog(`🔥 ${teamName}의 ${countLabel}이(가) [${usedMove.name}]로 [지옥] 구덩이에 빠져 처음으로 돌아갔습니다!`);
                        finishSpecialOutcome();
                    });
                    return;
                } else {
                    let targetPos = group.dest.pos;
                    let targetPrevPos = group.dest.prevPos;
                    let fellByChurak = false;
                    const initialPos = targetPos;

                    if (CHURAK_MAP[initialPos] !== undefined) {
                        targetPos = CHURAK_MAP[initialPos];
                        targetPrevPos = guessPrevOf(targetPos);
                        fellByChurak = true;
                    }

                    const finalizeLanding = () => {
                        const oppPiecesAtTarget = [];
                        for (let t = 0; t < state.playerCount; t++) {
                            if (t === team) continue;
                            state.pieces[t].forEach(p => {
                                if (p.status === 'board' && p.pos === targetPos) {
                                    oppPiecesAtTarget.push(p);
                                }
                            });
                        }
                        let knockoutInfo = null;
                        if (oppPiecesAtTarget.length > 0) {
                            capturedCount = oppPiecesAtTarget.length;
                            const prevFrom = fellByChurak ? initialPos : (group.dest.prevPos ?? guessPrevOf(targetPos));
                            knockoutInfo = {
                                pos: targetPos,
                                prevPos: prevFrom,
                                oppTeam: oppPiecesAtTarget[0].team,
                                count: capturedCount
                            };
                            oppPiecesAtTarget.forEach(op => {
                                op.status = 'waiting';
                                op.pos = null;
                                op.prevPos = null;
                            });
                        }

                        const friendlyAtTarget = state.pieces[team].filter(
                            p => p.status === 'board' && p.pos === targetPos && !group.pieces.includes(p)
                        );

                        group.pieces.forEach(p => {
                            p.status = 'board';
                            p.pos = targetPos;
                            p.prevPos = targetPrevPos;
                        });
                        // 서로 다른 방향에서 와서 업었다면 마지막으로 도착한 말의 경로를 따릅니다.
                        friendlyAtTarget.forEach(p => { p.prevPos = targetPrevPos; });

                        state.isAnimating = false;

                        if (capturedCount > 0) {
                            playCaptureSound();
                            const isCaptureBonusAllowed = usedMove.code !== 'YUT' && usedMove.code !== 'MO';
                            if (isCaptureBonusAllowed) {
                                state.throwsLeft += 1;
                                resetTurnTimer();
                                addLog(`⚔️ ${teamName}이(가) [${usedMove.name}]로 상대 말 ${capturedCount}개를 잡고 윷을 한 번 더 던집니다! (남은 기회 ${state.throwsLeft}회)`);
                            } else {
                                addLog(`⚔️ ${teamName}이(가) [${usedMove.name}]로 상대 말 ${capturedCount}개를 잡았습니다! (${usedMove.name} 보너스로 진행)`);
                            }
                        } else if (friendlyAtTarget.length > 0) {
                            playMoveSound();
                            const totalStack = friendlyAtTarget.length + count;
                            addLog(`🤝 ${teamName}이(가) [${usedMove.name}]로 말을 업었습니다! (총 ${totalStack}개 합체)`);
                        } else if (fellByChurak) {
                            playMoveSound();
                            addLog(`🪂 ${teamName}의 ${countLabel}이(가) [${usedMove.name}]로 추락 칸에 멈춰 아래 칸으로 떨어졌습니다!`);
                        } else {
                            playMoveSound();
                            const actionWord = group.type === 'waiting' ? '출발시켰습니다' : '이동했습니다';
                            addLog(`${teamName}의 ${countLabel}이(가) [${usedMove.name}]로 ${actionWord}.`);
                        }

                        const goalCount = state.pieces[team].filter(p => p.status === 'goal').length;
                        if (goalCount >= state.pieces[team].length) {
                            handleTeamFinished(team);
                            renderAll();
                            if (state.mode === 'online' && window.syncOnlineRoomState) {
                                window.syncOnlineRoomState({ type: 'MOVE', byTeam: team, knockout: knockoutInfo });
                            }
                            if (knockoutInfo) {
                                if (!preCaptured) animateCapturedPieceKnockout(knockoutInfo.pos, knockoutInfo.prevPos, knockoutInfo.oppTeam, knockoutInfo.count, team);
                            }
                            showWinModal();
                            return;
                        }

                        if (state.throwsLeft === 0 && !hasAnyValidMove(team)) {
                            renderAll();
                            if (knockoutInfo) {
                                if (!preCaptured) animateCapturedPieceKnockout(knockoutInfo.pos, knockoutInfo.prevPos, knockoutInfo.oppTeam, knockoutInfo.count, team);
                                // 곧바로 차례가 넘어가며 동기화되므로, 잡기 연출 정보를 그 동기화에 함께 실어 보냅니다.
                                if (state.mode === 'online') {
                                    state.lastAction = { type: 'MOVE', byTeam: team, knockout: knockoutInfo, id: `${Date.now()}_${Math.random()}` };
                                }
                            }
                            setTimeout(() => {
                                if (state.pendingMoves.length > 0) {
                                    addLog(`${teamName}의 남은 패로 이동할 수 있는 말이 없어 차례를 넘깁니다.`);
                                }
                                switchTurn();
                            }, 750);
                            return;
                        }

                        renderAll();
                        if (state.mode === 'online' && window.syncOnlineRoomState) {
                            window.syncOnlineRoomState({ type: 'MOVE', byTeam: team, knockout: knockoutInfo });
                        }
                        if (knockoutInfo) {
                            if (!preCaptured) animateCapturedPieceKnockout(knockoutInfo.pos, knockoutInfo.prevPos, knockoutInfo.oppTeam, knockoutInfo.count, team);
                        }

                        if (state.mode === 'ai' && team === 1 && !state.gameOver) {
                            setTimeout(runAiStep, 700);
                        }
                        if (state.autoPlaying && !state.gameOver) {
                            setTimeout(autoPlayStep, 650);
                        }
                    };

                    if (fellByChurak) {
                        group.pieces.forEach(p => {
                            p.status = 'board';
                            p.pos = initialPos;
                            p.prevPos = group.dest.prevPos;
                        });
                        state.isAnimating = true;
                        playFailSound();
                        renderAll();

                        const svg = document.getElementById('yutBoardSvg');
                        svg.querySelectorAll('.board-piece-node').forEach(el => {
                            if (Number(el.getAttribute('data-pos')) === initialPos && Number(el.getAttribute('data-team')) === team) {
                                el.classList.add('churak-shaking');
                            }
                        });

                        setTimeout(() => {
                            animateChurakFall(initialPos, targetPos, team, count, () => {
                                finalizeLanding();
                            });
                        }, 420);
                        return;
                    }

                    finalizeLanding();
                }

                if (group.dest.status === 'goal') {
                    finishSpecialOutcome();
                }
            }, false, captureAt);
        }

        function finishSpecialOutcome() {
            const team = state.currentTurn;
            const teamName = getTeamMeta(team).name;
            const goalCount = state.pieces[team].filter(p => p.status === 'goal').length;

            if (goalCount >= state.pieces[team].length) {
                handleTeamFinished(team);
                renderAll();
                if (state.mode === 'online' && window.syncOnlineRoomState) {
                    window.syncOnlineRoomState({ type: 'MOVE', byTeam: team });
                }
                showWinModal();
                return;
            }

            if (state.throwsLeft === 0 && !hasAnyValidMove(team)) {
                renderAll();
                setTimeout(() => {
                    if (state.pendingMoves.length > 0) {
                        addLog(`${teamName}의 남은 패로 이동할 수 있는 말이 없어 차례를 넘깁니다.`);
                    }
                    switchTurn();
                }, 650);
                return;
            }

            if (state.pendingMoves.length > 0 && !state.selectedMoveId) {
                state.selectedMoveId = state.pendingMoves[0].id;
            }

            renderAll();

            if (state.mode === 'online' && window.syncOnlineRoomState) {
                window.syncOnlineRoomState({ type: 'MOVE', byTeam: team });
            }

            if (state.mode === 'ai' && team === 1 && !state.gameOver) {
                setTimeout(runAiStep, 700);
            }
            if (state.autoPlaying && !state.gameOver) {
                setTimeout(autoPlayStep, 650);
            }
        }

        /* ==========================================================================
           6-1. 제한 시간 (차례 시작 / 마지막 윷 던진 뒤 45초, 10초 전부터 화면 표시)
           - 시간이 지나면 남은 던지기 기회는 포기하고, 가진 패를 자동으로 모두 쓴 뒤 차례를 넘깁니다.
           - 온라인에서는 현재 차례인 사람의 기기가 시간을 재고 자동 진행하며,
             다른 참가자 화면에는 상태 동기화로 남은 시간이 함께 전달됩니다.
           ========================================================================== */
        let TURN_LIMIT_MS = 45000;
        const TURN_WARN_MS = 10000;
        let lastTimerSecond = null;

        // 지난 차례에 시간초과로 자동 진행된 팀은 다음 차례에 5초만 기다립니다. (직접 행동하면 다시 45초)
        const STRIKE_LIMIT_MS = 5000;

        function currentTurnLimitMs() {
            const strikes = state.timeoutStrikes || [];
            return strikes[state.currentTurn] ? STRIKE_LIMIT_MS : TURN_LIMIT_MS;
        }

        function clearTimeoutStrike(team) {
            if (!Array.isArray(state.timeoutStrikes)) state.timeoutStrikes = [false, false, false, false];
            state.timeoutStrikes[team] = false;
        }

        function resetTurnTimer() {
            if (state.mode !== 'online') { state.timerDeadline = null; return; } // 한 기기 플레이는 시간 제한 없음
            const limit = currentTurnLimitMs();
            state.timerLimitMs = limit;
            if (state.paused) {
                // 일시정지 중에 차례가 바뀌면 새 차례의 전체 시간으로 재개
                state.pausedRemainingMs = limit;
                state.timerDeadline = null;
                return;
            }
            state.timerDeadline = Date.now() + limit;
        }

        function isTimerOwner() {
            if (state.mode === 'ai') return state.currentTurn === 0;
            if (state.mode === 'online') return state.currentTurn === state.myTeam;
            return true;
        }

        function timerIsRunning() {
            if (state.mode !== 'online') return false;
            if (typeof orderDrawActive === 'function' && orderDrawActive()) return false;
            if (state.gameOver || state.winPending || state.autoPlaying || state.paused) return false;
            if (typeof strategyActive === 'function' && strategyActive()) return false;
            if (state.timerDeadline === null || state.timerDeadline === undefined) return false;
            if (state.mode === 'ai' && state.currentTurn !== 0) return false;
            return true;
        }

        function chooseAutoMove(team) {
            let best = null;
            let bestScore = -Infinity;
            for (const move of state.pendingMoves) {
                for (const g of getMovableGroups(team, move.steps)) {
                    let score = 0;
                    if (g.dest.status === 'goal' || g.dest.pos === HEAVEN_NODE) {
                        score += 125 * g.pieces.length;
                    } else if (g.dest.pos === HELL_NODE) {
                        score -= 130 * g.pieces.length;
                    } else {
                        const rawPos = g.dest.pos;
                        const tPos = CHURAK_MAP[rawPos] !== undefined ? CHURAK_MAP[rawPos] : rawPos;
                        let oppCount = 0;
                        for (let t = 0; t < state.playerCount; t++) {
                            if (t === team) continue;
                            oppCount += state.pieces[t].filter(p => p.status === 'board' && p.pos === tPos).length;
                        }
                        const ownCount = state.pieces[team].filter(p => p.status === 'board' && p.pos === tPos && !g.pieces.includes(p)).length;
                        if (CHURAK_MAP[rawPos] !== undefined) score -= (rawPos === 27 ? 55 : 22);
                        if (oppCount > 0) score += 95 * oppCount;
                        if (ownCount > 0) score += 35;
                        if (tPos === 5 || tPos === 10 || tPos === 22) score += 28;
                        if (g.type === 'waiting') score += 18;
                        score += move.steps * 3;
                    }
                    if (score > bestScore) {
                        bestScore = score;
                        best = { move, group: g };
                    }
                }
            }
            return best;
        }

        function autoPlayStep() {
            if (!state.autoPlaying) return;
            if (deferIfPaused(autoPlayStep)) return;
            if (state.gameOver) {
                state.autoPlaying = false;
                return;
            }
            if (state.isAnimating) {
                setTimeout(autoPlayStep, 300);
                return;
            }
            const team = state.currentTurn;
            state.throwsLeft = 0; // 시간 초과: 남은 던지기 기회는 사라짐

            const best = state.pendingMoves.length > 0 ? chooseAutoMove(team) : null;
            if (!best) {
                if (state.pendingMoves.length > 0) {
                    addLog(`${getTeamMeta(team).name}의 남은 패로 이동할 수 있는 말이 없어 차례를 넘깁니다.`);
                }
                switchTurn(); // autoPlaying 해제 + 새 타이머
                return;
            }

            state.selectedMoveId = best.move.id;
            state.selectedPieceKey = best.group.type === 'waiting' ? 'waiting' : `board-${best.group.rep.pos}`;
            renderAll();
            setTimeout(() => {
                if (!state.autoPlaying || state.gameOver) return;
                if (deferIfPaused(() => { if (state.autoPlaying && !state.gameOver) executeMoveGroup(best.group); })) return;
                executeMoveGroup(best.group);
            }, 350);
        }

        function handleTurnTimeout() {
            if (state.gameOver || state.autoPlaying) return;
            if (state.isAnimating) {
                state.timerDeadline = Date.now() + 400; // 연출이 끝난 뒤 다시 확인
                return;
            }
            const team = state.currentTurn;
            // 던지기 게이지를 누르고 있던 중이라면 던지지 않고 조용히 취소
            if (gaugeState.charging) {
                gaugeState.charging = false;
                if (gaugeState.rafId) {
                    cancelAnimationFrame(gaugeState.rafId);
                    gaugeState.rafId = null;
                }
                updateGaugeVisual(0);
            }
            addLog(`⏰ ${getTeamMeta(team).name}이(가) 제한 시간(${Math.round((state.timerLimitMs || TURN_LIMIT_MS) / 1000)}초)을 넘겨 자동으로 진행합니다.`);
            if (!Array.isArray(state.timeoutStrikes)) state.timeoutStrikes = [false, false, false, false];
            state.timeoutStrikes[team] = true;
            playFailSound();
            const needsAutoThrow = state.pendingMoves.length === 0 && state.throwsLeft > 0;
            state.autoPlaying = true;
            state.timerDeadline = null;
            state.selectedMoveId = null;
            state.selectedPieceKey = null;
            renderAll();
            if (needsAutoThrow) {
                // 아직 윷을 한 번도 던지지 않았다면 대신 한 번 던져 줍니다.
                addLog(`${getTeamMeta(team).name}이(가) 윷을 던지지 않아 대신 던집니다.`);
                const autoThrow = () => {
                    if (!state.autoPlaying || state.gameOver) return;
                    if (deferIfPaused(autoThrow)) return;
                    if (state.isAnimating) { setTimeout(autoThrow, 250); return; }
                    performThrow();
                };
                setTimeout(autoThrow, 500);
            } else {
                setTimeout(autoPlayStep, 400);
            }
        }

        function timerTick() {
            const badge = document.getElementById('turnTimerBadge');
            const textEl = document.getElementById('turnTimerText');
            if (!badge || !textEl) return;

            if (!timerIsRunning()) {
                badge.classList.add('hidden');
                lastTimerSecond = null;
                return;
            }

            const remain = state.timerDeadline - Date.now();
            if (remain <= TURN_WARN_MS) {
                const secs = Math.max(0, Math.ceil(remain / 1000));
                const teamName = getTeamMeta(state.currentTurn).name;
                const mine = state.mode === 'online' ? state.currentTurn === state.myTeam : true;
                textEl.textContent = `${teamName} ${secs}초 남음`;
                badge.classList.remove('hidden');
                badge.classList.toggle('animate-pulse', secs <= 5);
                badge.style.background = secs <= 5 ? '#991b1b' : '#b8332a';
                if (secs !== lastTimerSecond) {
                    lastTimerSecond = secs;
                    if (mine && secs > 0 && secs <= 5) playTone(880, 'square', 0.06, 0.07, 0);
                }
            } else {
                badge.classList.add('hidden');
                lastTimerSecond = null;
            }

            if (remain <= 0 && isTimerOwner()) {
                handleTurnTimeout();
            }
        }

        setInterval(timerTick, 200);

        /* ==========================================================================
           7. AI 전략 엔진 (청팀)
           ========================================================================== */
        function runAiStep() {
            if (state.gameOver || state.winPending || state.currentTurn !== 1 || state.isAnimating) return;
            if (deferIfPaused(runAiStep)) return;

            if (state.throwsLeft > 0) {
                if (state.rules && state.rules.strategy) return; // 전략 윷놀이: 윷은 선택 라운드로 정해집니다.
                performThrow();
                return;
            }

            if (state.pendingMoves.length === 0) {
                switchTurn();
                return;
            }

            let bestMove = null;
            let bestGroup = null;
            let bestScore = -9999;

            for (const move of state.pendingMoves) {
                const groups = getMovableGroups(1, move.steps);
                for (const g of groups) {
                    let score = 0;
                    if (g.dest.status === 'goal' || g.dest.pos === HEAVEN_NODE) {
                        score += 125 * g.pieces.length;
                    } else if (g.dest.pos === HELL_NODE) {
                        score -= 130 * g.pieces.length;
                    } else {
                        const rawPos = g.dest.pos;
                        const tPos = CHURAK_MAP[rawPos] !== undefined ? CHURAK_MAP[rawPos] : rawPos;
                        const oppCount = state.pieces[0].filter(p => p.status === 'board' && p.pos === tPos).length;
                        const ownCount = state.pieces[1].filter(p => p.status === 'board' && p.pos === tPos).length;

                        if (CHURAK_MAP[rawPos] !== undefined) score -= (rawPos === 27 ? 55 : 22);
                        if (oppCount > 0) score += 95 * oppCount;
                        if (ownCount > 0) score += 35;
                        if (tPos === 5 || tPos === 10 || tPos === 22) score += 28;
                        if (g.type === 'waiting') score += 18;
                        score += move.steps * 3;
                    }
                    if (score > bestScore) {
                        bestScore = score;
                        bestMove = move;
                        bestGroup = g;
                    }
                }
            }

            if (bestMove && bestGroup) {
                state.selectedMoveId = bestMove.id;
                state.selectedPieceKey = bestGroup.type === 'waiting' ? 'waiting' : `board-${bestGroup.rep.pos}`;
                renderAll();
                setTimeout(() => {
                    executeMoveGroup(bestGroup);
                }, 500);
            } else {
                switchTurn();
            }
        }


        /* ==========================================================================
           8. UI 및 SVG 한지 윷놀이판 렌더링
           ========================================================================== */
