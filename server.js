const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, 'public')));

// --- MongoDB Setup ---
// USER PROVIDED URI
// USER PROVIDED URI - Secured
let MONGO_URI = process.env.MONGO_URI;

// Try to load local config if not in production
if (!MONGO_URI) {
    try {
        const config = require('./config');
        MONGO_URI = config.mongoURI;
    } catch (err) {
        // config.js not found (expected in production if using env vars)
        console.log('No local config.js found, checking environment variables...');
    }
}

if (!MONGO_URI) {
    console.error('❌ CRITICAL ERROR: No MongoDB URI found! Set MONGO_URI environment variable.');
}

mongoose.connect(MONGO_URI)
    .then(() => console.log('✅ Connected to MongoDB'))
    .catch(err => console.log('❌ MongoDB Error (Check Connection String):', err.message));

const UserSchema = new mongoose.Schema({
    username: { type: String, unique: true, required: true },
    password: { type: String, required: true },
    stats: {
        highScore: { type: Number, default: 0 },
        gamesPlayed: { type: Number, default: 0 },
        wins: { type: Number, default: 0 }
    },
    avatar: { type: String, default: '🐍' }
});
const User = mongoose.model('User', UserSchema);

// --- Constants ---
const MAP_WIDTH = 40;
const MAP_HEIGHT = 30;
const TICK_RATE = 70; // ms (Faster, ~14 moves/sec)
const POWERUPS = ['life', 'ghost', 'invis', 'magnet', 'shrink', 'freeze', 'gold'];

// --- State ---
const rooms = new Map(); // Map<roomId, Room>
const queues = {
    'ffa': [], // Socket IDs waiting for FFA
    '2v2': [], // Socket IDs waiting for 2v2
    '1v1': [],
    'solo': []
};

// --- Helpers ---
function generateRoomId() {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    let result = '';
    for (let i = 0; i < 4; i++) result += chars.charAt(Math.floor(Math.random() * chars.length));
    return result;
}

function getRandomColor() {
    const letters = '0123456789ABCDEF';
    let color = '#';
    for (let i = 0; i < 6; i++) color += letters[Math.floor(Math.random() * 16)];
    return color;
}

// --- Classes ---
class Player {
    constructor(id, socket, name) {
        this.id = id;
        this.socket = socket;
        this.name = name || `Player ${id.substr(0, 4)}`;
        this.x = 0;
        this.y = 0;
        this.dir = { x: 0, y: 0 };
        this.nextDir = { x: 0, y: 0 };
        this.tail = [];
        this.score = 0;
        this.color = getRandomColor();
        this.alive = true;
        this.team = null; // 'red', 'blue', or null for FFA
        this.inventory = []; // Max 3
        this.activeEffects = {}; // { type: endTime }
    }

    reset(w, h) {
        this.x = Math.floor(Math.random() * (w - 2)) + 1;
        this.y = Math.floor(Math.random() * (h - 2)) + 1;
        this.tail = [];
        this.score = 0;
        this.nextDir = { x: 0, y: 0 };
        this.alive = true;
    }
}

class PowerUp {
    constructor(type) {
        this.id = Math.random().toString(36).substr(2, 9);
        this.x = Math.floor(Math.random() * MAP_WIDTH);
        this.y = Math.floor(Math.random() * MAP_HEIGHT);
        this.type = type;
        this.spawnTime = Date.now();
    }
}

class Room {
    constructor(id, type, maxPlayers, subtype = 'open') {
        this.id = id;
        this.type = type; // 'public', 'private', 'ffa', '2v2', 'solo', '1v1'
        this.subtype = subtype; // 'open', 'closed', 'random'
        this.maxPlayers = maxPlayers;
        this.players = new Map(); // Map<input_socket_id, Player>
        this.fruit = { x: 10, y: 10 };
        this.powerups = []; // Array of PowerUp
        this.status = 'waiting'; // 'playing'
        this.paused = false;

        // 2v2 Specifics - Note: Team inventories removed, now personal inventory for all modes

        // 1v1 Specifics
        this.startTime = 0;
        this.startTime = 0;
        this.hostId = null; // Track Host
        this.timeLimit = (type === '1v1' || type === 'ffa') ? 180 : 180; // Default 3 min

        // Lives Configuration
        if (type === 'solo') {
            this.maxLives = 1; // Solo: 1 life only
        } else {
            this.maxLives = 3; // All multiplayer modes: 3 lives
        }
    }

