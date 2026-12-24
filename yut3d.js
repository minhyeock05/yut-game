/* ==========================================================================
   3D 윷가락 모델 + 윷판 위로 뿌려지듯 굴러가는 던지기 애니메이션
   - 반원 기둥 모양(납작한 면 + 둥근 등 + 양 끝 단면)을 CSS 3D로 구성
   - X 각인은 둥근 면, 빽도/꽝/낙 표시는 납작한 면에 새겨짐
   - 던질 때마다 5가지 스타일(높이/낮게/통통/회전/넓게) 중 하나가 무작위로 적용됨
   ========================================================================== */
const Y3_R = 14, Y3_LEN = 104, Y3_NF = 8, Y3_TILT = 16;
const Y3_LIGHT = (() => { const v = [-0.5, -0.62, 0.62], m = Math.hypot(...v); return v.map(x => x / m); })();
let y3Raf = null;

function y3RotN(n, rz, rx, ry) {
    let [x, y, z] = n; const d = Math.PI / 180;
    let c = Math.cos(ry * d), s = Math.sin(ry * d); [x, z] = [x * c + z * s, -x * s + z * c];
    c = Math.cos(rx * d); s = Math.sin(rx * d); [y, z] = [y * c - z * s, y * s + z * c];
    c = Math.cos(rz * d); s = Math.sin(rz * d); [x, y] = [x * c - y * s, x * s + y * c];
    return [x, y, z];
}

// isFront = X 각인(둥근 면)이 위로 오는 가락, label = 납작한 면에 새길 표시
function y3BuildStick(label) {
    const R = Y3_R, LEN = Y3_LEN, NF = Y3_NF;
    const s = document.createElement('div');
    s.className = 'y3-st';
    const parts = [];
    const add = (cls, n, style, html) => {
        const e = document.createElement('div');
        e.className = cls; e.style.cssText = style || '';
        if (html) e.innerHTML = html;
        s.appendChild(e); parts.push({ e, n });
        return e;
    };
    let labHtml = '';
    if (label === 'back') labHtml = '<span class="y3-lbl y3-lbl-back font-traditional">빽<br>도</span>';
    else if (label === 'fail') labHtml = '<span class="y3-lbl y3-lbl-fail font-traditional">꽝</span>';
    else if (label === 'nak') labHtml = '<span class="y3-lbl y3-lbl-nak font-traditional">낙</span>';
    add('y3-fl', [0, 0, 1], 'transform:translateZ(.6px)', labHtml);
    const rm = R * Math.cos(Math.PI / (2 * NF)), c = 2 * R * Math.sin(Math.PI / (2 * NF)) + 0.6;
    for (let k = 0; k < NF; k++) {
        const psi = (k + 0.5) * Math.PI / NF;
        const xc = rm * Math.cos(psi), zc = -rm * Math.sin(psi), th = psi * 180 / Math.PI + 90;
        add('y3-fc', [Math.cos(psi), 0, -Math.sin(psi)],
            `width:${c}px;left:${R - c / 2}px;transform:translate3d(${xc}px,0,${zc}px) rotateY(${th}deg)`);
    }
    add('y3-cap y3-t', [0, -1, 0], `left:0;top:${-R / 2}px;height:${R}px;transform:translate3d(0,0,${-R / 2}px) rotateX(90deg)`);
    add('y3-cap y3-b', [0, 1, 0], `left:0;top:${LEN - R / 2}px;height:${R}px;transform:translate3d(0,0,${-R / 2}px) rotateX(-90deg)`);
    add('y3-tag', [0, 0, -1], `left:${R - 7.5}px;top:${LEN / 2 - 30}px;transform:translateZ(${-R - 0.8}px) rotateY(180deg)`,
        '<span class="y3-xm"></span><span class="y3-xm"></span><span class="y3-xm"></span>');
    s._parts = parts;
    return s;
}

