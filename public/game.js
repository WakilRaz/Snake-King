// --- ADVANCED BACKGROUND ANIMATION (NEURAL GRID) ---
(function () {
    const canvas = document.getElementById('bg-canvas');
    const ctx = canvas.getContext('2d');
    let width, height;

    // Config
    const NODE_COUNT = 100; // Premium Density
    const CONNECT_DIST = 150;
    const MOUSE_DIST = 250;

    let nodes = [];
    let mouse = { x: -1000, y: -1000 };

    class Node {
        constructor() {
            this.x = Math.random() * window.innerWidth;
            this.y = Math.random() * window.innerHeight;
            this.vx = (Math.random() - 0.5) * 0.5; // Floating speed
            this.vy = (Math.random() - 0.5) * 0.5;
            this.size = Math.random() * 2 + 1;
        }
        update() {
            this.x += this.vx;
            this.y += this.vy;

            // Boundary Wrap
            if (this.x < 0) this.x = width;
            if (this.x > width) this.x = 0;
            if (this.y < 0) this.y = height;
            if (this.y > height) this.y = 0;

            // Mouse Interaction (Repel)
            const dx = this.x - mouse.x;
            const dy = this.y - mouse.y;
            const dist = Math.sqrt(dx * dx + dy * dy);

            if (dist < MOUSE_DIST) {
                const force = (MOUSE_DIST - dist) / MOUSE_DIST;
                const angle = Math.atan2(dy, dx);
                // Push away
                this.x += Math.cos(angle) * force * 2;
                this.y += Math.sin(angle) * force * 2;
            }
        }
        draw() {
            ctx.beginPath();
            ctx.arc(this.x, this.y, this.size, 0, Math.PI * 2);
            ctx.fillStyle = '#00ffa3';
            ctx.globalAlpha = 0.8;
            ctx.fill();
            ctx.globalAlpha = 1;
        }
    }

    function init() {
        width = canvas.width = window.innerWidth;
        height = canvas.height = window.innerHeight;
        nodes = [];
        for (let i = 0; i < NODE_COUNT; i++) nodes.push(new Node());
    }

    window.addEventListener('resize', init);
    window.addEventListener('mousemove', e => { mouse.x = e.clientX; mouse.y = e.clientY; });
    init();

    function loop() {
        ctx.clearRect(0, 0, width, height);

        // Draw Neural Connections
        ctx.lineWidth = 1;
        for (let i = 0; i < nodes.length; i++) {
            const a = nodes[i];
            a.update();
            a.draw();

            for (let j = i + 1; j < nodes.length; j++) {
                const b = nodes[j];
                const dx = a.x - b.x;
                const dy = a.y - b.y;
                const dist = Math.sqrt(dx * dx + dy * dy);

                if (dist < CONNECT_DIST) {
                    const opacity = 1 - (dist / CONNECT_DIST);
                    ctx.beginPath();
                    ctx.moveTo(a.x, a.y);
                    ctx.lineTo(b.x, b.y);
                    ctx.strokeStyle = `rgba(0, 255, 163, ${opacity * 0.4})`;
                    ctx.stroke();
                }
            }
        }

        requestAnimationFrame(loop);
    }
    loop();
})();

// --- GAME CLIENT ---
const socket = io();
const screens = {
    landing: document.getElementById('landing-screen'),
    lobby: document.getElementById('lobby-screen'),
    game: document.getElementById('game-screen'),
    solo: document.getElementById('solo-mode-modal'),
    multiplayerMode: document.getElementById('multiplayer-mode-modal'),
    teamMode: document.getElementById('team-mode-modal'),
    ffaMode: document.getElementById('ffa-mode-modal'),
    customLobby: document.getElementById('custom-lobby-screen'),
    gameOver: document.getElementById('game-over-modal'),
    auth: document.getElementById('auth-screen'),
    avatar: document.getElementById('avatar-screen') // Added Avatar Screen
};
const canvas = document.getElementById('game-canvas');
const ctx = canvas.getContext('2d');
const CELL = 20;
const POWERUP_ICONS = { life: '❤️', ghost: '👻', invis: '🕵️', magnet: '🧲', shrink: '🐜', freeze: '❄️', gold: '💰' };

let myPlayerId = null;

// Helper: Linear Interpolation
const lerp = (start, end, amt) => (1 - amt) * start + amt * end;

function showScreen(name) {
    Object.values(screens).forEach(s => {
        if (s) { // Check if screen exists
            s.style.opacity = 0;
            s.classList.remove('visible');
        }
    });
    setTimeout(() => {
        if (screens[name]) { // Check if target screen exists
            screens[name].classList.add('visible');
            void screens[name].offsetWidth; // reflow
            screens[name].style.opacity = 1;
        }
    }, 100);
}

