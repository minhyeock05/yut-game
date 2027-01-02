/* ==========================================================================
           2. 둥근 윷놀이판 29개 좌표 및 경로 그래프 정의
           - 바깥 원형 20칸: 0(6시 출발/도착) -> 반시계 방향으로 1..19
           - 우측(3시) 5번 분기점 -> 20 -> 21 -> 22(중앙) -> 23 -> 24 -> 15(9시)
           - 상단(12시) 10번 분기점 -> 25 -> 26 -> 22(중앙) -> 27 -> 28 -> 0(6시 도착)
           ========================================================================== */
        let goalChoiceOpen = false;
        let goalChoiceKey = null;
        const CX = 300;
        const CY = 300;
        const OUTER_R = 235;
        const BOARD_NODES = {};

        for (let i = 0; i < 20; i++) {
            const deg = 90 - i * 18;
            const rad = (deg * Math.PI) / 180;
            BOARD_NODES[i] = {
                id: i,
                x: Math.round(CX + OUTER_R * Math.cos(rad)),
                y: Math.round(CY + OUTER_R * Math.sin(rad)),
                isDouble: (i % 5 === 0),
                isHome: (i === 0)
            };
        }

        const stepR = OUTER_R / 3;
        BOARD_NODES[20] = { id: 20, x: Math.round(CX + stepR * 2), y: CY, isDouble: false };
        BOARD_NODES[21] = { id: 21, x: Math.round(CX + stepR), y: CY, isDouble: false };
        BOARD_NODES[22] = { id: 22, x: CX, y: CY, isDouble: true };
        BOARD_NODES[23] = { id: 23, x: Math.round(CX - stepR), y: CY, isDouble: false };
        BOARD_NODES[24] = { id: 24, x: Math.round(CX - stepR * 2), y: CY, isDouble: false };

        BOARD_NODES[25] = { id: 25, x: CX, y: Math.round(CY - stepR * 2), isDouble: false };
        BOARD_NODES[26] = { id: 26, x: CX, y: Math.round(CY - stepR), isDouble: false };
        BOARD_NODES[27] = { id: 27, x: CX, y: Math.round(CY + stepR), isDouble: false };
        BOARD_NODES[28] = { id: 28, x: CX, y: Math.round(CY + stepR * 2), isDouble: false };

        const NEXT_NORMAL = {};
        for (let i = 0; i < 19; i++) NEXT_NORMAL[i] = i + 1;
        NEXT_NORMAL[19] = 0;

        NEXT_NORMAL[20] = 21;
        NEXT_NORMAL[21] = 22;
        NEXT_NORMAL[22] = 23;
        NEXT_NORMAL[23] = 24;
        NEXT_NORMAL[24] = 15;

        NEXT_NORMAL[25] = 26;
        NEXT_NORMAL[26] = 22;
        NEXT_NORMAL[27] = 28;
        NEXT_NORMAL[28] = 0;

        const NEXT_SHORTCUT_START = {
            5: 20,
            10: 25,
            22: 27
        };

        /* 윷놀이 종류: 전통 / 색다른 윷놀이 (특수 칸 · 빽도 · 꽝 · 낙 · 파워 게이지) */
        const RULESETS = {
            original: { key: 'original', name: '전통 윷놀이', special: false, backdo: false, fail: false, gauge: false },
            variant: { key: 'variant', name: '색다른 윷놀이', special: true, backdo: true, fail: true, gauge: true },
            // 전략 윷놀이: 두 사람이 윷가락 2개씩 나눠 골라 합쳐서 결과를 냅니다. (빽도·꽝·낙 없음, 도는 빽도로도 사용 가능)
            strategy_original: { key: 'strategy_original', name: '전략 윷놀이 · 전통 맵', special: false, backdo: false, fail: false, gauge: false, strategy: true, map: 'original' },
            strategy_variant: { key: 'strategy_variant', name: '전략 윷놀이 · 색다른 맵', special: true, backdo: false, fail: false, gauge: false, strategy: true, map: 'variant' }
        };
        const CHURAK_FULL = { 8: 6, 27: 2 };
        // 규칙에 따라 applyRuleset() 이 바꿉니다. (전통: 특수 칸 없음)
        let CHURAK_MAP = { ...CHURAK_FULL };
        let HEAVEN_NODE = 13;
        let HELL_NODE = 18;

        function applyRuleset(key) {
            // 규칙 키 뒤에 '@2~4'가 붙으면 팀당 말 개수입니다. (예: variant@3) 전략 윷놀이는 2개 고정.
            const parts = String(key || '').split('@');
            const rules = RULESETS[parts[0]] || RULESETS.variant;
            const reqN = Math.min(4, Math.max(2, parseInt(parts[1], 10) || 4));
            state.pieceCount = rules.strategy ? 2 : reqN;
            state.ruleset = (!rules.strategy && state.pieceCount !== 4) ? `${rules.key}@${state.pieceCount}` : rules.key;
            state.rules = rules;
            CHURAK_MAP = rules.special ? { ...CHURAK_FULL } : {};
            HEAVEN_NODE = rules.special ? 13 : -1;
            HELL_NODE = rules.special ? 18 : -1;

            const track = document.getElementById('yutGaugeTrack');
            const note = document.getElementById('gaugeOriginalNote');
            if (track) track.classList.toggle('hidden', !rules.gauge);
            if (note) {
                note.classList.toggle('hidden', rules.gauge);
                note.textContent = rules.strategy ? '전략 윷놀이 · 윷가락 2개씩 나눠 골라요' : '전통 규칙 · 버튼을 눌러 바로 던져요';
            }
            const badge = document.getElementById('rulesetBadge');
            if (badge) {
                badge.textContent = rules.strategy
                    ? (rules.map === 'original' ? '🧠 전략 윷놀이 · 전통 맵' : '🧠 전략 윷놀이 · 색다른 맵')
                    : (rules.key === 'original' ? '📜 전통 윷놀이' : '✨ 색다른 윷놀이');
                if (!rules.strategy && state.pieceCount !== 4) badge.textContent += ` · 말 ${state.pieceCount}개`;
            }
        }

        const FALLBACK_PREV = {
            0: 19,
            20: 5, 21: 20, 22: 21, 23: 22, 24: 23,
            25: 10, 26: 25, 27: 22, 28: 27
        };
        for (let i = 1; i <= 19; i++) FALLBACK_PREV[i] = i - 1;

        function guessPrevOf(pos) {
            return FALLBACK_PREV[pos] !== undefined ? FALLBACK_PREV[pos] : 0;
        }

        function renderBoard() {
            const svg = document.getElementById('yutBoardSvg');
            const defs = svg.querySelector('defs');
            svg.innerHTML = '';
            if (defs) svg.appendChild(defs);

            const specialDefs = createEl('g', {});
            const heavenGrad = createEl('radialGradient', { id: 'heavenGlowGrad', cx: '50%', cy: '50%', r: '50%' });
            heavenGrad.appendChild(createEl('stop', { offset: '0%', 'stop-color': '#fffbeb', 'stop-opacity': '0.98' }));
            heavenGrad.appendChild(createEl('stop', { offset: '55%', 'stop-color': '#fde68a', 'stop-opacity': '0.85' }));
            heavenGrad.appendChild(createEl('stop', { offset: '100%', 'stop-color': '#f59e0b', 'stop-opacity': '0.15' }));
            specialDefs.appendChild(heavenGrad);

            const hellGrad = createEl('radialGradient', { id: 'hellAbyssGrad', cx: '50%', cy: '50%', r: '50%' });
            hellGrad.appendChild(createEl('stop', { offset: '0%', 'stop-color': '#1e1b4b', 'stop-opacity': '0.96' }));
            hellGrad.appendChild(createEl('stop', { offset: '60%', 'stop-color': '#4c1d95', 'stop-opacity': '0.82' }));
            hellGrad.appendChild(createEl('stop', { offset: '100%', 'stop-color': '#991b1b', 'stop-opacity': '0.2' }));
            specialDefs.appendChild(hellGrad);

            const churakArrowGrad = createEl('linearGradient', { id: 'churakFallGrad', x1: '0%', y1: '0%', x2: '100%', y2: '100%' });
            churakArrowGrad.appendChild(createEl('stop', { offset: '0%', 'stop-color': '#b91c1c' }));
            churakArrowGrad.appendChild(createEl('stop', { offset: '100%', 'stop-color': '#ea580c' }));
            specialDefs.appendChild(churakArrowGrad);

            svg.appendChild(specialDefs);

            svg.appendChild(createEl('circle', {
                cx: CX, cy: CY, r: OUTER_R,
                fill: 'none',
                stroke: '#5a432e',
                'stroke-width': '3',
                'stroke-opacity': '0.55',
                filter: 'url(#inkBrush)'
            }));

            svg.appendChild(createEl('line', {
                x1: BOARD_NODES[15].x, y1: BOARD_NODES[15].y,
                x2: BOARD_NODES[5].x, y2: BOARD_NODES[5].y,
                stroke: '#5a432e',
                'stroke-width': '2.8',
                'stroke-opacity': '0.5',
                filter: 'url(#inkBrush)'
            }));

            svg.appendChild(createEl('line', {
                x1: BOARD_NODES[10].x, y1: BOARD_NODES[10].y,
                x2: BOARD_NODES[0].x, y2: BOARD_NODES[0].y,
                stroke: '#5a432e',
                'stroke-width': '2.8',
                'stroke-opacity': '0.5',
                filter: 'url(#inkBrush)'
            }));

            const startGuide = createEl('g', {});
            const startLabel = createEl('text', {
                x: CX, y: BOARD_NODES[0].y + 44,
                'text-anchor': 'middle',
                fill: '#b8332a',
                'font-size': '15',
                'font-weight': 'bold',
                class: 'font-traditional'
            });
            startLabel.textContent = '출발';
            startGuide.appendChild(startLabel);

            startGuide.appendChild(createEl('path', {
                d: `M ${CX + 26} ${BOARD_NODES[0].y + 39} Q ${CX + 62} ${BOARD_NODES[0].y + 34} ${CX + 92} ${BOARD_NODES[0].y + 18}`,
                fill: 'none',
                stroke: '#b8332a',
                'stroke-width': '2.5',
                'stroke-linecap': 'round'
            }));
            startGuide.appendChild(createEl('polygon', {
                points: `${CX + 96},${BOARD_NODES[0].y + 15} ${CX + 85},${BOARD_NODES[0].y + 15} ${CX + 90},${BOARD_NODES[0].y + 24}`,
                fill: '#b8332a'
            }));
            svg.appendChild(startGuide);

            if (state.rules.special) {
            const churak1From = BOARD_NODES[8];
            const churak1To = BOARD_NODES[6];
            const churakGuide1 = createEl('g', {});

            churakGuide1.appendChild(createEl('rect', {
                x: churak1From.x + 64,
                y: churak1From.y - 39,
                width: 44,
                height: 20,
                rx: 10,
                fill: '#fff1f2',
                stroke: '#e11d48',
                'stroke-width': '1.6'
            }));

            const churakLabel1 = createEl('text', {
                x: churak1From.x + 86,
                y: churak1From.y - 25,
                'text-anchor': 'middle',
                fill: '#be123c',
                'font-size': '12.5',
                'font-weight': 'bold',
                class: 'font-traditional'
            });
            churakLabel1.textContent = '추락';
            churakGuide1.appendChild(churakLabel1);

            // 화살표 끝이 도착 칸(6번)의 테두리에 정확히 닿도록 곡선 끝점·화살촉을 계산
            {
                const sx = churak1From.x + 22, sy = churak1From.y - 5;
                const qx = churak1From.x + 88, qy = churak1From.y - 22;
                const dx = churak1To.x - qx, dy = churak1To.y - qy;
                const dl = Math.hypot(dx, dy), ux = dx / dl, uy = dy / dl; // 곡선 끝 진행 방향
                const ex = churak1To.x - ux * 25, ey = churak1To.y - uy * 25; // 칸 테두리 위의 끝점
                const bx = ex - ux * 11, by = ey - uy * 11;                    // 화살촉 밑변 중심
                churakGuide1.appendChild(createEl('path', {
                    d: `M ${sx} ${sy} Q ${qx} ${qy} ${bx} ${by}`,
                    fill: 'none',
                    stroke: 'url(#churakFallGrad)',
                    'stroke-width': '2.6',
                    'stroke-dasharray': '5 3',
                    'stroke-linecap': 'round'
                }));
                churakGuide1.appendChild(createEl('polygon', {
                    points: `${ex},${ey} ${bx - uy * 7},${by + ux * 7} ${bx + uy * 7},${by - ux * 7}`,
                    fill: '#dc2626'
                }));
            }
            svg.appendChild(churakGuide1);

            const churak2From = BOARD_NODES[27];
            const churak2To = BOARD_NODES[2];
            const churakGuide2 = createEl('g', {});

            churakGuide2.appendChild(createEl('rect', {
                x: churak2From.x + 70,
                y: churak2From.y - 3,
                width: 44,
                height: 20,
                rx: 10,
                fill: '#fff1f2',
                stroke: '#e11d48',
                'stroke-width': '1.6'
            }));

            const churakLabel2 = createEl('text', {
                x: churak2From.x + 92,
                y: churak2From.y + 11,
                'text-anchor': 'middle',
                fill: '#be123c',
                'font-size': '12.5',
                'font-weight': 'bold',
                class: 'font-traditional'
            });
            churakLabel2.textContent = '추락';
            churakGuide2.appendChild(churakLabel2);

            churakGuide2.appendChild(createEl('path', {
                d: `M ${churak2From.x + 22} ${churak2From.y + 4} Q ${churak2From.x + 88} ${churak2From.y + 22} ${churak2To.x - 15} ${churak2To.y - 21}`,
                fill: 'none',
                stroke: 'url(#churakFallGrad)',
                'stroke-width': '2.6',
                'stroke-dasharray': '5 3',
                'stroke-linecap': 'round'
            }));
            churakGuide2.appendChild(createEl('polygon', {
                points: `${churak2To.x - 12},${churak2To.y - 16} ${churak2To.x - 24},${churak2To.y - 21} ${churak2To.x - 13},${churak2To.y - 29}`,
                fill: '#dc2626'
            }));
            svg.appendChild(churakGuide2);

            const heavenNode = BOARD_NODES[HEAVEN_NODE];
            const heavenDecor = createEl('g', {});
            heavenDecor.appendChild(createEl('circle', {
                cx: heavenNode.x, cy: heavenNode.y, r: 31,
                fill: 'url(#heavenGlowGrad)',
                class: 'heaven-aura'
            }));
            const heavenSparkles = [
                { x: heavenNode.x - 23, y: heavenNode.y - 20, s: 5.5 },
                { x: heavenNode.x + 22, y: heavenNode.y - 18, s: 4.5 },
                { x: heavenNode.x + 20, y: heavenNode.y + 21, s: 4.5 }
            ];
            heavenSparkles.forEach(sp => {
                heavenDecor.appendChild(createEl('path', {
                    d: `M ${sp.x} ${sp.y - sp.s} L ${sp.x + sp.s * 0.32} ${sp.y - sp.s * 0.32} L ${sp.x + sp.s} ${sp.y} L ${sp.x + sp.s * 0.32} ${sp.y + sp.s * 0.32} L ${sp.x} ${sp.y + sp.s} L ${sp.x - sp.s * 0.32} ${sp.y + sp.s * 0.32} L ${sp.x - sp.s} ${sp.y} L ${sp.x - sp.s * 0.32} ${sp.y - sp.s * 0.32} Z`,
                    fill: '#f59e0b'
                }));
            });
            heavenDecor.appendChild(createEl('rect', {
                x: heavenNode.x - 66,
                y: heavenNode.y - 29,
                width: 42,
                height: 20,
                rx: 10,
                fill: '#fffbeb',
                stroke: '#d97706',
                'stroke-width': '1.6'
            }));
            const heavenText = createEl('text', {
                x: heavenNode.x - 45,
                y: heavenNode.y - 15,
                'text-anchor': 'middle',
                fill: '#b45309',
                'font-size': '12.5',
                'font-weight': 'bold',
                class: 'font-traditional'
            });
            heavenText.textContent = '천국';
            heavenDecor.appendChild(heavenText);
            svg.appendChild(heavenDecor);

            const hellNode = BOARD_NODES[HELL_NODE];
            const hellDecor = createEl('g', {});
            hellDecor.appendChild(createEl('circle', {
                cx: hellNode.x, cy: hellNode.y, r: 30,
                fill: 'url(#hellAbyssGrad)',
                class: 'hell-abyss'
            }));
            hellDecor.appendChild(createEl('circle', {
                cx: hellNode.x, cy: hellNode.y, r: 24,
                fill: 'none',
                stroke: '#a855f7',
                'stroke-width': '1.4',
                'stroke-dasharray': '3 3',
                opacity: '0.75'
            }));
            hellDecor.appendChild(createEl('rect', {
                x: hellNode.x - 58,
                y: hellNode.y + 13,
                width: 42,
                height: 20,
                rx: 10,
                fill: '#1e1b4b',
                stroke: '#9333ea',
                'stroke-width': '1.6'
            }));
            const hellText = createEl('text', {
                x: hellNode.x - 37,
                y: hellNode.y + 27,
                'text-anchor': 'middle',
                fill: '#e9d5ff',
                'font-size': '12.5',
                'font-weight': 'bold',
                class: 'font-traditional'
            });
            hellText.textContent = '지옥';
            hellDecor.appendChild(hellText);
            svg.appendChild(hellDecor);
            }

            const isHumanTurn = canLocalUserAct();
            const allMoveOptions = [];
            if (!state.isAnimating && !state.gameOver && !state.winPending && (isHumanTurn || state.selectedPieceKey)) {
                state.pendingMoves.forEach(m => {
                    const groups = getMovableGroups(state.currentTurn, m.steps);
                    if (groups.length > 0) {
                        allMoveOptions.push({ move: m, groups });
                    }
                });
            }

            let activeMoveEntries = [];
            if (state.selectedPieceKey) {
                allMoveOptions.forEach(({ move, groups }) => {
                    groups.filter(g => {
                        const key = g.type === 'waiting' ? 'waiting' : `board-${g.rep.pos}`;
                        return key === state.selectedPieceKey;
                    }).forEach(found => {
                        activeMoveEntries.push({ move, group: found });
                    });
                });
            }

            if (activeMoveEntries.length === 0) {
                state.selectedPieceKey = null;
            }

            Object.values(BOARD_NODES).forEach(node => {
                const r = node.isHome ? 25 : (node.isDouble ? 23 : 17);
                let nodeFill = '#f4ead5';
                let nodeStroke = '#2b211b';
                if (CHURAK_MAP[node.id] !== undefined) {
                    nodeFill = '#ffe4e6';
                    nodeStroke = '#e11d48';
                } else if (node.id === HEAVEN_NODE) {
                    nodeFill = '#fef3c7';
                    nodeStroke = '#d97706';
                } else if (node.id === HELL_NODE) {
                    nodeFill = '#2e1065';
                    nodeStroke = '#a855f7';
                }

                svg.appendChild(createEl('circle', {
                    cx: node.x, cy: node.y, r: r,
                    fill: nodeFill,
                    stroke: nodeStroke,
                    'stroke-width': (node.isDouble || node.id === HEAVEN_NODE || node.id === HELL_NODE || CHURAK_MAP[node.id] !== undefined) ? '3.2' : '2.6',
                    filter: 'url(#inkBrush)'
                }));

                if (CHURAK_MAP[node.id] !== undefined) {
                    svg.appendChild(createEl('circle', {
                        cx: node.x, cy: node.y, r: r - 5,
                        fill: 'none',
                        stroke: '#fb7185',
                        'stroke-width': '1.6',
                        'stroke-dasharray': '3 2'
                    }));
                    svg.appendChild(createEl('circle', {
                        cx: node.x, cy: node.y, r: 4.2,
                        fill: '#e11d48'
                    }));
                } else if (node.id === HEAVEN_NODE) {
                    svg.appendChild(createEl('circle', {
                        cx: node.x, cy: node.y, r: r - 4.8,
                        fill: 'none',
                        stroke: '#f59e0b',
                        'stroke-width': '1.8'
                    }));
                    svg.appendChild(createEl('circle', {
                        cx: node.x, cy: node.y, r: 4.5,
                        fill: '#fbbf24'
                    }));
                } else if (node.id === HELL_NODE) {
                    svg.appendChild(createEl('circle', {
                        cx: node.x, cy: node.y, r: r - 5,
                        fill: 'none',
                        stroke: '#c084fc',
                        'stroke-width': '1.6'
                    }));
                    svg.appendChild(createEl('circle', {
                        cx: node.x, cy: node.y, r: 4.5,
                        fill: '#ef4444'
                    }));
                } else if (node.isDouble) {
                    svg.appendChild(createEl('circle', {
                        cx: node.x, cy: node.y, r: r - 5.5,
                        fill: 'none',
                        stroke: '#2b211b',
                        'stroke-width': '1.8',
                        filter: 'url(#inkBrush)'
                    }));
                }
            });

            const piecesByPos = {};
            for (let t = 0; t < state.playerCount; t++) {
                state.pieces[t].filter(p => p.status === 'board').forEach(p => {
                    if (!piecesByPos[p.pos]) piecesByPos[p.pos] = [];
                    piecesByPos[p.pos].push(p);
                });
            }

            Object.entries(piecesByPos).forEach(([posStr, stack]) => {
                const pos = Number(posStr);
                const node = BOARD_NODES[pos];
                const team = stack[0].team;
                const tMeta = getTeamMeta(team);
                const count = stack.length;

                const isMovablePiece = (team === state.currentTurn && isHumanTurn)
                    && allMoveOptions.some(({ groups }) => groups.some(g => g.type === 'board' && g.rep.pos === pos));
                const isSelectedPiece = isMovablePiece && state.selectedPieceKey === `board-${pos}`;

                const targetEntry = !isSelectedPiece
                    ? activeMoveEntries.find(entry => entry.group.dest.status === 'board' && entry.group.dest.pos === pos)
                    : null;

                const pg = createEl('g', {
                    class: `board-piece-node ${(isMovablePiece || targetEntry) ? 'selectable-piece' : ''}`,
                    'data-pos': pos,
                    'data-team': team
                });

                if (targetEntry) {
                    pg.addEventListener('click', (e) => {
                        e.stopPropagation();
                        state.selectedMoveId = targetEntry.move.id;
                        executeMoveGroup(targetEntry.group);
                    });
                } else if (isMovablePiece) {
                    pg.addEventListener('click', (e) => {
                        e.stopPropagation();
                        if (state.selectedPieceKey === `board-${pos}`) {
                            state.selectedPieceKey = null;
                        } else {
                            state.selectedPieceKey = `board-${pos}`;
                        }
                        renderAll();
                    });
                }

                if (isMovablePiece) {
                    pg.appendChild(createEl('circle', {
                        cx: node.x, cy: node.y, r: 24,
                        fill: 'none',
                        stroke: isSelectedPiece ? '#b8332a' : '#f59e0b',
                        'stroke-width': isSelectedPiece ? '4.5' : '3.5'
                    }));
                }

                drawPiece(pg, tMeta, node.x, node.y, 17, count, '#ffffff', 2.5);

                svg.appendChild(pg);
            });

            if (activeMoveEntries.length > 0) {
                const uniqueEntries = [];
                const seenDestKeys = new Set();
                activeMoveEntries.forEach(entry => {
                    const dKey = entry.group.dest.status === 'goal' ? `goal-${entry.move.id}` : `board-${entry.group.dest.pos}`;
                    if (!seenDestKeys.has(dKey)) {
                        seenDestKeys.add(dKey);
                        uniqueEntries.push(entry);
                    }
                });

                uniqueEntries.forEach(({ move, group }) => {
                    const mName = (group.isBack && move.code === 'DO') ? '도(빽도)' : move.name;
                    if (group.dest.status === 'board') {
                        const targetNode = BOARD_NODES[group.dest.pos];
                        const hasFriendlyPieceAtTarget = state.pieces[state.currentTurn].some(
                            p => p.status === 'board' && p.pos === group.dest.pos && !group.pieces.includes(p)
                        );

                        const tg = createEl('g', { class: 'cursor-pointer' });
                        tg.addEventListener('click', (e) => {
                            e.stopPropagation();
                            state.selectedMoveId = move.id;
                            executeMoveGroup(group);
                        });

                        tg.appendChild(createEl('circle', {
                            cx: targetNode.x, cy: targetNode.y, r: 26,
                            fill: 'rgba(217, 155, 38, 0.36)',
                            stroke: '#b8332a',
                            'stroke-width': '3.5'
                        }));

                        const isChurakDest = CHURAK_MAP[group.dest.pos] !== undefined;
                        const isHeavenDest = group.dest.pos === HEAVEN_NODE;
                        const isHellDest = group.dest.pos === HELL_NODE;

                        const actionLabel = isHeavenDest
                            ? `★ ${mName} · 천국 완주!`
                            : (isHellDest
                                ? `💀 ${mName} · 지옥`
                                : (isChurakDest
                                    ? `${mName} · 추락`
                                    : (hasFriendlyPieceAtTarget
                                        ? `${mName} · 업기`
                                        : (group.type === 'waiting' ? `${mName} · 출발` : `${mName} · 이동`))));
                        const badgeWidth = Math.max(54, actionLabel.length * 10 + 14);

                        tg.appendChild(createEl('rect', {
                            x: targetNode.x - badgeWidth / 2, y: targetNode.y - 42,
                            width: badgeWidth, height: 19, rx: 9.5,
                            fill: isHeavenDest ? '#b8332a' : (isHellDest ? '#1e4e79' : '#241f1c'),
                            stroke: '#ffd166',
                            'stroke-width': '1.2'
                        }));

                        const hint = createEl('text', {
                            x: targetNode.x, y: targetNode.y - 29,
                            'text-anchor': 'middle',
                            fill: '#fae9cd',
                            'font-size': '11',
                            'font-weight': 'bold'
                        });
                        hint.textContent = actionLabel;
                        tg.appendChild(hint);

                        if (isChurakDest) {
                            const fallNode = BOARD_NODES[CHURAK_MAP[group.dest.pos]];
                            tg.appendChild(createEl('circle', {
                                cx: fallNode.x, cy: fallNode.y, r: 22,
                                fill: 'rgba(184, 51, 42, 0.22)',
                                stroke: '#b8332a',
                                'stroke-width': '2.5',
                                'stroke-dasharray': '4 3'
                            }));
                        }

                        svg.appendChild(tg);
                    }
                });

                // 완주 버튼: 출발 글씨 아래에 두고, 완주할 수 있는 패가 둘 이상이면 어떤 패로 완주할지 물어봅니다.
                const goalEntries = uniqueEntries.filter(e => e.group.dest.status === 'goal');
                if (goalEntries.length > 0) {
                    const homeNode = BOARD_NODES[0];
                    const padX = homeNode.x, padY = homeNode.y + 77;
                    const multi = goalEntries.length > 1;
                    const choiceOpen = multi && goalChoiceOpen && goalChoiceKey === state.selectedPieceKey;
                    const doGoal = (entry) => {
                        goalChoiceOpen = false;
                        state.selectedMoveId = entry.move.id;
                        executeMoveGroup(entry.group);
                    };
                    const pad = createEl('g', { class: 'cursor-pointer' });
                    pad.addEventListener('click', (e) => {
                        e.stopPropagation();
                        if (!multi) { doGoal(goalEntries[0]); return; }
                        goalChoiceOpen = !choiceOpen;
                        goalChoiceKey = state.selectedPieceKey;
                        renderAll();
                    });
                    pad.appendChild(createEl('circle', {
                        cx: padX, cy: padY, r: 22,
                        fill: 'rgba(47, 93, 58, 0.28)',
                        stroke: '#2f5d3a', 'stroke-width': '3.5'
                    }));
                    const pt = createEl('text', {
                        x: padX, y: padY + 5, 'text-anchor': 'middle',
                        fill: '#2f5d3a', 'font-size': '13', 'font-weight': 'bold'
                    });
                    pt.textContent = multi ? '완주?' : '완주';
                    pad.appendChild(pt);
                    svg.appendChild(pad);

                    if (!multi || choiceOpen) {
                        const slots = [[padX + 32], [padX - 32 - 92], [padX + 32 + 92 + 6]];
                        goalEntries.forEach((entry, idx) => {
                            const bx = (slots[idx] || slots[0])[0];
                            const gg = createEl('g', { class: 'cursor-pointer' });
                            gg.addEventListener('click', (e) => { e.stopPropagation(); doGoal(entry); });
                            gg.appendChild(createEl('rect', {
                                x: bx, y: padY - 11, width: 92, height: 22, rx: 11,
                                fill: '#2f5d3a', stroke: '#ffd166', 'stroke-width': '2'
                            }));
                            const gt = createEl('text', {
                                x: bx + 46, y: padY + 4, 'text-anchor': 'middle',
                                fill: '#ffffff', 'font-size': '12', 'font-weight': 'bold'
                            });
                            gt.textContent = `★ ${entry.move.name} 완주!`;
                            gg.appendChild(gt);
                            svg.appendChild(gg);
                        });
                    }
                }
            }
        }

        function renderBoardCorners() {
            const isHumanTurn = canLocalUserAct();
            for (let t = 0; t < 4; t++) {
                const c = document.getElementById(`boardCornerTeam${t}`);
                if (!c) continue;
                if (t >= state.playerCount) {
                    c.classList.add('hidden');
                    c.innerHTML = '';
                } else {
                    c.classList.remove('hidden');
                }
            }

            for (let t = 0; t < state.playerCount; t++) {
                const container = document.getElementById(`boardCornerTeam${t}`);
                if (!container) continue;
                container.innerHTML = '';

                const tMeta = getTeamMeta(t);
                const isHorizontalBar = (t >= 2);
                const isCurrent = state.currentTurn === t;
                const waitingPieces = state.pieces[t].filter(p => p.status === 'waiting');
                const boardPieces = state.pieces[t].filter(p => p.status === 'board');
                const goalPieces = state.pieces[t].filter(p => p.status === 'goal');

                const seatBox = document.createElement('div');
                const layoutClasses = isHorizontalBar
                    ? 'flex flex-row items-center justify-between gap-2 px-3 py-2'
                    : 'flex flex-row sm:flex-col items-center justify-between sm:justify-center gap-2 px-3 py-2 sm:py-3';

                seatBox.className = `${layoutClasses} rounded-xl border-2 transition ${
                    isCurrent && !state.gameOver
                        ? tMeta.activeCardClass
                        : 'bg-[#fbf5ea]/85 border-[#cbb694] opacity-85'
                }`;
                seatBox.innerHTML = `
                    <div class="text-center leading-tight">
                        <div class="text-xs font-extrabold flex items-center justify-center gap-1 ${tMeta.textClass}">
                            ${(isCurrent && !state.gameOver) ? `<span class="w-2 h-2 rounded-full ${tMeta.bgClass}"></span>` : ''}
                            <span>${escapeHtml(tMeta.name)}</span>
                            ${(state.mode === 'online' && state.myTeam === t) ? '<span class="px-1 rounded bg-[#2b211b] text-white text-[9px] font-black">나</span>' : ''}
                        </div>
                        <div class="text-[10px] font-semibold ${isCurrent && !state.gameOver ? tMeta.textClass : 'text-[#6b533e]'}">
                            ${state.mode === 'online' ? escapeHtml(tMeta.teamName) + ' · ' : ''}${(isCurrent && !state.gameOver) ? '내 차례' : '대기석'}
                        </div>
                    </div>
                    <div id="cornerPieces${t}" class="${isHorizontalBar ? 'flex flex-row items-center justify-center gap-2 min-h-[34px]' : 'flex flex-row sm:flex-col items-center justify-center gap-2 min-h-[34px] sm:min-h-[156px]'}"></div>
                `;
                container.appendChild(seatBox);

                const piecesGrid = seatBox.querySelector(`#cornerPieces${t}`);
                const canStartNew = isCurrent && isHumanTurn && state.pendingMoves.some(m => m.steps > 0) && waitingPieces.length > 0 && !state.isAnimating;
                const isWaitingSelected = canStartNew && state.selectedPieceKey === 'waiting';

                waitingPieces.forEach((p, idx) => {
                    const btn = document.createElement('button');
                    const highlightCls = canStartNew && idx === 0
                        ? (isWaitingSelected
                            ? 'ring-4 ring-[#b8332a] shadow-md cursor-pointer'
                            : 'ring-4 ring-amber-400 cursor-pointer')
                        : 'cursor-default';
                    btn.className = `w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${highlightCls}`;
                    btn.appendChild(pieceIconSvg(tMeta, 32));

                    if (canStartNew && idx === 0) {
                        btn.title = isWaitingSelected
                            ? '한 번 더 클릭하면 선택이 취소됩니다'
                            : '클릭하여 보유한 윷 패별 출발 위치 보기';
                        btn.onclick = () => {
                            const hasWaitingMove = state.pendingMoves.some(m => getMovableGroups(t, m.steps).some(g => g.type === 'waiting'));
                            if (!hasWaitingMove) return;
                            if (state.selectedPieceKey === 'waiting') {
                                state.selectedPieceKey = null;
                            } else {
                                state.selectedPieceKey = 'waiting';
                            }
                            renderAll();
                        };
                    }
                    piecesGrid.appendChild(btn);
                });

                boardPieces.forEach(() => {
                    const onBoardBadge = document.createElement('div');
                    onBoardBadge.className = 'w-8 h-8 rounded-full grayscale opacity-55 flex items-center justify-center shrink-0 cursor-default';
                    onBoardBadge.title = '판에 출전 중인 말';
                    onBoardBadge.appendChild(pieceIconSvg(tMeta, 32));
                    piecesGrid.appendChild(onBoardBadge);
                });

                goalPieces.forEach(() => {
                    const finishedBadge = document.createElement('div');
                    finishedBadge.className = 'w-8 h-8 rounded-full bg-stone-700 grayscale text-white font-bold text-[10px] flex items-center justify-center shadow-inner border-2 border-stone-300 shrink-0 cursor-default';
                    finishedBadge.title = '완주한 말';
                    finishedBadge.textContent = '완주';
                    piecesGrid.appendChild(finishedBadge);
                });
            }
        }

        /* ==========================================================================
           9. 게임 시작, 모달 및 로그 유틸리티
           ========================================================================== */
        function addLog(msg) {
            const logEl = document.getElementById('gameLog');
            if (!logEl) return;
            const p = document.createElement('p');
            p.textContent = msg;
            logEl.prepend(p);
        }

        function startNewGame(mode, options = {}) {
            if (mode !== 'online' && window.leaveOnlineRoom) {
                window.leaveOnlineRoom();
            }
            const resolvedPlayerCount = mode === 'ai'
                ? 2
                : Math.min(4, Math.max(2, options.playerCount || 2));
            applyRuleset(options.ruleset || 'variant');
            state.mode = mode;
            state.lobbyOpen = false;
            state.paused = false;
            state.pausedBy = null;
            state.pausedRemainingMs = null;
            pausedQueue.length = 0;
            state.nicknames = ['', '', '', ''];
            state.skins = completeSkins(options.skins);
            state.playerCount = resolvedPlayerCount;
            state.roomCode = options.roomCode || null;
            state.myTeam = options.myTeam !== undefined ? options.myTeam : null;
            state.lastAction = null;
            state.lastProcessedActionId = null;
            state.rev = 0;
            if (typeof cancelOrderDraw === 'function') cancelOrderDraw();
            state.turnOrder = Array.from({ length: resolvedPlayerCount }, (_, i) => i);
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
            if (typeof strategyReset === 'function') strategyReset();
            state.lastSticks = [true, false, false, false];
            updateGaugeVisual(0);

            state.pieces = createInitialPieces();
            state.turnStartPiecesSnapshot = clonePiecesSnapshot(state.pieces);

            if (!options.skipModalClose) {
                document.getElementById('modeModal').classList.add('hidden');
            }
            document.getElementById('winModal').classList.add('hidden');
            const logEl = document.getElementById('gameLog');
            if (logEl) logEl.innerHTML = '';

            const rulesName = state.rules.name;
            const modeLabel = mode === 'ai'
                ? `1인 플레이 · AI 대결 (${rulesName})`
                : (mode === 'online'
                    ? `${resolvedPlayerCount}인 온라인 대전 · ${rulesName} (방 코드: ${state.roomCode})`
                    : `${resolvedPlayerCount}인 한 기기 함께하기 · ${rulesName}`);
            addLog(`${modeLabel} 대국이 시작되었습니다.`);
            resetTurnTimer();
            renderAll();
            if (mode === 'ai' && typeof beginOrderDraw === 'function') beginOrderDraw();
        }

        function teamLabelForRank(t) {
            const m = getTeamMeta(t);
            // 온라인에서는 닉네임, 그 외에는 '팀'을 뺀 이름(병뚜껑, 동전, 칩, 조약돌)으로 보여줍니다.
            const base = state.mode === 'online' ? m.name : String(m.name).replace(/팀$/, '');
            return (t === 1 && state.mode === 'ai') ? `${base} (AI)` : base;
        }

        // 우승 / 중간 순위 창. 3~4인 경기에서는 1등이 나와도 남은 플레이어끼리 끝까지 이어서 할 수 있습니다.
        function showWinModal() {
            const fin = Array.isArray(state.finished) ? state.finished : [];
            if (fin.length === 0) return;
            const first = fin[0];
            const last = fin[fin.length - 1];
            const medals = ['🥇', '🥈', '🥉', '4️⃣'];
            const tMeta = getTeamMeta(first);
            const titleEl = document.getElementById('winTitle');
            if (fin.length === 1 || state.gameOver) {
                titleEl.textContent = `🎉 ${teamLabelForRank(first)} 우승!`;
                titleEl.className = `text-2xl font-black font-traditional mb-1 ${tMeta.textClass}`;
            } else {
                const lm = getTeamMeta(last);
                titleEl.textContent = `${medals[fin.length - 1] || ''} ${teamLabelForRank(last)} ${fin.length}등 도착!`;
                titleEl.className = `text-2xl font-black font-traditional mb-1 ${lm.textClass}`;
            }
            const remaining = state.playerCount - fin.length;
            document.getElementById('winSubtitle').textContent = state.gameOver
                ? '경기가 모두 끝났어요. 최종 순위입니다.'
                : `아직 ${remaining}명이 경기 중이에요. 이어서 하면 나머지 순위를 가릴 수 있어요.`;
            const rankEl = document.getElementById('winRanking');
            if (rankEl) {
                let html = fin.map((t, idx) => {
                    const m = getTeamMeta(t);
                    return `<div class="flex items-center gap-2 py-1.5 px-3 rounded-lg bg-[#fff] border border-[#e2d3b3] text-sm font-bold"><span class="text-lg">${medals[idx] || ''}</span><span class="${m.textClass}">${escapeHtml(teamLabelForRank(t))}</span><span class="ml-auto text-[11px] text-[#8c735b]">${idx + 1}등</span></div>`;
                }).join('');
                for (let t = 0; t < state.playerCount; t++) {
                    if (fin.includes(t)) continue;
                    const m = getTeamMeta(t);
                    html += `<div class="flex items-center gap-2 py-1.5 px-3 rounded-lg bg-[#f3ead8] border border-dashed border-[#bfa47a] text-sm font-bold text-[#6b533e]"><span class="text-lg">🎲</span><span class="${m.textClass}">${escapeHtml(teamLabelForRank(t))}</span><span class="ml-auto text-[11px]">경기 중</span></div>`;
                }
                rankEl.innerHTML = html;
                rankEl.classList.toggle('hidden', state.playerCount <= 2 && !state.gameOver);
            }
            rematchState.votes = [];
            updateRematchUI();
            document.getElementById('winModal').classList.remove('hidden');
            playCaptureSound();
        }

        // 남은 플레이어끼리 이어서 경기하기
        function continueAfterFinish() {
            if (!state.winPending || state.gameOver) return;
            state.winPending = false;
            document.getElementById('winModal').classList.add('hidden');
            state.pendingMoves = [];
            state.throwsLeft = 0;
            switchTurn();
        }

        /* ----- 재대결 ----- */
        const rematchState = { votes: [] };

        function updateRematchUI() {
            const btn = document.getElementById('rematchBtn');
            const info = document.getElementById('rematchInfo');
            const leaveBtn = document.getElementById('winLeaveBtn');
            if (!btn) return;
            const contBtn = document.getElementById('winContinueBtn');
            if (contBtn) contBtn.classList.toggle('hidden', !state.winPending);
            btn.classList.toggle('hidden', Boolean(state.winPending));
            if (state.winPending) {
                if (info) info.classList.add('hidden');
                if (leaveBtn) leaveBtn.textContent = state.mode === 'online' ? '방 나가고 새로 시작하기' : '설정 바꿔서 새로 하기';
                return;
            }
            if (state.mode === 'online') {
                const total = state.playerCount;
                const voted = rematchState.votes.length;
                const mine = rematchState.votes.includes(state.myTeam);
                btn.disabled = mine;
                btn.classList.toggle('opacity-60', mine);
                btn.textContent = mine ? `⏳ 다른 플레이어 기다리는 중 (${voted}/${total})` : `⚔️ 같은 방에서 재대결 (${voted}/${total})`;
                if (info) {
                    info.textContent = '모든 플레이어가 재대결을 누르면 같은 팀·같은 규칙으로 바로 시작합니다.';
                    info.classList.remove('hidden');
                }
                if (leaveBtn) leaveBtn.textContent = '방 나가고 새로 시작하기';
            } else {
                btn.disabled = false;
                btn.classList.remove('opacity-60');
                btn.textContent = '⚔️ 같은 설정으로 재대결';
                if (info) info.classList.add('hidden');
                if (leaveBtn) leaveBtn.textContent = '설정 바꿔서 새로 하기';
            }
        }

        function handleRematch() {
            if (state.mode === 'online') {
                if (window.requestRematch) window.requestRematch();
                return;
            }
            const mode = state.mode;
            const count = state.playerCount;
            startNewGame(mode, { playerCount: count, ruleset: state.ruleset, skins: state.skins.slice(0, count) });
        }

        /* ----- 게임 시작 설정 모달 (1인 플레이 / 온라인 대전 / 한 기기) ----- */
        const setupSel = {
            localOpp: 'ai', localCount: '2', localRules: 'variant',
            onlineCount: '2', onlineRules: 'variant', localMap: 'original', onlineMap: 'original', localPieces: '4', onlinePieces: '4',
            localTeams: [0], onlineTeam: null, takenTeams: []
        };

        function teamBtnEl(skin, disabled, order) {
            const meta = TEAM_META[skin];
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'team-btn';
            b.disabled = Boolean(disabled);
            b.appendChild(pieceIconSvg({ ...meta, skin }, 34));
            const nm = document.createElement('span');
            nm.textContent = meta.name;
            b.appendChild(nm);
            if (order) {
                const o = document.createElement('span');
                o.className = 'ord';
                o.textContent = String(order);
                b.appendChild(o);
            }
            return b;
        }