    // Broadcasts full lobby state to all players in the room
    broadcastLobby() {
        if (this.status !== 'waiting') return;

        const playerList = Array.from(this.players.values()).map(p => ({
            id: p.id,
            name: p.name,
            team: p.team,
            isHost: p.id === this.hostId,
            color: p.color
        }));

        io.to(this.id).emit('lobby_update', {
            roomId: this.id,
            players: playerList,
            settings: {
                type: this.type,
                timeLimit: this.timeLimit, // in seconds
                maxPlayers: this.maxPlayers
            },
            isHost: false // Client will check their ID against list
        });
    }

    addPlayer(socket, name) {
        if (this.players.size >= this.maxPlayers && this.status === 'playing') return false;

        const p = new Player(socket.id, socket, name);
        p.reset(MAP_WIDTH, MAP_HEIGHT);
        p.lives = this.maxLives;

        // First player is Host
        if (this.players.size === 0) {
            this.hostId = socket.id;
        }

        // Team Logic
        if (this.type === '2v2') {
            // Auto-balance if direct join, but for custom lobby we let them choose.
            // If we are "playing", we auto-assign. If waiting, default to no team or auto.
            // Let's default to null for custom lobby so they pick.
            if (this.status === 'playing') {
                const reds = Array.from(this.players.values()).filter(p => p.team === 'red').length;
                const blues = Array.from(this.players.values()).filter(p => p.team === 'blue').length;
                p.team = (reds <= blues) ? 'red' : 'blue';
            }
        } else if (this.type === '1v1') {
            const p1 = Array.from(this.players.values())[0];
            if (p1) {
                p.color = '#ff3333'; // P2 is Red
                p1.color = '#3333ff'; // P1 becomes Blue
            } else {
                p.color = '#3333ff'; // First player Blue
            }
        }

        this.players.set(socket.id, p);
        socket.join(this.id);

        if (this.type === 'private' || this.publicType === 'private') {
            // Send full lobby update
            this.broadcastLobby();
        } else {
            // Notify lobby (Legacy for matchmaking)
            io.to(this.id).emit('room_update', {
                id: this.id,
                count: this.players.size,
                max: this.maxPlayers,
                status: this.status
            });
        }
        return true;
    }

    removePlayer(id) {
        // If 1v1 and playing, other player wins immediately
        const leavingPlayer = this.players.get(id);
        if (this.type === '1v1' && this.status === 'playing' && leavingPlayer) {
            this.players.forEach(p => {
                if (p.id !== id) {
                    io.to(p.socket.id).emit('match_result', { result: 'win', reason: 'Opponent Disconnected' });
                }
            });
            this.status = 'destroyed';
            rooms.delete(this.id);
            return;
        }

        this.players.delete(id);

        // Host Migration
        if (id === this.hostId && this.players.size > 0) {
            this.hostId = this.players.keys().next().value;
        }

        if (this.players.size === 0) {
            rooms.delete(this.id);
            this.status = 'destroyed';
        } else {
            if (this.type === 'private') {
                this.broadcastLobby();
            } else {
                io.to(this.id).emit('room_update', {
                    id: this.id,
                    count: this.players.size,
                    max: this.maxPlayers,
                    status: this.status
                });
            }
        }
    }

    start() {
        this.status = 'playing';
        this.startTime = Date.now() + 3000; // 3 second countdown delay

        // Auto-assign teams for 2v2 if needed (Matchmaking)
        if (this.type === '2v2') {
            const players = Array.from(this.players.values());
            let redCount = players.filter(p => p.team === 'red').length;
            let blueCount = players.filter(p => p.team === 'blue').length;

            players.forEach(p => {
                if (!p.team) {
                    // Assign to smaller team
                    if (redCount <= blueCount) {
                        p.team = 'red';
                        redCount++;
                    } else {
                        p.team = 'blue';
                        blueCount++;
                    }
                }
                // Enforce Colors
                if (p.team === 'red') p.color = '#ff3333';
                else if (p.team === 'blue') p.color = '#3333ff';
            });
        }

        this.spawnFruit();
        this.players.forEach(p => {
            p.reset(MAP_WIDTH, MAP_HEIGHT);
            p.lives = this.maxLives; // Use configured maxLives
        });
        io.to(this.id).emit('game_start', { type: this.type, timeLimit: this.timeLimit, lives: this.maxLives });
        this.loop();
    }

