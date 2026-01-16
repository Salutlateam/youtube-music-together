// YouTube Music Together - Sync Server
// Serveur Socket.io pour la synchronisation en temps réel

const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');

const PORT = process.env.PORT || 3000;

const app = express();
app.use(cors());

// Health check endpoint
app.get('/', (req, res) => {
    res.send('YouTube Music Together Server is running!');
});

app.get('/health', (req, res) => {
    res.json({ status: 'ok', rooms: rooms.size });
});

const httpServer = http.createServer(app);

const io = new Server(httpServer, {
    cors: {
        origin: "*",
        methods: ["GET", "POST"]
    },
    transports: ['websocket', 'polling']
});

// Stockage des rooms
const rooms = new Map();

// Générer un code de room unique
function generateRoomCode() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code;
    do {
        code = '';
        for (let i = 0; i < 6; i++) {
            code += chars.charAt(Math.floor(Math.random() * chars.length));
        }
    } while (rooms.has(code));
    return code;
}

// Obtenir la liste des participants
function getParticipantsList(room) {
    return room.participants.map(p => ({
        id: p.id,
        isHost: p.isHost
    }));
}

// Gérer les connexions Socket.io
io.on('connection', (socket) => {
    console.log('Client connected:', socket.id);

    let currentRoomCode = null;
    let isHost = false;

    // Créer une room
    socket.on('create-room', () => {
        const roomCode = generateRoomCode();

        rooms.set(roomCode, {
            code: roomCode,
            hostId: socket.id,
            participants: [{
                id: socket.id,
                isHost: true
            }],
            currentState: null,
            createdAt: Date.now()
        });

        currentRoomCode = roomCode;
        isHost = true;
        socket.join(roomCode);

        socket.emit('room-created', {
            roomCode,
            participantId: socket.id
        });

        console.log(`Room ${roomCode} created by ${socket.id}`);
    });

    // Rejoindre une room
    socket.on('join-room', ({ roomCode }) => {
        const room = rooms.get(roomCode);

        if (!room) {
            socket.emit('error', { message: 'Room not found' });
            return;
        }

        room.participants.push({
            id: socket.id,
            isHost: false
        });

        currentRoomCode = roomCode;
        socket.join(roomCode);

        // Notifier le nouveau participant
        socket.emit('room-joined', {
            roomCode,
            participantId: socket.id,
            participants: getParticipantsList(room)
        });

        // Notifier les autres
        socket.to(roomCode).emit('participant-joined', {
            participantId: socket.id,
            participants: getParticipantsList(room)
        });

        // Envoyer l'état actuel au nouveau participant
        if (room.currentState) {
            socket.emit('sync-state', {
                ...room.currentState,
                type: 'full-sync'
            });
        }

        console.log(`${socket.id} joined room ${roomCode}`);
    });

    // Quitter une room
    socket.on('leave-room', ({ roomCode }) => {
        leaveRoom(socket, roomCode);
    });

    // Synchroniser l'état
    socket.on('sync-state', (data) => {
        const { roomCode, ...stateData } = data;

        if (!rooms.has(roomCode)) {
            socket.emit('error', { message: 'Room not found' });
            return;
        }

        const room = rooms.get(roomCode);
        room.currentState = stateData;

        // Broadcast aux autres participants
        socket.to(roomCode).emit('sync-state', stateData);

        console.log(`Sync in ${roomCode}:`, stateData.type);
    });

    // Demander une synchronisation
    socket.on('request-sync', ({ roomCode }) => {
        const room = rooms.get(roomCode);
        if (room && room.currentState) {
            socket.emit('sync-state', {
                ...room.currentState,
                type: 'full-sync'
            });
        }
    });

    // Déconnexion
    socket.on('disconnect', () => {
        console.log('Client disconnected:', socket.id);
        if (currentRoomCode) {
            leaveRoom(socket, currentRoomCode);
        }
    });

    // Fonction pour quitter une room
    function leaveRoom(socket, roomCode) {
        const room = rooms.get(roomCode);
        if (!room) return;

        room.participants = room.participants.filter(p => p.id !== socket.id);
        socket.leave(roomCode);

        if (room.participants.length === 0) {
            rooms.delete(roomCode);
            console.log(`Room ${roomCode} deleted (empty)`);
        } else {
            if (room.hostId === socket.id && room.participants.length > 0) {
                room.hostId = room.participants[0].id;
                room.participants[0].isHost = true;
            }

            io.to(roomCode).emit('participant-left', {
                participantId: socket.id,
                participants: getParticipantsList(room)
            });

            console.log(`${socket.id} left room ${roomCode}`);
        }

        currentRoomCode = null;
    }
});

// Nettoyer les rooms inactives
setInterval(() => {
    const now = Date.now();
    const maxAge = 24 * 60 * 60 * 1000;

    for (const [code, room] of rooms) {
        if (now - room.createdAt > maxAge) {
            io.to(code).emit('error', { message: 'Room expired' });
            rooms.delete(code);
            console.log(`Room ${code} expired`);
        }
    }
}, 60 * 60 * 1000);

// Démarrer le serveur
httpServer.listen(PORT, () => {
    console.log(`
╔══════════════════════════════════════════════════════════════╗
║                                                              ║
║   🎵 YouTube Music Together Server (Socket.io)              ║
║                                                              ║
║   Server running on port ${PORT}                              ║
║   Health check: http://localhost:${PORT}/health               ║
║                                                              ║
╚══════════════════════════════════════════════════════════════╝
  `);
});
