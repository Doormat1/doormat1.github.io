/*
 * Whiteboard presenter for the Quiz Builder.
 *
 * Add <script src="whiteboard.js"></script> AFTER a builder page's own script.
 * It wraps that page's displayQuiz() so that, once a quiz is generated, a
 * "Present on whiteboard" bar appears with two modes:
 *   - One at a time: questions animate in one by one; click/tap reveals the answer
 *   - All on screen: every question stays up; tap a question to reveal its answer
 *
 * Keys: Space / → / Enter = next step, ← = back, A = reveal/hide all (grid),
 *       + / − = text size, F = fullscreen, Esc = close
 */
(function () {
    'use strict';

    const STORE = 'wb:settings';
    let questions = [];
    let settings = { scale: 1, timer: 0 };
    try { Object.assign(settings, JSON.parse(localStorage.getItem(STORE) || '{}')); } catch (e) { /* ignore */ }
    const saveSettings = () => { try { localStorage.setItem(STORE, JSON.stringify(settings)); } catch (e) { /* ignore */ } };

    // ---------- Styles ----------
    const css = `
    .wb-bar { display:flex; flex-wrap:wrap; align-items:center; gap:10px; margin:0 0 20px; padding:14px 18px;
        background:linear-gradient(135deg,#eef1ff,#f6efff); border:2px solid #c9d0f5; border-radius:12px; }
    .wb-bar strong { color:#4a4f8a; margin-right:6px; }
    .wb-bar button { border:none; border-radius:8px; padding:10px 16px; font:600 15px 'Segoe UI',Tahoma,sans-serif; cursor:pointer;
        color:#fff; background:linear-gradient(135deg,#667eea,#764ba2); box-shadow:0 3px 10px rgba(102,126,234,.3); }
    .wb-bar button:hover { transform:translateY(-1px); }

    .wb-overlay { position:fixed; inset:0; z-index:99999; background:#fbfbfd; color:#1d1f2e; display:flex; flex-direction:column;
        font-family:'Segoe UI',Tahoma,Geneva,Verdana,sans-serif; user-select:none; -webkit-user-select:none; }
    .wb-top { display:flex; align-items:center; gap:8px; padding:10px 16px; background:#1d1f2e; color:#fff; flex-shrink:0; flex-wrap:wrap; }
    .wb-top .wb-title { font-weight:700; font-size:18px; margin-right:auto; }
    .wb-top button, .wb-top select { background:#33364d; color:#fff; border:1px solid #4a4e6b; border-radius:8px; padding:8px 12px;
        font:600 15px 'Segoe UI',Tahoma,sans-serif; cursor:pointer; min-height:40px; }
    .wb-top button:hover { background:#454967; }
    .wb-top button.on { background:#667eea; border-color:#667eea; }
    .wb-stage { flex:1; min-height:0; position:relative; overflow:hidden; }

    /* One at a time */
    .wb-single { position:absolute; inset:0; display:flex; flex-direction:column; justify-content:center; align-items:center;
        padding:4vh 6vw 8vh; text-align:center; cursor:pointer; overflow:hidden; }
    .wb-single .wb-inner { width:100%; display:flex; flex-direction:column; align-items:center; }
    .wb-single .wb-meta { font-size:.45em; color:#7a7f9a; font-weight:600; margin-bottom:.6em; letter-spacing:.03em; }
    .wb-single .wb-q { font-weight:700; line-height:1.25; animation:wbIn .6s cubic-bezier(.2,.8,.2,1) both; }
    .wb-single .wb-a { margin-top:.9em; padding:.45em .9em; border-radius:.4em; background:#e8f7ee; color:#11633a;
        border:3px solid #6fcf97; font-weight:600; line-height:1.3; visibility:hidden; opacity:0; }
    .wb-single .wb-a.show { visibility:visible; animation:wbPop .45s cubic-bezier(.2,.8,.2,1) both; }
    .wb-hint { position:absolute; bottom:14px; left:0; right:0; text-align:center; color:#9aa0bd; font-size:15px; pointer-events:none; }
    .wb-timer { position:absolute; left:0; top:0; height:8px; background:linear-gradient(90deg,#667eea,#764ba2); }

    .wb-end { position:absolute; inset:0; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:24px; text-align:center; }
    .wb-end h2 { font-size:56px; margin:0; color:#1d1f2e; border:none; }
    .wb-end button { font:700 22px 'Segoe UI',Tahoma,sans-serif; padding:16px 28px; border-radius:12px; border:none; cursor:pointer;
        color:#fff; background:linear-gradient(135deg,#667eea,#764ba2); }

    /* All on screen */
    .wb-grid { position:absolute; inset:0; padding:1.2vh 1.2vw; display:grid; gap:1.2vh 1.2vw; overflow:hidden; }
    .wb-card { background:#fff; border:3px solid #dfe3ef; border-radius:14px; padding:.45em .7em; display:flex; flex-direction:column;
        cursor:pointer; overflow:hidden; animation:wbIn .5s cubic-bezier(.2,.8,.2,1) both; min-height:0; }
    .wb-card:hover { border-color:#667eea; }
    .wb-card.revealed { border-color:#6fcf97; }
    .wb-card .wb-cq { display:flex; gap:.5em; font-weight:700; line-height:1.22; }
    .wb-card .wb-num { flex-shrink:0; background:linear-gradient(135deg,#667eea,#764ba2); color:#fff; border-radius:.35em;
        min-width:1.7em; height:1.7em; display:flex; align-items:center; justify-content:center; font-size:.8em; margin-top:.05em; }
    .wb-card .wb-ca { margin-top:.35em; color:#11633a; font-weight:600; line-height:1.22; visibility:hidden; opacity:0; padding-left:2.2em; }
    .wb-card.revealed .wb-ca { visibility:visible; animation:wbPop .4s cubic-bezier(.2,.8,.2,1) both; }

    @keyframes wbIn { from { opacity:0; transform:translateY(40px) scale(.97); } to { opacity:1; transform:none; } }
    @keyframes wbPop { from { opacity:0; transform:scale(.9); } to { opacity:1; transform:none; } }
    @media (prefers-reduced-motion: reduce) { .wb-overlay * { animation:none !important; } .wb-single .wb-a.show, .wb-card.revealed .wb-ca { opacity:1; } }
    `;
    const styleEl = document.createElement('style');
    styleEl.textContent = css;
    document.head.appendChild(styleEl);

    // ---------- Hook into the builder ----------
    function addBar() {
        const container = document.getElementById('quizContainer');
        if (!container || !questions.length) return;
        const old = document.getElementById('wbBar');
        if (old) old.remove();
        const bar = document.createElement('div');
        bar.className = 'wb-bar';
        bar.id = 'wbBar';
        bar.innerHTML = `<strong>🖥️ Present on whiteboard:</strong>
            <button type="button" data-mode="single">▶ One at a time</button>
            <button type="button" data-mode="grid">▦ All on screen</button>`;
        bar.addEventListener('click', e => {
            const b = e.target.closest('button[data-mode]');
            if (b) open(b.dataset.mode);
        });
        container.parentNode.insertBefore(bar, container);
    }

    if (typeof window.displayQuiz === 'function') {
        const original = window.displayQuiz;
        window.displayQuiz = function (qs) {
            questions = Array.isArray(qs) ? qs.slice() : [];
            const result = original.apply(this, arguments);
            addBar();
            return result;
        };
    }

    // ---------- Presenter ----------
    let overlay = null, stage = null, mode = 'single', index = 0, revealed = false, timerId = null, gridRevealed = [];

    function open(m) {
        if (!questions.length) return;
        close();
        mode = m;
        index = 0;
        revealed = false;
        gridRevealed = questions.map(() => false);

        overlay = document.createElement('div');
        overlay.className = 'wb-overlay';
        overlay.setAttribute('role', 'dialog');
        overlay.innerHTML = `
            <div class="wb-top">
                <span class="wb-title">📚 Quiz</span>
                <button type="button" data-act="single">▶ One at a time</button>
                <button type="button" data-act="grid">▦ All on screen</button>
                <select data-act="timer" title="Thinking time before the answer shows (one at a time)">
                    <option value="0">⏱ No timer</option>
                    <option value="10">⏱ 10 s</option>
                    <option value="20">⏱ 20 s</option>
                    <option value="30">⏱ 30 s</option>
                    <option value="60">⏱ 60 s</option>
                </select>
                <button type="button" data-act="revealAll">👁 Reveal all</button>
                <button type="button" data-act="smaller" title="Smaller text">A−</button>
                <button type="button" data-act="bigger" title="Bigger text">A+</button>
                <button type="button" data-act="fullscreen" title="Fullscreen (F)">⛶</button>
                <button type="button" data-act="close" title="Close (Esc)">✕ Close</button>
            </div>
            <div class="wb-stage"></div>`;
        document.body.appendChild(overlay);
        stage = overlay.querySelector('.wb-stage');
        overlay.querySelector('select[data-act="timer"]').value = String(settings.timer);

        overlay.querySelector('.wb-top').addEventListener('click', onToolbar);
        overlay.querySelector('select[data-act="timer"]').addEventListener('change', e => {
            settings.timer = Number(e.target.value) || 0;
            saveSettings();
            if (mode === 'single' && !revealed) renderSingle();
        });
        stage.addEventListener('click', onStageClick);
        document.addEventListener('keydown', onKey);
        window.addEventListener('resize', fitCurrent);

        if (document.documentElement.requestFullscreen && !document.fullscreenElement) {
            document.documentElement.requestFullscreen().catch(() => {});
        }
        render();
    }

    function close() {
        clearTimer();
        if (!overlay) return;
        document.removeEventListener('keydown', onKey);
        window.removeEventListener('resize', fitCurrent);
        overlay.remove();
        overlay = null;
        if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
    }

    function render() {
        clearTimer();
        overlay.querySelectorAll('button[data-act="single"],button[data-act="grid"]').forEach(b =>
            b.classList.toggle('on', b.dataset.act === mode));
        overlay.querySelector('select[data-act="timer"]').style.display = mode === 'single' ? '' : 'none';
        overlay.querySelector('button[data-act="revealAll"]').style.display = mode === 'grid' ? '' : 'none';
        if (mode === 'grid') renderGrid(); else renderSingle();
    }

    // One at a time
    function renderSingle() {
        clearTimer();
        if (index >= questions.length) {
            stage.innerHTML = `<div class="wb-end">
                <h2>That's all ${questions.length}! 🎉</h2>
                <button type="button" data-end="grid">▦ Show all on one screen</button>
                <button type="button" data-end="restart" style="background:#33364d">↺ Start again</button>
            </div>`;
            return;
        }
        const q = questions[index];
        stage.innerHTML = `
            <div class="wb-single"><div class="wb-inner">
                <div class="wb-meta">Question ${index + 1} of ${questions.length}${q.topic ? ' · ' + escapeHtml(q.topic) : ''}</div>
                <div class="wb-q">${q.question}</div>
                <div class="wb-a${revealed ? ' show' : ''}">${q.answer}</div>
            </div></div>
            <div class="wb-hint">${revealed ? 'Tap or press Space for the next question' : 'Tap or press Space to reveal the answer'} · ← back</div>`;
        fit(stage.querySelector('.wb-single'), 140);

        if (!revealed && settings.timer > 0) {
            const bar = document.createElement('div');
            bar.className = 'wb-timer';
            bar.style.width = '100%';
            stage.appendChild(bar);
            bar.animate([{ width: '100%' }, { width: '0%' }], { duration: settings.timer * 1000, easing: 'linear', fill: 'forwards' });
            timerId = setTimeout(() => { timerId = null; if (mode === 'single' && !revealed) next(); }, settings.timer * 1000);
        }
    }

    function next() {
        if (mode !== 'single') return;
        if (index >= questions.length) return;
        if (!revealed) {
            revealed = true;
            clearTimer();
            const a = stage.querySelector('.wb-a');
            if (a) a.classList.add('show');
            const hint = stage.querySelector('.wb-hint');
            if (hint) hint.textContent = 'Tap or press Space for the next question · ← back';
            const bar = stage.querySelector('.wb-timer');
            if (bar) bar.remove();
        } else {
            index++;
            revealed = false;
            renderSingle();
        }
    }

    function back() {
        if (mode !== 'single') return;
        if (revealed && index < questions.length) {
            revealed = false;
        } else if (index > 0) {
            index--;
            revealed = true;
        }
        renderSingle();
    }

    // All on screen
    function gridShape(n, w, h) {
        // Pick the column count that gives cards closest to a comfortable landscape shape
        let best = 1, bestScore = Infinity;
        for (let cols = 1; cols <= Math.min(n, 4); cols++) {
            const rows = Math.ceil(n / cols);
            const ratio = (w / cols) / (h / rows);
            const score = Math.abs(Math.log(ratio / 2.6)) + (cols * rows - n) * 0.05;
            if (score < bestScore) { bestScore = score; best = cols; }
        }
        return best;
    }

    function renderGrid() {
        const cols = gridShape(questions.length, stage.clientWidth || window.innerWidth, stage.clientHeight || window.innerHeight);
        const rows = Math.ceil(questions.length / cols);
        stage.innerHTML = `<div class="wb-grid" style="grid-template-columns:repeat(${cols},minmax(0,1fr));grid-template-rows:repeat(${rows},minmax(0,1fr));">
            ${questions.map((q, i) => `
                <div class="wb-card${gridRevealed[i] ? ' revealed' : ''}" data-i="${i}" style="animation-delay:${i * 0.07}s">
                    <div class="wb-cq"><span class="wb-num">${i + 1}</span><span>${q.question}</span></div>
                    <div class="wb-ca">${q.answer}</div>
                </div>`).join('')}
        </div>`;
        updateRevealAllLabel();
        fitGrid();
    }

    function toggleCard(i) {
        gridRevealed[i] = !gridRevealed[i];
        const card = stage.querySelector(`.wb-card[data-i="${i}"]`);
        if (card) {
            card.style.animation = 'none';
            card.classList.toggle('revealed', gridRevealed[i]);
        }
        updateRevealAllLabel();
    }

    function toggleAll() {
        const show = !gridRevealed.every(Boolean);
        gridRevealed = gridRevealed.map(() => show);
        stage.querySelectorAll('.wb-card').forEach((c, i) => {
            c.style.animation = 'none';
            c.style.animationDelay = '0s';
            c.classList.toggle('revealed', gridRevealed[i]);
        });
        updateRevealAllLabel();
    }

    function updateRevealAllLabel() {
        const b = overlay && overlay.querySelector('button[data-act="revealAll"]');
        if (b) b.textContent = gridRevealed.every(Boolean) ? '🙈 Hide all' : '👁 Reveal all';
    }

    // ---------- Text sizing ----------
    // Finds the largest font size at which the content still fits (answers are always
    // laid out, just hidden, so revealing never makes the text jump or overflow).
    function fits(el) {
        const inner = el.querySelector(':scope > .wb-inner');
        if (inner) {
            const cs = getComputedStyle(el);
            const avail = el.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
            return inner.offsetHeight <= avail + 1 && inner.scrollWidth <= inner.clientWidth + 1;
        }
        return el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1;
    }

    function fit(el, maxPx) {
        if (!el) return;
        let lo = 12, hi = Math.round(maxPx * settings.scale);
        el.style.fontSize = hi + 'px';
        if (fits(el)) return;
        while (hi - lo > 1) {
            const mid = (lo + hi) >> 1;
            el.style.fontSize = mid + 'px';
            if (fits(el)) lo = mid; else hi = mid;
        }
        el.style.fontSize = lo + 'px';
    }

    function fitGrid() {
        // Each card gets the biggest text that fits it, but no card is more than
        // 1.5x the smallest so the board still looks even
        const cards = [...stage.querySelectorAll('.wb-card')];
        if (!cards.length) return;
        const sizes = cards.map(c => { fit(c, 64); return parseFloat(c.style.fontSize); });
        const cap = Math.min(...sizes) * 1.5;
        cards.forEach((c, i) => { if (sizes[i] > cap) c.style.fontSize = Math.floor(cap) + 'px'; });
    }

    function fitCurrent() {
        if (!overlay) return;
        if (mode === 'grid') renderGrid();
        else fit(stage.querySelector('.wb-single'), 140);
    }

    // ---------- Input ----------
    function onToolbar(e) {
        const b = e.target.closest('button[data-act]');
        if (!b) return;
        const act = b.dataset.act;
        if (act === 'close') close();
        else if (act === 'single' || act === 'grid') { mode = act; render(); }
        else if (act === 'revealAll') toggleAll();
        else if (act === 'bigger' || act === 'smaller') {
            settings.scale = Math.min(1.6, Math.max(0.5, settings.scale + (act === 'bigger' ? 0.1 : -0.1)));
            saveSettings();
            fitCurrent();
        } else if (act === 'fullscreen') toggleFullscreen();
    }

    function onStageClick(e) {
        const endBtn = e.target.closest('button[data-end]');
        if (endBtn) {
            if (endBtn.dataset.end === 'grid') { mode = 'grid'; render(); }
            else { index = 0; revealed = false; render(); }
            return;
        }
        if (mode === 'grid') {
            const card = e.target.closest('.wb-card');
            if (card) toggleCard(Number(card.dataset.i));
        } else {
            next();
        }
    }

    function onKey(e) {
        if (!overlay) return;
        const k = e.key;
        if (k === 'Escape') { close(); return; }
        if (e.target && e.target.tagName === 'SELECT') return;
        if (k === ' ' || k === 'ArrowRight' || k === 'Enter' || k === 'PageDown') { e.preventDefault(); next(); }
        else if (k === 'ArrowLeft' || k === 'PageUp') { e.preventDefault(); back(); }
        else if ((k === 'a' || k === 'A') && mode === 'grid') toggleAll();
        else if (k === '+' || k === '=') { settings.scale = Math.min(1.6, settings.scale + 0.1); saveSettings(); fitCurrent(); }
        else if (k === '-' || k === '_') { settings.scale = Math.max(0.5, settings.scale - 0.1); saveSettings(); fitCurrent(); }
        else if (k === 'f' || k === 'F') toggleFullscreen();
        else if (/^[1-9]$/.test(k) && mode === 'grid') { const i = Number(k) - 1; if (i < questions.length) toggleCard(i); }
        else if (k === '0' && mode === 'grid' && questions.length >= 10) toggleCard(9);
    }

    function toggleFullscreen() {
        if (!document.fullscreenElement) {
            if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => {});
        } else if (document.exitFullscreen) {
            document.exitFullscreen().catch(() => {});
        }
        setTimeout(fitCurrent, 300);
    }

    function clearTimer() {
        if (timerId) { clearTimeout(timerId); timerId = null; }
    }

    function escapeHtml(t) {
        return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    // Exit fullscreen via the browser (e.g. Esc) shouldn't leave the layout stale
    document.addEventListener('fullscreenchange', () => setTimeout(fitCurrent, 100));
})();