    loop() {
        if (this.status === 'destroyed') return;

        // Timer Logic for 1v1 and FFA (only if playing)
        let timeLeft = 0;
        if (this.status === 'playing' && (this.type === '1v1' || this.type === 'ffa')) {
            if (!this.startTime || Date.now() >= this.startTime) {
                const start = this.startTime || Date.now();
                const elapsed = (Date.now() - start) / 1000;
                timeLeft = Math.max(0, this.timeLimit - elapsed);

                if (timeLeft <= 0) {
                    this.endMatchTimeLimit();
                    return;
                }
            }
        }

        // Countdown Check
        const isWaiting = (this.startTime && Date.now() < this.startTime);

        if (!this.paused && !isWaiting) {
            this.tick(timeLeft);
        } else if (isWaiting) {
            // Just broadcast partial state (static) so client sees snakes
            this.broadcastState(timeLeft);
        }

        // Calculate Speed based on Max Score (Standardize or Dynamic)
        let maxScore = 0;
        for (const p of this.players.values()) {
            if (p.score > maxScore) maxScore = p.score;
        }
        const delay = Math.max(40, 70 - (maxScore / 10) * 2);

        setTimeout(() => this.loop(), delay);
    }

    broadcastState(timeLeft) {
        const activePlayers = Array.from(this.players.values());
        const state = {
            players: activePlayers.map(p => ({
                id: p.id,
                name: p.name,
                x: p.x,
                y: p.y,
                tail: p.tail,
                color: p.color,
                score: p.score,
                active: p.alive,
                team: p.team,
                dir: p.dir,
                lives: p.lives,
                inventory: p.inventory,
                effects: Object.keys(p.activeEffects)
            })),
            fruit: this.fruit,
            powerups: this.powerups,
            timeLeft: timeLeft
        };
        io.to(this.id).emit('state', state);
    }

    endMatchTimeLimit() {
        // Find winner by score
        let winner = null;
        let maxScore = -1;
        let draw = false;

        this.players.forEach(p => {
            if (p.score > maxScore) {
                maxScore = p.score;
                winner = p;
                draw = false;
            } else if (p.score === maxScore) {
                draw = true;
            }
        });

        if (draw) {
            io.to(this.id).emit('match_result', { result: 'draw', reason: 'Time Limit Reached' });
        } else {
            this.players.forEach(p => {
                if (p === winner) io.to(p.socket.id).emit('match_result', { result: 'win', reason: 'Time Limit - High Score' });
                else io.to(p.socket.id).emit('match_result', { result: 'loss', reason: 'Time Limit - Lower Score' });
            });
        }
        this.status = 'destroyed';
        rooms.delete(this.id);
    }

    spawnFruit() {
        this.fruit = {
            x: Math.floor(Math.random() * MAP_WIDTH),
            y: Math.floor(Math.random() * MAP_HEIGHT)
        };
        // Chance to spawn powerup
        if (Math.random() < 0.2 && this.powerups.length < 5) {
            let pool = [...POWERUPS];
            // Remove 'life' from Solo
            if (this.type === 'solo') {
                pool = pool.filter(p => p !== 'life');
            }
            const type = pool[Math.floor(Math.random() * pool.length)];
            this.powerups.push(new PowerUp(type));
        }
    }

