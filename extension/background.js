// YouTube Music Together - Background Service Worker
// Gère la connexion Socket.io et la communication entre les composants

const SERVER_URL = 'https://youtube-music-together.onrender.com';

let socket = null;
let currentRoom = null;
let isHost = false;
let participants = [];

// Charger Socket.io client
importScripts('https://cdn.socket.io/4.7.2/socket.io.min.js');

// Connexion au serveur
function connectToServer() {
    return new Promise((resolve, reject) => {
        if (socket && socket.connected) {
            resolve(socket);
            return;
        }

        console.log('[YTM Together] Connecting to:', SERVER_URL);

        socket = io(SERVER_URL, {
            transports: ['websocket', 'polling'],
            reconnection: true,
            reconnectionAttempts: 5,
            reconnectionDelay: 1000
        });

        socket.on('connect', () => {
            console.log('[YTM Together] Connected to server');
            resolve(socket);
        });

        socket.on('connect_error', (error) => {
            console.error('[YTM Together] Connection error:', error);
            reject(error);
        });

        socket.on('disconnect', () => {
            console.log('[YTM Together] Disconnected from server');
            currentRoom = null;
            chrome.storage.local.remove(['currentRoom', 'isHost', 'participants']);
        });

        // Écouter les événements du serveur
        socket.on('room-created', (data) => {
            currentRoom = data.roomCode;
            isHost = true;
            participants = [{ id: data.participantId, isHost: true }];
            saveState();
            console.log('[YTM Together] Room created:', data.roomCode);
        });

        socket.on('room-joined', (data) => {
            currentRoom = data.roomCode;
            isHost = false;
            participants = data.participants || [];
            saveState();
            notifyContentScript({ action: 'room-joined', roomCode: currentRoom });
            socket.emit('request-sync', { roomCode: currentRoom });
            console.log('[YTM Together] Joined room:', data.roomCode);
        });

        socket.on('participant-joined', (data) => {
            participants = data.participants || [];
            saveState();

            if (isHost) {
                requestPlayerState().then(state => {
                    if (state) {
                        socket.emit('sync-state', {
                            roomCode: currentRoom,
                            ...state,
                            type: 'full-sync'
                        });
                    }
                });
            }
        });

        socket.on('participant-left', (data) => {
            participants = data.participants || [];
            saveState();
        });

        socket.on('sync-state', (data) => {
            console.log('[YTM Together] Sync received:', data.type);
            notifyContentScript({
                action: 'sync-command',
                data: data
            });
        });

        socket.on('error', (data) => {
            console.error('[YTM Together] Server error:', data.message);
        });

        // Timeout pour la connexion
        setTimeout(() => {
            if (!socket.connected) {
                reject(new Error('Connection timeout'));
            }
        }, 10000);
    });
}

// Sauvegarder l'état dans le storage
function saveState() {
    chrome.storage.local.set({
        currentRoom,
        isHost,
        participants
    });
}

// Notifier le content script
async function notifyContentScript(message) {
    const tabs = await chrome.tabs.query({ url: 'https://music.youtube.com/*' });
    for (const tab of tabs) {
        try {
            await chrome.tabs.sendMessage(tab.id, message);
        } catch (e) {
            // Tab might not have content script loaded
        }
    }
}

// Demander l'état du player au content script
async function requestPlayerState() {
    const tabs = await chrome.tabs.query({ url: 'https://music.youtube.com/*', active: true });
    if (tabs.length === 0) {
        const allTabs = await chrome.tabs.query({ url: 'https://music.youtube.com/*' });
        if (allTabs.length > 0) {
            try {
                return await chrome.tabs.sendMessage(allTabs[0].id, { action: 'get-state' });
            } catch (e) {
                return null;
            }
        }
        return null;
    }

    try {
        return await chrome.tabs.sendMessage(tabs[0].id, { action: 'get-state' });
    } catch (e) {
        return null;
    }
}

// Écouter les messages du popup et du content script
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    console.log('[YTM Together] Message received:', message);

    switch (message.action) {
        case 'create-room':
            connectToServer().then(() => {
                socket.emit('create-room');
                // Attendre la réponse du serveur
                const checkRoom = setInterval(() => {
                    if (currentRoom) {
                        clearInterval(checkRoom);
                        sendResponse({ success: true, roomCode: currentRoom });
                        notifyContentScript({ action: 'room-joined', roomCode: currentRoom });
                    }
                }, 100);
                setTimeout(() => {
                    clearInterval(checkRoom);
                    if (!currentRoom) {
                        sendResponse({ success: false, error: 'Timeout creating room' });
                    }
                }, 5000);
            }).catch(err => {
                sendResponse({ success: false, error: err.message || 'Connection failed' });
            });
            return true;

        case 'join-room':
            connectToServer().then(() => {
                socket.emit('join-room', { roomCode: message.roomCode });
                // Attendre la confirmation
                const checkJoin = setInterval(() => {
                    if (currentRoom === message.roomCode) {
                        clearInterval(checkJoin);
                        sendResponse({ success: true });
                    }
                }, 100);
                setTimeout(() => {
                    clearInterval(checkJoin);
                    if (currentRoom !== message.roomCode) {
                        sendResponse({ success: false, error: 'Room not found' });
                    }
                }, 5000);
            }).catch(err => {
                sendResponse({ success: false, error: err.message || 'Connection failed' });
            });
            return true;

        case 'leave-room':
            if (currentRoom && socket) {
                socket.emit('leave-room', { roomCode: currentRoom });
                currentRoom = null;
                isHost = false;
                participants = [];
                chrome.storage.local.remove(['currentRoom', 'isHost', 'participants']);
                notifyContentScript({ action: 'room-left' });
            }
            sendResponse({ success: true });
            break;

        case 'get-room-status':
            sendResponse({
                isInRoom: !!currentRoom,
                roomCode: currentRoom,
                isHost,
                participants,
                isConnected: socket && socket.connected
            });
            break;

        case 'player-event':
            if (currentRoom && socket) {
                socket.emit('sync-state', {
                    roomCode: currentRoom,
                    ...message.data
                });
            }
            break;
    }

    return false;
});

// Restaurer l'état au démarrage
chrome.storage.local.get(['currentRoom', 'isHost'], (result) => {
    if (result.currentRoom) {
        connectToServer().then(() => {
            socket.emit('join-room', { roomCode: result.currentRoom });
        }).catch(() => {
            chrome.storage.local.remove(['currentRoom', 'isHost', 'participants']);
        });
    }
});

console.log('[YTM Together] Background service worker started');
