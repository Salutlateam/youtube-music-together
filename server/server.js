// YouTube Music Together - Sync Server
// Serveur WebSocket pour la synchronisation en temps réel

const WebSocket = require('ws');
const http = require('http');

const PORT = process.env.PORT || 3000;

// Créer un serveur HTTP simple pour health checks
const httpServer = http.createServer((req, res) => {
    if (req.url === '/health') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'ok', rooms: rooms.size }));
    } else {
        res.writeHead(200, { 'Content-Type': 'text/plain' });
        res.end('YouTube Music Together Server');
    }
});

// Créer le serveur WebSocket
const wss = new WebSocket.Server({ server: httpServer });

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

// Générer un ID de participant
function generateParticipantId() {
    return 'user_' + Math.random().toString(36).substr(2, 9);
}

// Envoyer un message à un client
function sendToClient(ws, type, data = {}) {
    if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type, ...data }));
    }
}

// Broadcast à tous les participants d'une room (sauf l'expéditeur)
function broadcastToRoom(roomCode, type, data, excludeWs = null) {
    const room = rooms.get(roomCode);
    if (!room) return;

    room.participants.forEach((participant) => {
        if (participant.ws !== excludeWs && participant.ws.readyState === WebSocket.OPEN) {
            sendToClient(participant.ws, type, data);
        }
    });
}

// Obtenir la liste des participants (sans le WebSocket)
function getParticipantsList(room) {
    return room.participants.map(p => ({
        id: p.id,
        isHost: p.isHost
    }));
}

// Gérer les connexions WebSocket
wss.on('connection', (ws) => {
    console.log('New client connected');

    let participantId = null;
    let currentRoomCode = null;

    ws.on('message', (data) => {
        try {
            const message = JSON.parse(data.toString());
            console.log('Received:', message.type, message);

            switch (message.type) {
                case 'create-room': {
                    const roomCode = generateRoomCode();
                    participantId = generateParticipantId();

                    rooms.set(roomCode, {
                        code: roomCode,
                        hostId: participantId,
                        participants: [{
                            id: participantId,
                            ws: ws,
                            isHost: true
                        }],
                        currentState: null,
                        createdAt: Date.now()
                    });

                    currentRoomCode = roomCode;

                    sendToClient(ws, 'room-created', {
                        roomCode,
                        participantId
                    });

                    console.log(`Room ${roomCode} created by ${participantId}`);
                    break;
                }

                case 'join-room': {
                    const { roomCode } = message;
                    const room = rooms.get(roomCode);

                    if (!room) {
                        sendToClient(ws, 'error', { message: 'Room not found' });
                        break;
                    }

                    participantId = generateParticipantId();
                    room.participants.push({
                        id: participantId,
                        ws: ws,
                        isHost: false
                    });

                    currentRoomCode = roomCode;

                    // Notifier le nouveau participant
                    sendToClient(ws, 'room-joined', {
                        roomCode,
                        participantId,
                        participants: getParticipantsList(room)
                    });

                    // Notifier les autres participants
                    broadcastToRoom(roomCode, 'participant-joined', {
                        participantId,
                        participants: getParticipantsList(room)
                    }, ws);

                    console.log(`${participantId} joined room ${roomCode}`);
                    break;
                }

                case 'rejoin-room': {
                    const { roomCode } = message;
                    const room = rooms.get(roomCode);

                    if (!room) {
                        sendToClient(ws, 'error', { message: 'Room no longer exists' });
                        break;
                    }

                    participantId = generateParticipantId();
                    room.participants.push({
                        id: participantId,
                        ws: ws,
                        isHost: false
                    });

                    currentRoomCode = roomCode;

                    sendToClient(ws, 'room-joined', {
                        roomCode,
                        participantId,
                        participants: getParticipantsList(room)
                    });

                    broadcastToRoom(roomCode, 'participant-joined', {
                        participantId,
                        participants: getParticipantsList(room)
                    }, ws);

                    console.log(`${participantId} rejoined room ${roomCode}`);
                    break;
                }

                case 'leave-room': {
                    if (currentRoomCode) {
                        leaveRoom(ws, currentRoomCode, participantId);
                    }
                    break;
                }

                case 'sync-state': {
                    // Synchroniser l'état du player avec tous les participants
                    const { roomCode, ...stateData } = message;

                    if (!rooms.has(roomCode)) {
                        sendToClient(ws, 'error', { message: 'Room not found' });
                        break;
                    }

                    const room = rooms.get(roomCode);
                    room.currentState = stateData;

                    // Broadcast aux autres participants
                    broadcastToRoom(roomCode, 'sync-state', stateData, ws);

                    console.log(`Sync state in ${roomCode}:`, stateData.type);
                    break;
                }

                case 'request-sync': {
                    // Demander une synchronisation (pour les nouveaux participants)
                    const { roomCode } = message;
                    const room = rooms.get(roomCode);

                    if (room && room.currentState) {
                        sendToClient(ws, 'sync-state', {
                            ...room.currentState,
                            type: 'full-sync'
                        });
                    }
                    break;
                }
            }
        } catch (err) {
            console.error('Error processing message:', err);
        }
    });

    ws.on('close', () => {
        console.log('Client disconnected');
        if (currentRoomCode && participantId) {
            leaveRoom(ws, currentRoomCode, participantId);
        }
    });

    ws.on('error', (error) => {
        console.error('WebSocket error:', error);
    });
});

// Retirer un participant d'une room
function leaveRoom(ws, roomCode, participantId) {
    const room = rooms.get(roomCode);
    if (!room) return;

    // Retirer le participant
    room.participants = room.participants.filter(p => p.id !== participantId);

    // Si la room est vide, la supprimer
    if (room.participants.length === 0) {
        rooms.delete(roomCode);
        console.log(`Room ${roomCode} deleted (empty)`);
    } else {
        // Si l'hôte part, transférer à un autre participant
        if (room.hostId === participantId && room.participants.length > 0) {
            room.hostId = room.participants[0].id;
            room.participants[0].isHost = true;
        }

        // Notifier les autres participants
        broadcastToRoom(roomCode, 'participant-left', {
            participantId,
            participants: getParticipantsList(room)
        });

        console.log(`${participantId} left room ${roomCode}`);
    }
}

// Nettoyer les rooms inactives (plus de 24h)
setInterval(() => {
    const now = Date.now();
    const maxAge = 24 * 60 * 60 * 1000; // 24 hours

    for (const [code, room] of rooms) {
        if (now - room.createdAt > maxAge) {
            // Notifier les participants
            room.participants.forEach(p => {
                sendToClient(p.ws, 'error', { message: 'Room expired' });
            });
            rooms.delete(code);
            console.log(`Room ${code} expired and deleted`);
        }
    }
}, 60 * 60 * 1000); // Check every hour

// Démarrer le serveur
httpServer.listen(PORT, () => {
    console.log(`
╔══════════════════════════════════════════════════════════════╗
║                                                              ║
║   🎵 YouTube Music Together Server                          ║
║                                                              ║
║   Server running on port ${PORT}                              ║
║   WebSocket: ws://localhost:${PORT}                           ║
║   Health check: http://localhost:${PORT}/health               ║
║                                                              ║
╚══════════════════════════════════════════════════════════════╝
  `);
});