    tick(timeLeft) {
        if (this.status !== 'playing' || this.paused) return;

        const playerList = Array.from(this.players.values());
        const now = Date.now();

        // Expire Powerups
        this.powerups = this.powerups.filter(p => now - p.spawnTime < 5000);

        // Update Position
        playerList.forEach(p => {
            if (!p.alive) return;

            // Expire Effects
            for (const effect in p.activeEffects) {
                if (p.activeEffects[effect] <= now) delete p.activeEffects[effect];
            }

            // Freeze Logic: Slow movement if frozen
            if (p.activeEffects['frozen'] && p.activeEffects['frozen'] > now) {
                if (Math.random() < 0.5) return; // 50% speed
            }

            // Dir Update
            if ((p.dir.x !== 0 || p.dir.y !== 0) || (p.nextDir.x !== 0 || p.nextDir.y !== 0)) {
                p.dir = p.nextDir;
            }
            if (p.dir.x === 0 && p.dir.y === 0) return;

            // Tail
            if (p.tail.length > 0) {
                p.tail.pop();
                p.tail.unshift({ x: p.x, y: p.y });
            }

            // Move
            p.x += p.dir.x;
            p.y += p.dir.y;

            // Border Logic
            // Respect subtype for ALL modes (including 1v1)
            if (this.subtype === 'closed') {
                if (p.x < 0 || p.x >= MAP_WIDTH || p.y < 0 || p.y >= MAP_HEIGHT) {
                    this.handleDeath(p);
                }
            } else if (this.subtype === 'random') {
                if (p.x < 0 || p.x >= MAP_WIDTH || p.y < 0 || p.y >= MAP_HEIGHT) {
                    // Respawn at Random Edge (pacman-ish random exit)
                    const edge = Math.floor(Math.random() * 4);
                    if (edge === 0) { p.x = Math.floor(Math.random() * MAP_WIDTH); p.y = 0; p.dir = { x: 0, y: 1 }; }
                    else if (edge === 1) { p.x = Math.floor(Math.random() * MAP_WIDTH); p.y = MAP_HEIGHT - 1; p.dir = { x: 0, y: -1 }; }
                    else if (edge === 2) { p.x = 0; p.y = Math.floor(Math.random() * MAP_HEIGHT); p.dir = { x: 1, y: 0 }; }
                    else { p.x = MAP_WIDTH - 1; p.y = Math.floor(Math.random() * MAP_HEIGHT); p.dir = { x: -1, y: 0 }; }
                    p.nextDir = p.dir;
                }
            } else {
                // Default: OPEN (Wrap)
                if (p.x < 0) p.x = MAP_WIDTH - 1;
                else if (p.x >= MAP_WIDTH) p.x = 0;
                else if (p.y < 0) p.y = MAP_HEIGHT - 1;
                else if (p.y >= MAP_HEIGHT) p.y = 0;
            }

            // Self Collision - skip if ghost
            if (!p.activeEffects['ghost']) {
                for (const t of p.tail) {
                    if (p.x === t.x && p.y === t.y) {
                        this.handleDeath(p);
                    }
                }
            }
        });

        // Interactions
        playerList.forEach(p => {
            if (!p.alive) return;
            if (!this.players.has(p.id)) return; // Removed

            // Powerup Collision (2x2) - All modes use personal inventory now
            this.powerups = this.powerups.filter(pu => {
                if (p.x >= pu.x && p.x <= pu.x + 1 && p.y >= pu.y && p.y <= pu.y + 1) {
                    // Personal Inventory for ALL modes - Max 3
                    if (p.inventory.length >= 3) p.inventory.shift();
                    p.inventory.push(pu.type);
                    return false;
                }
                return true;
            });

            // Eat Fruit
            let eatRange = 0;
            if (p.activeEffects['magnet']) eatRange = 3;

            if (Math.abs(p.x - this.fruit.x) <= eatRange && Math.abs(p.y - this.fruit.y) <= eatRange) {
                let multiplier = 1;
                if (p.activeEffects['gold']) multiplier = 2;

                p.score += 10 * multiplier;
                p.fruitsEaten = (p.fruitsEaten || 0) + 1;

                if (p.fruitsEaten % 3 === 0) {
                    if (p.tail.length === 0) p.tail.push({ x: p.x, y: p.y });
                    else p.tail.push(p.tail[p.tail.length - 1]);
                }

                this.spawnFruit();
            }

            // Hit Others
            playerList.forEach(other => {
                if (p === other) return;
                if (!other.alive) return; // Can't hit dead people
                if (p.activeEffects['ghost']) return;

                // Friendly Fire Protection (2v2)
                if (this.type === '2v2' && p.team && p.team === other.team) return;

                for (const t of other.tail) {
                    if (p.x === t.x && p.y === t.y) {
                        this.handleDeath(p);
                        return; // Stop processing, only p dies
                    }
                }
                // Head on Head
                if (p.x === other.x && p.y === other.y) {
                    // Both die or determine logic
                    // If 1v1, both lose life? Or random? Or both bounce?
                    // Let's say both lose life
                    this.handleDeath(p);
                    this.handleDeath(other);
                }
            });
        });

        // Broadcast State
        this.broadcastState(timeLeft);
    }

