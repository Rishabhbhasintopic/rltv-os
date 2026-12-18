// RLTV add-on for Jellyfin Media Player 1.12.0. Use the player's own forms,
// credentials, sign-in and search. Never put text in a URL, log or local store.
(() => {
    if (window.rltvKeyboard) return;
    window.rltvKeyboard = true;
    const setup = () => document.getElementById('connect-form');
    const shown = node => node && node.getClientRects().length && !node.disabled;
    const isField = el => el instanceof HTMLInputElement && !el.readOnly &&
        ['password','text','email','url'].includes(el.type) && shown(el);
    const enter = e => e.key === 'Enter' || e.keyCode === 13;
    function consume(e) {
        e.stopImmediatePropagation();
        e.preventDefault();
    }
    let editor;
    function open(field) {
        const host = field.id === 'address' && setup();
        const title = host ? 'Server address' : field.type === 'password' ? 'Password' :
            field.labels && field.labels[0] && field.labels[0].textContent.trim() || 'Username';
        const overlay = document.createElement('div');
        overlay.style.cssText = 'position:fixed;inset:0;top:0;bottom:0;right:0;left:0;z-index:2147483646;background:#030817dc;display:grid;place-items:center';
        const shadow = overlay.attachShadow({mode:'closed'});
        shadow.innerHTML = '<style>' +
            '*{box-sizing:border-box}main{width:80vw;padding:2.2vw 2.8vw;color:#eff8ff;background:linear-gradient(135deg,#122640,#111525 65%,#211b42);border:1px solid #6483ae80;border-radius:2vw;box-shadow:0 2vh 8vh #0007;font:1.6vw sans-serif;text-align:left}' +
            'header{color:#73daff;font-size:1.5vw;display:flex;justify-content:space-between}output{display:block;background:#080f20;border:1px solid #5875a2;border-radius:.65vw;padding:.9vw 1vw;font-size:2vw;height:4.5vw;margin:1vw 0;overflow:hidden;white-space:pre}' +
            'section{display:flex;gap:.55vw;margin-top:.55vw}b{flex:1;display:grid;place-items:center;height:4.3vw;background:#24354e;border-radius:.65vw;font-weight:500}' +
            '.done{background:#4256bf}.focus{background:linear-gradient(110deg,#9dceff,#55edff);color:#07142d;box-shadow:0 0 0 .18vw white;font-weight:bold}</style>' +
            '<main><header><span></span><span>Jellyfin &nbsp; / &nbsp; RLTV</span></header><output></output><div></div></main>';
        shadow.querySelector('header span').textContent = title;
        document.body.appendChild(overlay);
        const keys = shadow.querySelector('div');
        const preview = shadow.querySelector('output');
        let text = Array.from(field.value), row = 0, col = 0, shift = false, symbols = false, rows;
        const draw = () => {
            const letters = symbols ? ['!@#$%^&*()','_+-=[]{}|\\',';:"\'<>?,./','~`€£₹'] :
                ['qwertyuiop','asdfghjkl-', 'zxcvbnm_@/'];
            rows = ['1234567890', ...letters.map(s => shift ? s.toUpperCase() : s)].map(s => Array.from(s));
            rows.push(['.', ':', shift ? 'abc' : 'ABC', symbols ? 'Letters' : '#+=', 'Space', 'Delete']);
            rows.push(['Cancel', 'Clear', host ? 'Connect' : 'Done']);
            keys.textContent = '';
            rows.forEach((line, r) => {
                const section = document.createElement('section');
                line.forEach((name, c) => {
                    const cell = document.createElement('b');
                    cell.textContent = name;
                    if (r === rows.length-1 && c === 2) cell.className = 'done';
                    cell.onclick = () => { row = r; col = c; pick(); };
                    section.appendChild(cell);
                });
                keys.appendChild(section);
            });
            highlight();
        };
        const highlight = () => {
            col = Math.min(col, rows[row].length-1);
            const old = keys.querySelector('.focus');
            if (old) old.classList.remove('focus');
            keys.children[row].children[col].classList.add('focus');
            preview.textContent = (field.type === 'password' ? '•'.repeat(text.length) : text.join('')) + '▏';
            preview.scrollLeft = preview.scrollWidth;
        };
        function close(commit) {
            overlay.remove();
            editor = null;
            if (!field.isConnected) return;
            field.focus();
            if (!commit) return;
            let value = text.join('');
            text.length = 0;
            if (host) {
                value = value.trim().replace(/\/web(?:\/index\.html)?\/?$/i, '');
                if (/^[\w.-]+$/.test(value)) value += ':8096';
            }
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(field, value);
            field.dispatchEvent(new Event('input',{bubbles:true}));
            field.dispatchEvent(new Event('change',{bubbles:true}));
            const form = field.form;
            if (host && value) document.getElementById('connect-button').click();
            else if (form) {
                const next = Array.from(form.elements).slice(Array.from(form.elements).indexOf(field)+1)
                    .find(el => isField(el) || (shown(el) && el.type === 'submit'));
                if (next) next.focus();
            }
        }
        function pick() {
            const key = rows[row][col];
            switch (key) {
            case 'Cancel': return close(false);
            case 'Connect': case 'Done': return close(true);
            case 'ABC': case 'abc': shift = !shift; return draw();
            case '#+=': case 'Letters': symbols = !symbols; return draw();
            case 'Delete': text.pop(); break;
            case 'Clear': text.length = 0; break;
            case 'Space': text.push(' '); break;
            default: text.push(key);
            }
            highlight();
        }
        editor = e => {
            consume(e);
            if (!field.isConnected) return close(false);
            if (enter(e)) { if (!e.repeat) pick(); return; }
            if (e.key === 'Escape') return close(false);
            if (e.key === 'Backspace') text.pop();
            else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                const next = (row + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length;
                col = Math.floor((col + .5) * rows[next].length / rows[row].length);
                row = next;
            } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                col = (col + (e.key === 'ArrowRight' ? 1 : -1) + rows[row].length) % rows[row].length;
            } else if (e.key && e.key.length === 1 && !e.ctrlKey && !e.altKey) text.push(e.key);
            highlight();
        };
        draw();
    }
    window.addEventListener('keydown', e => {
        if (editor) return editor(e);
        const current = document.activeElement;
        if (setup()) {
            const dismiss = document.getElementById('connect-fail-button');
            const address = document.getElementById('address');
            const connect = document.getElementById('connect-button');
            if (shown(dismiss)) {
                if (enter(e) || e.key === 'Backspace' || e.key === 'Escape') {
                    consume(e);
                    dismiss.click();
                    connect.disabled = false;
                    address.focus();
                }
                return;
            }
            if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                consume(e);
                (e.key === 'ArrowUp' ? address : connect).focus();
                return;
            }
        }
        if (enter(e) && isField(current) && !current.closest('.searchPage, #searchPage') &&
            !/search/i.test(current.id + ' ' + current.className)) {
            consume(e);
            if (!e.repeat) open(current);
        }
    },true);
})();