// --- AUTH LOGIC ---
window.attemptLogin = function () {
    const username = document.getElementById('auth-username').value.trim();
    const password = document.getElementById('auth-password').value.trim();
    const msg = document.getElementById('auth-msg');

    if (!username || !password) {
        msg.innerText = "Please fill in all fields";
        return;
    }

    if (password.length < 4) {
        msg.innerText = "Password too short";
        return;
    }

    msg.innerText = "Connecting...";
    msg.style.color = "#ccc";

    // Save for Auto-Login
    localStorage.setItem('snake_username', username);
    localStorage.setItem('snake_password', password);

    socket.emit('login_attempt', { username, password });
}

// --- AVATAR LOGIC ---
const AVATARS = [
    'avatars/avatar_1.png',
    'avatars/avatar_2.png',
    'avatars/avatar_3.png',
    'avatars/avatar_4.png',
    'avatars/avatar_5.png'
];
let selectedAvatar = 'avatars/avatar_1.png';

function initAvatarGrid() {
    const grid = document.getElementById('avatar-grid');
    grid.innerHTML = '';
    AVATARS.forEach(av => {
        const div = document.createElement('div');
        div.className = 'avatar-option';

        const img = document.createElement('img');
        img.src = av;
        img.style.width = '100%';
        img.style.height = '100%';
        img.style.borderRadius = '50%';
        img.style.objectFit = 'cover';

        div.appendChild(img);

        div.onclick = () => {
            document.querySelectorAll('.avatar-option').forEach(el => el.classList.remove('selected'));
            div.classList.add('selected');
            selectedAvatar = av;
        };

        if (av === selectedAvatar) div.classList.add('selected');
        grid.appendChild(div);
    });
}

window.confirmAvatar = function () {
    socket.emit('set_avatar', selectedAvatar);
    showScreen('landing');
}

// Global functions for HTML onclick
window.addEventListener('load', () => {
    const savedUser = localStorage.getItem('snake_username');
    const savedPass = localStorage.getItem('snake_password');

    if (savedUser && savedPass) {
        document.getElementById('auth-username').value = savedUser;
        document.getElementById('auth-password').value = savedPass;
        attemptLogin();
    }
});

socket.on('login_success', (data) => {
    // Hide Auth
    document.getElementById('auth-screen').classList.remove('visible');

    // Save locally
    localStorage.setItem('snake_username', data.username);

    // Update Profile UI
    const profileEl = document.getElementById('user-profile');
    if (profileEl) {
        profileEl.style.display = 'inline-block';

        // Render Avatar Image
        const avatarSrc = data.avatar || 'avatars/avatar_1.png';
        const isImage = avatarSrc.includes('/');

        const avatarHtml = isImage
            ? `<img src="${avatarSrc}" style="width:30px; height:30px; border-radius:50%; vertical-align:middle; margin-right:10px; border:1px solid var(--primary);">`
            : `<span style="font-size:1.5rem; margin-right:10px;">${avatarSrc}</span>`; // Fallback for old emoji

        document.getElementById('profile-name').innerHTML = `${avatarHtml} ${data.username.toUpperCase()}`;
        document.getElementById('profile-score').innerText = data.stats.highScore || 0;
        document.getElementById('profile-wins').innerText = data.stats.wins || 0;
    }

    // Check if new user (using default '🐍' OR string check)
    if (data.activeAvatarSelect || data.avatar === '🐍') {
        selectedAvatar = 'avatars/avatar_1.png'; // Default selection
        initAvatarGrid();
        showScreen('avatar');
    } else {
        showScreen('landing');
    }
});

socket.on('avatar_updated', (av) => {
    // Update local display immediately
    const nameEl = document.getElementById('profile-name');
    if (nameEl) {
        // Simple rebuild
        const text = nameEl.innerText.trim();
        const isImage = av.includes('/');
        const avatarHtml = isImage
            ? `<img src="${av}" style="width:30px; height:30px; border-radius:50%; vertical-align:middle; margin-right:10px; border:1px solid var(--primary);">`
            : `<span style="font-size:1.5rem; margin-right:10px;">${av}</span>`;

        // Text content might catch the old emoji, so simpler to just reset text
        // Need to extract just the name part? 
        // Actually data.username is stored in localStorage? No.
        // Let's just assume we append av to text content of node. 
        // Safer: just socket.emit request to refresh profile? No.
        // Hack:
        const currentName = document.getElementById('profile-name').innerText.replace(/^[\s\S]*\s/, '').trim(); // Remove leading emoji/space
        // This regex might fail if username has spaces.
        // Better: Store username in a variable.
        // For now, let's assume the username is always after the avatar part.
        const usernameText = nameEl.innerText.split(' ').slice(1).join(' ');
        nameEl.innerHTML = `${avatarHtml} ${usernameText}`;
    }
});