    handleDeath(p) {
        // Auto-use Life Inventory Item
        const lifeIdx = p.inventory.indexOf('life');
        if (lifeIdx !== -1) {
            p.inventory.splice(lifeIdx, 1);
            return;
        }

        if (this.type === '1v1') {
            p.lives -= 1;
            p.score = Math.max(0, p.score - 50); // Penalty
            p.tail = []; // Reset size
            p.x = Math.floor(Math.random() * (MAP_WIDTH - 2)) + 1;
            p.y = Math.floor(Math.random() * (MAP_HEIGHT - 2)) + 1;
            // Brief invulnerability? We can implement that later.

            if (p.lives <= 0) {
                // Eliminate
                p.alive = false;
                // Declare Winner
                const winner = Array.from(this.players.values()).find(pl => pl.id !== p.id);
                if (winner) {
                    io.to(winner.socket.id).emit('match_result', { result: 'win', reason: 'Opponent Eliminated' });
                    io.to(p.socket.id).emit('match_result', { result: 'loss', reason: 'You Died' });

                    // UPDATE STATS: 1v1 WINNER
                    if (winner && winner.socket.userId) {
                        User.findByIdAndUpdate(winner.socket.userId, {
                            $inc: { 'stats.gamesPlayed': 1, 'stats.wins': 1 }
                        }).exec();
                    }
                    // UPDATE STATS: 1v1 LOSER
                    if (p.socket.userId) {
                        User.findByIdAndUpdate(p.socket.userId, {
                            $inc: { 'stats.gamesPlayed': 1 }
                        }).exec();
                    }
                }
                this.status = 'destroyed';
                rooms.delete(this.id);
            }
        } else if (this.type === '2v2') {
            p.lives -= 1;
            p.score = Math.max(0, p.score - 50);
            p.tail = [];

            if (p.lives <= 0) {
                p.alive = false;
                // Verify Team Status
                const teamMembers = Array.from(this.players.values()).filter(m => m.team === p.team);
                const teamAlive = teamMembers.some(m => m.alive);

                if (!teamAlive) {
                    // Team Lost - End Game
                    const winners = Array.from(this.players.values()).filter(m => m.team !== p.team);
                    winners.forEach(w => io.to(w.socket.id).emit('match_result', { result: 'win', reason: 'Enemy Team Eliminated' }));
                    teamMembers.forEach(l => io.to(l.socket.id).emit('match_result', { result: 'loss', reason: 'Team Eliminated' }));

                    this.status = 'destroyed';
                    rooms.delete(this.id);
                    return;
                } else {
                    // Just this player is out
                    io.to(p.socket.id).emit('error', 'YOU DIED! Spectating teammate...');
                }
            } else {
                // Respawn
                p.x = Math.floor(Math.random() * (MAP_WIDTH - 2)) + 1;
                p.y = Math.floor(Math.random() * (MAP_HEIGHT - 2)) + 1;
                // Clear personal state
                p.activeEffects = {};
            }
        } else if (this.type === 'solo') {
            io.to(p.socket.id).emit('game_over', { score: p.score });

            // UPDATE STATS: Solo
            if (p.socket.userId) {
                User.findByIdAndUpdate(p.socket.userId, {
                    $inc: { 'stats.gamesPlayed': 1 },
                    $max: { 'stats.highScore': p.score } // Only update if higher
                }).exec();
            }

            this.removePlayer(p.id);
        } else {
            // FFA Respawn logic - Death penalty but respawn
            p.score = Math.max(0, p.score - 30); // Score penalty
            p.tail = []; // Reset tail
            p.inventory = []; // Clear inventory
            p.activeEffects = {}; // Clear effects
            // Immediate respawn at new location
            p.x = Math.floor(Math.random() * (MAP_WIDTH - 2)) + 1;
            p.y = Math.floor(Math.random() * (MAP_HEIGHT - 2)) + 1;
            p.alive = true; // Keep alive for FFA
        }
    }
}

// --- Logic ---