function y3Shade(el, rz, rx, ry) {
    el._parts.forEach(p => {
        const n = y3RotN(p.n, rz, rx, ry);
        const d = Math.max(0, n[0] * Y3_LIGHT[0] + n[1] * Y3_LIGHT[1] + n[2] * Y3_LIGHT[2]);
        p.e.style.filter = `brightness(${(0.5 + 0.7 * d).toFixed(2)})`;
    });
}

function y3Place(st, sh, x, y, ry, rz, hgt, op) {
    hgt = hgt || 0;
    const sc = 1 + hgt / 230;
    st.style.transform = `translate3d(${x}px,${y}px,0) rotateZ(${rz}deg) rotateX(${Y3_TILT}deg) rotateY(${ry}deg) scale(${sc})`;
    y3Shade(st, rz, Y3_TILT, ry);
    sh.style.transform = `translate3d(${x + hgt * 0.35 + 3}px,${y + hgt * 0.55 + 3}px,0) rotateZ(${rz}deg) scale(${1 - hgt / 420})`;
    sh.style.opacity = String(Math.max(0.1, 1 - hgt / 110) * (op == null ? 1 : op));
}

const Y3_STYLES = {
    high:   { apex: [95, 135], tf: [.58, .72], tr: [.6, .85],  bnc: [20, 8, 3],    turns: [2, 4], rzA: [100, 220], roll: [8, 26],  ex: 1.0 },
    low:    { apex: [26, 44],  tf: [.30, .40], tr: [.9, 1.15], bnc: [8, 3],        turns: [1, 3], rzA: [40, 120],  roll: [26, 48], ex: 1.0 },
    bouncy: { apex: [55, 80],  tf: [.46, .56], tr: [1.0, 1.3], bnc: [32, 16, 8, 3], turns: [1, 3], rzA: [70, 180], roll: [8, 24],  ex: 1.0 },
    spin:   { apex: [70, 100], tf: [.52, .64], tr: [.9, 1.15], bnc: [14, 6, 2],    turns: [3, 5], rzA: [180, 380], roll: [12, 32], ex: 1.0 },
    wide:   { apex: [60, 90],  tf: [.48, .58], tr: [.85, 1.1], bnc: [16, 7, 3],    turns: [1, 3], rzA: [70, 180], roll: [14, 34], ex: 1.4 }
};


/**
 * 윷판 오버레이(overlay) 위에 3D 윷가락을 던져 굴린다.
 * @param sticks   논리 윷가락 4개 (true = X 각인 면이 위)
 * @param nakIdx   낙으로 판 밖으로 굴러 떨어질 가락 번호 (없으면 -1)
 * @param labelOf  idx => 'back' | 'fail' | 'nak' | ''  (납작한 면에 새길 표시)
 * @returns 애니메이션이 끝나기까지 걸리는 시간(ms)
 */