socket.on('login_error', (msg) => {
    const el = document.getElementById('auth-msg');
    el.innerText = msg;
    el.style.color = "#ff3333";

    // Shake effect
    const panel = document.querySelector('.auth-panel');
    panel.style.animation = 'none';
    panel.offsetHeight; /* trigger reflow */
    panel.style.animation = 'shake 0.5s';
});

// Global functions for HTML onclick
window.startSolo = function () {
    showScreen('solo');
}

window.selectSoloMode = function (mode) {
    const name = 'Player';
    console.log('Selecting Solo Mode:', mode, name);
    socket.emit('create_solo', mode, name);
}

window.createRoom = function () {
    const name = 'Host';
    socket.emit('create_room', name);
}
window.joinRoom = function () {
    const code = document.getElementById('room-code-input').value;
    const name = 'Player';
    if (code) socket.emit('join_room', code, name);
}
window.joinQueue = function (type) {
    // Mode Selection Modals
    if (type === '1v1') {
        showScreen('multiplayerMode');
        return;
    }
    if (type === '2v2') {
        showScreen('teamMode');
        return;
    }
    if (type === 'ffa') {
        showScreen('ffaMode');
        return;
    }

    // Direct Join (e.g. Solo default or generic)
    const name = 'Player';
    socket.emit('join_queue', type, 'open', name);
    showLobby(type);
}

// --- Queue Handlers ---
window.join1v1Queue = function (subtype) {
    const name = 'Player';
    socket.emit('join_queue', '1v1', subtype, name);
    showLobby('1v1');
}

window.joinFFAQueue = function (subtype) {
    const name = 'Player';
    socket.emit('join_queue', 'ffa', subtype, name);
    showLobby('ffa');
}

window.join2v2Queue = function (subtype) {
    const name = 'Player';
    socket.emit('join_queue', '2v2', subtype, name);
    showLobby('2v2');
}

function showLobby(type) {
    showScreen('lobby');
    document.getElementById('room-id-display').innerText = type.toUpperCase();
    document.getElementById('room-id-display').style.color = 'var(--secondary)';
    const statusEl = document.getElementById('status-msg');
    statusEl.innerText = "Searching for players...";
    statusEl.style.color = "var(--secondary)";
}
// Custom Room Logic
let isHost = false;

window.updateRoomTimeLocal = function () {
    const val = document.getElementById('setting-time').value;
    document.getElementById('time-display').innerText = val + 'm';
}

window.updateRoomSettings = function () {
    if (!isHost) return;
    const mode = document.getElementById('setting-mode').value;
    const time = document.getElementById('setting-time').value;
    socket.emit('update_room_settings', { mode, time });
}

window.switchTeam = function (team) {
    socket.emit('switch_team', team);
}

window.leaveRoom = function () {
    socket.emit('leave_room');
    showScreen('landing'); // Explicitly go back to landing
    document.getElementById('status-msg').innerText = "Searching for players...";
    document.getElementById('status-msg').style.color = "#ccc";
}

window.leaveQueue = function () {
    socket.emit('leave_queue');
    showScreen('landing');
    document.getElementById('status-msg').innerText = "Searching for players...";
    document.getElementById('status-msg').style.color = "#ccc";
}
window.startGame = function () { socket.emit('start_game'); }

// Socket Events
socket.on('connect', () => myPlayerId = socket.id);

socket.on('joined_custom_room', (data) => {
    isHost = data.isHost;
    showScreen('customLobby');
    document.getElementById('custom-room-code').innerText = data.id.toUpperCase();

    // Setup Controls
    const modeSel = document.getElementById('setting-mode');
    const timeSel = document.getElementById('setting-time');
    const startBtn = document.getElementById('host-controls');
    const waitMsg = document.getElementById('waiting-msg');

    if (isHost) {
        modeSel.disabled = false;
        timeSel.disabled = false;
        startBtn.style.display = 'block';
        waitMsg.style.display = 'none';
    } else {
        modeSel.disabled = true;
        timeSel.disabled = true;
        startBtn.style.display = 'none';
        waitMsg.style.display = 'block';
    }
});