io.on('connection', (socket) => {
    // --- Auth Logic ---
    socket.on('login_attempt', async ({ username, password }) => {
        try {
            console.log(`Auth attempt for: ${username}`);
            // 1. Check if user exists
            let user = await User.findOne({ username });

            if (!user) {
                // REGISTER NEW USER
                const hashedPassword = await bcrypt.hash(password, 10);
                user = new User({
                    username,
                    password: hashedPassword
                });
                await user.save();
                console.log(`New user registered: ${username}`);
            } else {
                // LOGIN EXISTING
                const valid = await bcrypt.compare(password, user.password);
                if (!valid) {
                    socket.emit('login_error', 'Invalid Password');
                    return;
                }
            }

            // Success
            socket.userId = user._id; // Attach to socket
            socket.username = user.username;

            socket.emit('login_success', {
                username: user.username,
                stats: user.stats,
                avatar: user.avatar
            });

        } catch (err) {
            console.error(err);
            socket.emit('login_error', 'Server error');
        }
    });

    socket.on('set_avatar', async (avatarChar) => {
        if (!socket.userId) return;
        try {
            await User.findByIdAndUpdate(socket.userId, { avatar: avatarChar });
            // Update local session if needed, or just confirm
            socket.emit('avatar_updated', avatarChar);
        } catch (e) { console.error(e); }
    });
    let currentRoomId = null;

    socket.on('create_room', (name) => {
        if (currentRoomId && rooms.has(currentRoomId)) return;
        currentRoomId = null;

        const id = generateRoomId();
        const room = new Room(id, 'private', 10); // Max 10 for custom
        // Default settings
        room.type = 'ffa'; // Internal type starts as FFA
        room.publicType = 'private'; // Marker that this is a custom lobby room
        rooms.set(id, room);

        room.addPlayer(socket, name);
        currentRoomId = id;

        // Send specific joined event for custom lobby
        socket.emit('joined_custom_room', { id, isHost: true });
    });

    socket.on('update_room_settings', (settings) => {
        if (!currentRoomId) return;
        const room = rooms.get(currentRoomId);
        if (!room || room.hostId !== socket.id) return; // Only host

        if (settings.mode) {
            room.type = settings.mode; // 'ffa' or '2v2'
        }
        if (settings.time) {
            room.timeLimit = parseInt(settings.time) * 60;
        }

        room.broadcastLobby();
    });

    socket.on('switch_team', (team) => {
        if (!currentRoomId) return;
        const room = rooms.get(currentRoomId);
        if (!room || room.type !== '2v2') return;

        const p = room.players.get(socket.id);
        if (p) {
            p.team = team; // 'red' or 'blue'
            p.color = (team === 'red') ? '#ff3333' : '#3333ff';
            room.broadcastLobby();
        }
    });

    socket.on('leave_room', () => {
        if (!currentRoomId) return;
        const room = rooms.get(currentRoomId);
        if (room) {
            room.removePlayer(socket.id);
            socket.leave(room.id);
            currentRoomId = null;
            socket.emit('left_room');
        }
    });

    socket.on('create_solo', (mode = 'open', name) => {
        // Self-heal: If I think I'm in a room, but it doesn't exist (e.g. game over deleted it), clear it.
        if (currentRoomId && rooms.has(currentRoomId)) return;
        currentRoomId = null;

        const id = generateRoomId();
        const room = new Room(id, 'solo', 1, mode);
        rooms.set(id, room);

        room.addPlayer(socket, name);
        currentRoomId = id;

        room.start();

        // Force synchronous update
        socket.emit('joined_room', { id, type: 'solo', isHost: true });
        socket.emit('game_start', { type: 'solo' });
    });

    socket.on('join_room', (code, name) => {
        if (currentRoomId && rooms.has(currentRoomId)) return;
        currentRoomId = null;

        const room = rooms.get(code.toUpperCase());
        if (room && room.addPlayer(socket, name)) {
            currentRoomId = room.id;

            if (room.publicType === 'private' || room.maxPlayers === 10) {
                socket.emit('joined_custom_room', { id: room.id, isHost: (room.hostId === socket.id) });
            } else {
                socket.emit('joined_room', { id: room.id, type: room.type, isHost: (room.hostId === socket.id) });
            }
        } else {
            socket.emit('error', 'Room not found or full');
        }
    });

    // queues was previously defined here, causing a scope bug. 
    // It is now using the global queues object defined at the top of the file.

    socket.on('join_queue', (type, subtype = 'open', name) => { // 'ffa', '2v2', '1v1', 'solo'
        if (currentRoomId) return;

        // Dynamic Queue Key
        // For ffa/solo, we might ignore subtype or default to open, but let's support it if needed.
        // For 1v1 and 2v2, subtype is critical.
        let queueKey = type;
        if (type === '1v1' || type === '2v2' || type === 'ffa') {
            queueKey = `${type}_${subtype}`;
        }

        if (!queues[queueKey]) queues[queueKey] = [];
        const q = queues[queueKey];

        q.push({ socket, name }); // Store obj
        socket.emit('queue_joined', type);

        // Check if full
        let REQUIRED = 5;
        if (type === '2v2') REQUIRED = 4;
        if (type === '1v1') REQUIRED = 2;
        if (type === 'solo') REQUIRED = 1;
        if (type === 'ffa') REQUIRED = 2; // Lowered for testing

        // Filter disconnected
        // Actually simplified: Iterate and valid. 
        if (q.length >= REQUIRED) {
            const players = q.splice(0, REQUIRED);
            const id = generateRoomId();
            // Pass subtype to room
            const room = new Room(id, type, REQUIRED, subtype);
            rooms.set(id, room);

            players.forEach(pObj => {
                room.addPlayer(pObj.socket, pObj.name);
                pObj.socket.emit('joined_room', { id, type, isHost: false });
            });

            // Give sockets a moment to join the room properly before starting
            setTimeout(() => {
                room.start();
            }, 500);
        }
    });

    socket.on('leave_queue', () => {
        // Remove from all queues
        for (const k in queues) {
            const idx = queues[k].findIndex(i => i.socket.id === socket.id);
            if (idx !== -1) {
                queues[k].splice(idx, 1);
                console.log(`Player ${socket.id} left queue: ${k}`);
            }
        }
    });

    socket.on('start_game', () => {
        if (!currentRoomId) return;
        const room = rooms.get(currentRoomId);
        if (room && room.status === 'waiting') {
            room.start();
        }
    });

    socket.on('pause_game', () => {
        if (!currentRoomId) return;
        const room = rooms.get(currentRoomId);
        if (room && room.status === 'playing') {
            room.paused = true;
        }
    });

    socket.on('resume_game', () => {
        if (!currentRoomId) return;
        const room = rooms.get(currentRoomId);
        if (room && room.status === 'playing') {
            room.paused = false;
        }
    });

    socket.on('input', (dir) => {
        // Find player's room
        rooms.forEach(r => {
            const p = r.players.get(socket.id);
            if (p) {
                if (dir.x !== 0 && p.dir.x !== 0 && dir.x !== p.dir.x) return;
                if (dir.y !== 0 && p.dir.y !== 0 && dir.y !== p.dir.y) return;
                if (dir.x === -p.dir.x && dir.y === -p.dir.y && p.tail.length > 0) return;
                p.nextDir = dir;
            }
        });
    });

    socket.on('activate_power', (slot) => {
        // Slot 1, 2, 3... 5 (0-indexed logic)
        rooms.forEach(r => {
            const p = r.players.get(socket.id);
            if (p && p.alive) { // Must be alive
                const idx = slot - 1;

                // Inventory Source - Personal inventory for all modes
                let inventory = p.inventory;

                if (idx >= 0 && idx < inventory.length) {
                    const type = inventory[idx];

                    if (type === 'shrink') {
                        // Immediate Effect: Cut Tail
                        p.tail = p.tail.slice(0, 3);
                        p.activeEffects['shrink'] = Date.now() + 5000; // Visual size too
                        inventory.splice(idx, 1);
                    } else if (type === 'freeze') {
                        // Find nearest enemy
                        let closest = null;
                        let minK = 999999;
                        r.players.forEach(other => {
                            if (other.id === p.id || !other.alive) return;
                            if (r.type === '2v2' && other.team === p.team) return; // Don't freeze friends

                            const dist = (p.x - other.x) ** 2 + (p.y - other.y) ** 2;
                            if (dist < minK) { minK = dist; closest = other; }
                        });

                        if (closest) {
                            // Freeze THEM
                            closest.activeEffects['frozen'] = Date.now() + 3000;
                        }
                        inventory.splice(idx, 1);
                    } else if (type !== 'life') {
                        p.activeEffects[type] = Date.now() + (type === 'ghost' || type === 'invis' ? 5000 : 10000);
                        inventory.splice(idx, 1);
                    }
                }
            }
        });
    });

    socket.on('disconnect', () => {
        // Remove from queues
        for (const k in queues) {
            const idx = queues[k].findIndex(i => i.socket.id === socket.id); // Fix: since q now has objects
            if (idx !== -1) queues[k].splice(idx, 1);
        }
        // Remove from rooms
        rooms.forEach(r => {
            if (r.players.has(socket.id)) {
                r.removePlayer(socket.id);
            }
        });
    });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`Snake.io Server running on ${PORT}`);
});