function playYut3DThrow(overlay, sticks, nakIdx, labelOf) {
    if (y3Raf) { cancelAnimationFrame(y3Raf); y3Raf = null; }
    const BASE = 410;
    const K = Math.min(1, (overlay.clientWidth || BASE) / BASE);
    const scene = document.createElement('div');
    scene.className = 'y3-scene';
    scene.style.transform = `scale(${K})`;
    overlay.appendChild(scene);

    const rnd = (a, b) => a + Math.random() * (b - a);
    const ease = (q, k) => 1 - Math.pow(1 - Math.min(1, Math.max(0, q)), k);
    const names = Object.keys(Y3_STYLES);
    const style = Y3_STYLES[names[Math.floor(Math.random() * names.length)]];
    const drift = rnd(-40, 40), hand = rnd(-50, 50);
    const lanes = [-88, -30, 30, 88].sort(() => Math.random() - 0.5);   // 어느 가락이 어느 자리에 놓일지 무작위

    const P = sticks.map((isFront, i) => {
        const nak = i === nakIdx;
        const stick = y3BuildStick(labelOf(i));
        const shadow = document.createElement('div');
        shadow.className = 'y3-sh';
        scene.appendChild(shadow); scene.appendChild(stick);
        const T = (isFront && !nak) ? 180 : 0;
        const tf = rnd(...style.tf);
        const bnc = [...Array(4)].map((_, k) => (style.bnc[k] || 0) * rnd(.7, 1.25)).filter(v => v > 1.5);
        const trMin = bnc.reduce((s, v) => s + .07 + .012 * v, 0) + .2;
        const tr = Math.max(rnd(...style.tr), trMin);
        const xE = Math.max(-125, Math.min(125, lanes[i] * style.ex + rnd(-16, 16) + drift * rnd(.1, .6)));
        const yE = rnd(-24, 24), roll = rnd(...style.roll);   // 판의 중앙 부근에 떨어져 멈춤
        return {
            st: stick, sh: shadow, i, nak, T, tf, tr, bnc,
            delay: Math.random() * .14,
            x0: hand + (i - 1.5) * 8, y0: 190,
            xL: xE * rnd(.6, .95), xE,
            yL: yE + roll, yE,
            R: Math.floor(rnd(...style.turns)) * 360,
            rz0: rnd(-40, 40), RZ: (Math.random() < .5 ? -1 : 1) * rnd(...style.rzA), rzE: rnd(-85, 85),
            apex: rnd(...style.apex) * rnd(.85, 1.1), sg: Math.random() < .5 ? -1 : 1,
            ex: rnd(1.8, 3.0), done: false
        };
    });
    P.forEach(p => y3Place(p.st, p.sh, p.x0, p.y0, p.T + p.R, p.rz0, 0));

    const t0 = performance.now();
    let longest = 0;
    P.forEach(p => { longest = Math.max(longest, p.delay + p.tf + p.tr); if (p.nak) longest = Math.max(longest, p.delay + p.tf + 0.9); });

    function frame(now) {
        const t = (now - t0) / 1000; let alive = 0;
        P.forEach(p => {
            if (p.done) return;
            const tt = t - p.delay;
            if (tt < 0) { alive++; return; }
            const s = Math.min(1, tt / (p.tf + p.tr));
            const e = ease(s, p.ex);
            const ry = p.T - p.R * (1 - e);
            const rz = p.rzE + (p.rz0 - p.rzE) * (1 - ease(s, 1.8)) + p.RZ * (1 - ease(s, 2.2));
            if (tt < p.tf) {                          // 공중 비행
                const q = tt / p.tf;
                const x = p.x0 + (p.xL - p.x0) * q;
                const y = p.y0 + (p.yL - p.y0) * ease(q, 1.6);
                y3Place(p.st, p.sh, x, y, ry, rz, p.apex * 4 * q * (1 - q));
                alive++;
            } else {
                const u = tt - p.tf;
                if (p.nak) {                          // 낙: 판 밖으로 굴러 떨어짐
                    const x = p.xL + u * 270 * p.sg, y = p.yL + u * 60;
                    if (u < 0.9) {
                        alive++;
                        y3Place(p.st, p.sh, x, y, ry + u * 340, rz + u * 130, Math.max(0, u * 30), Math.max(0, 1 - u / .9));
                        p.st.style.opacity = String(Math.max(0, 1 - u / .9));
                    } else { p.done = true; p.st.style.display = 'none'; p.sh.style.display = 'none'; }
                    return;
                }
                if (s >= 1) { p.done = true; y3Place(p.st, p.sh, p.xE, p.yE, p.T, p.rzE, 0); return; }
                const q = Math.min(1, u / p.tr), roll = ease(q, p.ex + .3);
                const x = p.xL + (p.xE - p.xL) * roll, y = p.yL + (p.yE - p.yL) * roll;
                let hgt = 0, acc = 0;
                for (const amp of p.bnc) {            // 튕김
                    const d = .07 + .012 * amp;
                    if (u >= acc && u < acc + d) { hgt = Math.sin(Math.PI * (u - acc) / d) * amp; break; }
                    acc += d;
                }
                y3Place(p.st, p.sh, x, y, ry, rz, hgt);
                alive++;
            }
        });
        y3Raf = alive > 0 ? requestAnimationFrame(frame) : null;
    }
    y3Raf = requestAnimationFrame(frame);
    return Math.round(longest * 1000) + 120;
}