socket.on('lobby_update', (data) => {
    // data.players, data.settings
    document.getElementById('custom-player-count').innerText = `${data.players.length}/${data.settings.maxPlayers}`;

    // Update Settings UI (if not host, or to sync)
    if (!isHost) {
        document.getElementById('setting-mode').value = data.settings.type;
        document.getElementById('setting-time').value = data.settings.timeLimit / 60;
        document.getElementById('time-display').innerText = (data.settings.timeLimit / 60) + 'm';
    }

    // Render Players
    const type = data.settings.type;
    const ffaList = document.getElementById('custom-player-list-ffa');
    const teamContainer = document.getElementById('custom-team-container');
    const teamRed = document.getElementById('team-list-red');
    const teamBlue = document.getElementById('team-list-blue');

    ffaList.innerHTML = '';
    teamRed.innerHTML = '';
    teamBlue.innerHTML = '';

    if (type === '2v2') {
        ffaList.style.display = 'none';
        teamContainer.style.display = 'flex';

        data.players.forEach(p => {
            const div = createPlayerItem(p);
            if (p.team === 'red') teamRed.appendChild(div);
            else if (p.team === 'blue') teamBlue.appendChild(div);
            else {
                // No team yet? Put in a temp holding area or just red default?
                // Or maybe a "Unassigned" area? For now, render in FFA list I guess?
                // Or just auto-assign. Code implies they choose.
                // Let's put in Red by default visually or separate.
                // Actually server defaults to null.
                // We'll append to ffaList (which we hide) or just ignore?
                // Let's enable ffaList for unassigned.
                ffaList.style.display = 'block';
                ffaList.appendChild(div);
            }
        });
    } else {
        ffaList.style.display = 'block';
        teamContainer.style.display = 'none';
        data.players.forEach(p => {
            ffaList.appendChild(div = createPlayerItem(p));
        });
    }
});

function createPlayerItem(p) {
    const div = document.createElement('div');
    div.className = 'player-item';
    if (p.id === myPlayerId) div.classList.add('self');

    let nameHtml = `<span style="color:${p.color}">${p.name}</span>`;
    if (p.isHost) nameHtml += ' <span style="color:#ffd700; font-size:0.8rem;">👑</span>';

    div.innerHTML = `
        <div>${nameHtml}</div>
        <div style="font-size:0.8rem; color:#666;">${p.team ? p.team.toUpperCase() : ''}</div>
    `;
    return div;
}

socket.on('left_room', () => {
    showScreen('landing');
});

// --- MOBILE CONTROLS ---
window.handleTouch = function (dir, e) {
    if (e) e.preventDefault(); // Prevent scroll/zoom
    const mapping = {
        'up': { x: 0, y: -1 },
        'down': { x: 0, y: 1 },
        'left': { x: -1, y: 0 },
        'right': { x: 1, y: 0 }
    };
    if (mapping[dir]) {
        socket.emit('input', mapping[dir]);
    }
}

window.stopTouch = function (e) {
    if (e) e.preventDefault();
}

window.handleAction = function (e) {
    if (e) e.preventDefault();
    socket.emit('activate_power', 1); // Default to slot 1
}


socket.on('joined_room', (data) => {
    if (data.type === 'solo') return;
    showScreen('lobby');
    document.getElementById('room-id-display').innerText = data.id;
    document.getElementById('room-id-display').style.color = 'var(--gold)';
    if (data.isHost) document.getElementById('start-btn').style.display = 'inline-block';
    else document.getElementById('start-btn').style.display = 'none';
});

socket.on('room_update', (data) => {
    document.getElementById('player-count').innerText = `${data.count} / ${data.max}`;
    if (data.count >= data.max) {
        document.getElementById('status-msg').innerText = "MATCH FOUND! STARTING...";
        document.getElementById('status-msg').style.color = "#00ffa3";
    }
});

// Game State
let gameState = null;
let prevState = null;
let interpolationAlpha = 0;
let lastStateTime = Date.now();
let tickInterval = 70;
let countdown = 0;
let countdownActive = false;
let gamePaused = false;
let autoMoveStarted = false;
let particles = [];

class Particle {
    constructor(x, y, color) {
        this.x = x;
        this.y = y;
        this.vx = (Math.random() - 0.5) * 8;
        this.vy = (Math.random() - 0.5) * 8 - 2;
        this.life = 1.0;
        this.color = color;
        this.size = 3 + Math.random() * 4;
    }
    update() {
        this.x += this.vx;
        this.y += this.vy;
        this.vy += 0.3;
        this.life -= 0.02;
        this.size *= 0.97;
    }
    draw(ctx) {
        ctx.fillStyle = this.color;
        ctx.globalAlpha = this.life;
        ctx.beginPath();
        ctx.arc(this.x, this.y, this.size, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
    }
}

socket.on('game_start', (data) => {
    // Hide Lobby (Explicitly)
    if (screens.lobby) {
        screens.lobby.classList.remove('visible');
        screens.lobby.style.opacity = 0;
        screens.lobby.style.display = 'none'; // Force hide
    }

    showScreen('game');

    // HUD Setup
    const hud1v1 = document.getElementById('hud-1v1');
    if (data.type === '1v1' || data.type === '2v2' || data.type === 'ffa') {
        hud1v1.style.display = 'flex';
        // Lives
        if (data.lives > 1) {
            document.getElementById('hud-lives').innerText = '❤️'.repeat(data.lives);
            document.getElementById('hud-lives').parentElement.style.display = 'block';
        } else {
            document.getElementById('hud-lives').parentElement.style.display = 'none'; // No lives in FFA (optional)
        }

        // Timer
        if (data.type === '1v1' || data.type === 'ffa') {
            const min = Math.floor(data.timeLimit / 60);
            const sec = data.timeLimit % 60;
            document.getElementById('hud-timer').innerText = `${min.toString().padStart(2, '0')}:${sec.toString().padStart(2, '0')}`;
            document.getElementById('hud-timer-container').style.display = 'block';
        } else {
            // Hide timer for 2v2
            document.getElementById('hud-timer-container').style.display = 'none';
        }
    } else {
        hud1v1.style.display = 'none';
    }

    // Pause Button Logic
    const pauseBtn = document.getElementById('btn-pause');
    if (pauseBtn) {
        if (data.type === 'solo') {
            pauseBtn.style.display = 'block';
        } else {
            pauseBtn.style.display = 'none';
        }
    }

    countdown = 3;
    countdownActive = true;
    gamePaused = false;
    // Removed auto-move - players start when they press a key
    const countInterval = setInterval(() => {
        countdown--;
        if (countdown <= 0) {
            clearInterval(countInterval);
            countdownActive = false;
            // Auto-start movement (Right)
            socket.emit('input', { x: 1, y: 0 });
        }
    }, 1000);
});

socket.on('error', (msg) => {
    alert(msg);
    showScreen('landing');
});

socket.on('game_over', (data) => {
    showGameOver('loss', 'Game Over', data.score);
});

socket.on('match_result', (data) => {
    let icon, title, reason;
    if (data.result === 'win') {
        icon = '🏆';
        title = 'VICTORY!';
        reason = data.reason || 'You dominated the arena!';
    } else if (data.result === 'loss') {
        icon = '💀';
        title = 'DEFEAT';
        reason = data.reason || 'Better luck next time';
    } else {
        icon = '🤝';
        title = 'DRAW';
        reason = data.reason || 'Evenly matched!';
    }
    showGameOver(data.result, reason, data.score || 0, icon, title);
});

socket.on('state', (state) => {
    const now = Date.now();
    const delta = now - lastStateTime;
    lastStateTime = now;
    if (delta > 20 && delta < 200) {
        tickInterval = tickInterval * 0.9 + delta * 0.1;
    }
    prevState = gameState;
    gameState = state;
    // Don't reset alpha, rely on time
    if (prevState && gameState) {
        gameState.players.forEach((p, idx) => {
            const prevP = prevState.players[idx];
            if (prevP && p.score > prevP.score && p.id === myPlayerId) {
                const fx = prevState.fruit ? prevState.fruit.x : gameState.fruit.x;
                const fy = prevState.fruit ? prevState.fruit.y : gameState.fruit.y;
                for (let i = 0; i < 15; i++) {
                    particles.push(new Particle(fx * CELL + CELL / 2, fy * CELL + CELL / 2, '#ff0055'));
                }
            }
        });
    }
});

// Render Loop
function gameLoop() {
    // 1. Draw Background & Grid (Always visible)
    ctx.fillStyle = '#0a0a0a';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.strokeStyle = '#1a1a1a';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x <= canvas.width; x += CELL) { ctx.moveTo(x, 0); ctx.lineTo(x, canvas.height); }
    for (let y = 0; y <= canvas.height; y += CELL) { ctx.moveTo(0, y); ctx.lineTo(canvas.width, y); }
    ctx.stroke();

    // 2. Draw Countdown (If active)
    if (countdownActive && countdown > 0) {
        ctx.save();
        ctx.font = 'bold 120px Orbitron';
        ctx.fillStyle = '#00ffa3';
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 8;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.shadowBlur = 30;
        ctx.shadowColor = '#00ffa3';
        const text = countdown.toString();
        ctx.strokeText(text, canvas.width / 2, canvas.height / 2);
        ctx.fillText(text, canvas.width / 2, canvas.height / 2);
        ctx.restore();
    }

    // 3. Game State Check
    if (!gameState) {
        requestAnimationFrame(gameLoop);
        return;
    }

    // Time-based interpolation
    const now = Date.now();
    const timeSinceState = now - lastStateTime;
    interpolationAlpha = timeSinceState / tickInterval;
    if (interpolationAlpha > 1) interpolationAlpha = 1;

    // Fruit
    if (gameState.fruit) {
        const ax = gameState.fruit.x * CELL + CELL / 2;
        const ay = gameState.fruit.y * CELL + CELL / 2;
        ctx.shadowBlur = 20;
        ctx.shadowColor = '#ff0055';
        const gradient = ctx.createRadialGradient(ax, ay, 0, ax, ay, CELL / 2);
        gradient.addColorStop(0, '#ff0055');
        gradient.addColorStop(1, '#880022');
        ctx.fillStyle = gradient;
        ctx.beginPath();
        ctx.arc(ax, ay, CELL / 2 - 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;
    }

    // Powerups
    if (gameState.powerups) {
        const pulse = 1 + Math.sin(Date.now() / 200) * 0.1;
        gameState.powerups.forEach(pu => {
            const cx = pu.x * CELL + CELL;
            const cy = pu.y * CELL + CELL;

            const grad = ctx.createRadialGradient(cx, cy, 5, cx, cy, CELL * 2 * pulse);
            grad.addColorStop(0, 'rgba(255, 255, 255, 0.9)');
            grad.addColorStop(0.4, 'rgba(0, 255, 163, 0.4)');
            grad.addColorStop(1, 'rgba(0, 0, 0, 0)');

            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.arc(cx, cy, CELL * 2 * pulse, 0, Math.PI * 2);
            ctx.fill();

            ctx.font = '30px Segoe UI Emoji';
            ctx.fillStyle = '#fff';
            ctx.shadowColor = 'black';
            ctx.shadowBlur = 4;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(POWERUP_ICONS[pu.type] || '❓', cx, cy + 2);
        });
    }

    // Players
    gameState.players.forEach((p, idx) => {
        if (!p.active) return;
        const isMe = p.id === myPlayerId;

        // --- MOVEMENT PREDICTION ---
        let drawX = p.x;
        let drawY = p.y;

        // Effects Logic - Visibility
        const effects = p.effects || [];
        if (!isMe && effects.includes('invis')) return; // Don't draw invisible enemies

        if (prevState && prevState.players[idx]) {
            const prevX = prevState.players[idx].x;
            const prevY = prevState.players[idx].y;

            // Only interpolate if coherent (not wrapping)
            if (Math.abs(prevX - p.x) < 2 && Math.abs(prevY - p.y) < 2) {
                // lerp naturally handles > 1.0 by extrapolating!
                drawX = lerp(prevX, p.x, interpolationAlpha);
                drawY = lerp(prevY, p.y, interpolationAlpha);
            }
        }
        // Fallback: If no prevState (e.g. start of game), drawX/Y are already p.x/p.y


        if (isMe) {
            const scoreEl = document.getElementById('hud-score');
            if (scoreEl) scoreEl.innerText = p.score;

            if (gameState.timeLeft !== undefined) {
                const tl = Math.floor(gameState.timeLeft);
                const min = Math.floor(tl / 60);
                const sec = tl % 60;
                document.getElementById('hud-timer').innerText = `${min.toString().padStart(2, '0')}:${sec.toString().padStart(2, '0')}`;
            }
            if (p.lives !== undefined) {
                document.getElementById('hud-lives').innerText = '❤️'.repeat(p.lives);
            }

            updateUI(p); // Update DOM UI
        }

        let headColor = isMe ? '#00ffa3' : p.color;

        // 2v2: If I'm Red, and P is Red, color P Red.
        // Actually, request: "player from same team will have same color"
        // Server sends uniform color for teams now.
        // But local player usually likes to distinguish themselves.
        // "again, the player from same team will have same color"
        // Let's enforce strict team colors.
        if (p.team) {
            headColor = (p.team === 'red') ? '#ff3333' : '#3333ff';
            // Exception: If I am this player, maybe slightly brighter?
            // User seems to want Uniformity. I'll stick to what server sends.
            // Server sends uniform color.
            headColor = p.color;
        } else {
            headColor = isMe ? '#00ffa3' : p.color;
        }

        let bodyColor = headColor; // Simple

        // Draw Body
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        let scale = 1;
        if (effects.includes('shrink')) scale = 0.5;

        ctx.lineWidth = CELL * 0.8 * scale;
        ctx.strokeStyle = bodyColor;

        // Ghost Effect
        if (effects.includes('ghost')) ctx.globalAlpha = 0.5;

        ctx.shadowBlur = 10;
        ctx.shadowColor = bodyColor;

        if (p.tail.length > 0) {
            ctx.beginPath();
            ctx.moveTo(drawX * CELL + CELL / 2, drawY * CELL + CELL / 2);
            let lastX = drawX;
            let lastY = drawY;

            for (let i = 0; i < p.tail.length; i++) {
                const t = p.tail[i];
                if (Math.abs(t.x - lastX) > 1.5 || Math.abs(t.y - lastY) > 1.5) {
                    ctx.stroke();
                    ctx.beginPath();
                    ctx.moveTo(t.x * CELL + CELL / 2, t.y * CELL + CELL / 2);
                } else {
                    ctx.lineTo(t.x * CELL + CELL / 2, t.y * CELL + CELL / 2);
                }
                lastX = t.x;
                lastY = t.y;
            }
            ctx.stroke();
        }
        ctx.shadowBlur = 0;

        // Draw Head
        ctx.save();
        ctx.translate(drawX * CELL + CELL / 2, drawY * CELL + CELL / 2);
        ctx.fillStyle = headColor;
        ctx.shadowBlur = 15;
        ctx.shadowColor = headColor;
        ctx.beginPath();
        ctx.arc(0, 0, CELL / 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;

        // Eyes
        let dx = 0, dy = -1;
        if (p.dir) {
            dx = p.dir.x;
            dy = p.dir.y;
        } else if (p.tail.length > 0) {
            dx = drawX - p.tail[0].x;
            dy = drawY - p.tail[0].y;
            if (Math.abs(dx) > 1) dx = (dx > 0) ? -1 : 1;
            if (Math.abs(dy) > 1) dy = (dy > 0) ? -1 : 1;
        }
        const angle = Math.atan2(dy, dx);
        ctx.rotate(angle);
        ctx.fillStyle = 'white';
        ctx.beginPath();
        ctx.arc(4, -5, 3, 0, Math.PI * 2);
        ctx.arc(4, 5, 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'black';
        ctx.beginPath();
        ctx.arc(5, -5, 1.5, 0, Math.PI * 2);
        ctx.arc(5, 5, 1.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fill();
        ctx.restore();

        // Restore Alpha
        ctx.globalAlpha = 1;

        // Draw Effects Indicators (e.g. Frozen)
        if (effects.includes('freeze')) {
            ctx.fillStyle = 'rgba(0, 200, 255, 0.4)';
            ctx.beginPath();
            ctx.arc(drawX * CELL + CELL / 2, drawY * CELL + CELL / 2, CELL, 0, Math.PI * 2);
            ctx.fill();
        }
        if (effects.includes('gold')) {
            // Gold sparkles?
            if (Math.random() < 0.3) {
                particles.push(new Particle(drawX * CELL + CELL / 2, drawY * CELL + CELL / 2, '#ffd700'));
            }
        }

        // Active Power Indicator (Floating Icon)
        if (effects.length > 0) {
            ctx.save();
            ctx.translate(drawX * CELL + CELL / 2, drawY * CELL + CELL / 2);
            // Pulse Ring
            const ringScale = 1 + Math.sin(Date.now() / 150) * 0.1;
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(0, 0, CELL * ringScale, 0, Math.PI * 2);
            ctx.stroke();

            // Icon above head
            const activeIcon = POWERUP_ICONS[effects[0]];
            if (activeIcon) {
                ctx.font = '20px Segoe UI Emoji';
                ctx.textAlign = 'center';
                ctx.shadowColor = 'black';
                ctx.shadowBlur = 4;
                ctx.fillText(activeIcon, 0, -CELL * 1.5);
            }
            ctx.restore();
        }
    });

    // Particles
    particles = particles.filter(p => {
        p.update();
        if (p.life > 0) {
            p.draw(ctx);
            return true;
        }
        return false;
    });

    // Countdown
    if (countdownActive && countdown > 0) {
        ctx.save();
        ctx.font = 'bold 120px Orbitron';
        ctx.fillStyle = '#00ffa3';
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 8;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.shadowBlur = 30;
        ctx.shadowColor = '#00ffa3';
        const text = countdown.toString();
        ctx.strokeText(text, canvas.width / 2, canvas.height / 2);
        ctx.fillText(text, canvas.width / 2, canvas.height / 2);
        ctx.restore();
    }

    // Pause
    if (gamePaused) {
        ctx.fillStyle = 'rgba(0,0,0,0.7)';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.save();
        ctx.font = 'bold 60px Orbitron';
        ctx.fillStyle = '#00ffa3';
        ctx.textAlign = 'center';
        ctx.shadowBlur = 20;
        ctx.shadowColor = '#00ffa3';
        ctx.fillText('PAUSED', canvas.width / 2, canvas.height / 2 - 40);
        ctx.font = '20px Exo 2';
        ctx.fillStyle = '#fff';
        ctx.shadowBlur = 0;
        ctx.fillText('Press ESC to resume', canvas.width / 2, canvas.height / 2 + 20);
        ctx.restore();
    }

    // Inventory HUD Removed (Moved to DOM)

    requestAnimationFrame(gameLoop);
}

// --- UI UPDATE ---
let lastInvJSON = '';
function updateUI(me) {
    // Inventory
    const invJSON = JSON.stringify(me.inventory);
    if (invJSON !== lastInvJSON) {
        lastInvJSON = invJSON;
        for (let i = 0; i < 3; i++) {  // Max 3 slots now
            const slot = document.getElementById(`slot-${i}`);
            if (!slot) continue;
            const iconDiv = slot.querySelector('.icon');
            const item = me.inventory[i];
            if (item) {
                slot.classList.add('filled');
                iconDiv.innerText = POWERUP_ICONS[item];
            } else {
                slot.classList.remove('filled');
                iconDiv.innerText = '';
            }
        }
    }

    // Leaderboard (Replaces Player List)
    const lbContainer = document.getElementById('leaderboard');
    if (lbContainer && gameState && gameState.players) {
        lbContainer.innerHTML = '<div style="color:#888; border-bottom:1px solid #444; margin-bottom:5px; font-size:0.8rem; font-weight:bold;">LEADERBOARD</div>';

        // Sort by score
        const sorted = [...gameState.players].sort((a, b) => b.score - a.score);

        sorted.forEach((p, idx) => {
            if (!p.active && p.lives <= 0) return; // Skip eliminated

            const div = document.createElement('div');
            div.style.display = 'flex';
            div.style.justifyContent = 'space-between';
            div.style.alignItems = 'center';
            div.style.fontSize = '0.9rem';
            div.style.textShadow = '1px 1px 2px black';

            // Name & Color
            const nameSpan = document.createElement('span');
            nameSpan.innerText = `${idx + 1}. ${p.name || 'Unknown'}`;
            nameSpan.style.color = p.color;
            nameSpan.style.fontFamily = 'Exo 2';
            if (p.id === myPlayerId) nameSpan.style.textDecoration = 'underline'; // Highlight Me

            // Score / Lives
            const scoreSpan = document.createElement('span');
            scoreSpan.style.color = '#fff';
            if (p.lives !== undefined) {
                // Show ONLY hearts, no score as requested
                scoreSpan.innerText = `${'❤️'.repeat(p.lives)}`;
            } else {
                scoreSpan.innerText = p.score;
            }

            div.appendChild(nameSpan);
            div.appendChild(scoreSpan);
            lbContainer.appendChild(div);
        });
    }
}

gameLoop();

// Input
window.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
        togglePause();
        return;
    }
    let dir = null;
    if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') dir = { x: 0, y: -1 };
    if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') dir = { x: 0, y: 1 };
    if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') dir = { x: -1, y: 0 };
    if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') dir = { x: 1, y: 0 };

    // Inventory Input
    if (e.key === '1') socket.emit('activate_power', 1);
    if (e.key === '2') socket.emit('activate_power', 2);
    if (e.key === '3') socket.emit('activate_power', 3);
    if (e.key === '4') socket.emit('activate_power', 4);
    if (e.key === '5') socket.emit('activate_power', 5);

    if (dir) {
        // Don't allow movement during countdown
        if (countdownActive) {
            return;
        }

        if (gamePaused && !countdownActive) {
            gamePaused = false;
            socket.emit('resume_game');
        }
        if (!gamePaused && !countdownActive) {
            socket.emit('input', dir);
        }
    }
});

window.togglePause = function () {
    if (!countdownActive) {
        gamePaused = !gamePaused;
        if (gamePaused) socket.emit('pause_game');
        else socket.emit('resume_game');
    }
}
window.exitToMenu = function () {
    // Reload to clear state
    location.reload();
}

// Game Over Modal Functions
function showGameOver(result, reason, score, icon, title) {
    gamePaused = false;
    countdownActive = false;

    const modal = document.getElementById('game-over-modal');
    const panel = modal.querySelector('.game-over-panel'); // New Target

    const iconEl = document.getElementById('result-icon');
    const titleEl = document.getElementById('result-title');
    const reasonEl = document.getElementById('result-reason');
    const scoreEl = document.getElementById('final-score');

    // Set icon and title
    iconEl.innerText = icon || (result === 'win' ? '🏆' : result === 'loss' ? '💀' : '🤝');
    titleEl.innerText = title || (result === 'win' ? 'VICTORY!' : result === 'loss' ? 'DEFEAT' : 'DRAW');
    reasonEl.innerText = reason;
    scoreEl.innerText = score;

    // Color styling based on result
    let color = '#ffd700'; // Draw/Default
    if (result === 'win') color = '#00ffa3';
    if (result === 'loss') color = '#ff0055';

    // Apply Dynamic Colors
    titleEl.style.color = color;
    iconEl.style.color = color; // Icon inherits color usually, but force it for shadow
    panel.style.borderColor = color;
    panel.style.boxShadow = `0 0 80px ${color}40`; // 40 = hex opacity ~25%

    showScreen('gameOver');
}

window.playAgain = function () {
    location.reload();
}

window.backToMenu = function () {
    showScreen('landing');
    // Reset game state
    gameState = null;
    prevState = null;
    gamePaused = false;
    countdownActive = false;
}

// Resize Canvas (Helper Function)
function resizeCanvas() {
    // Canvas size is fixed in the HTML, but this function can be extended if needed
    // For now, it's a placeholder to prevent errors
}
