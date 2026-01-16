// YouTube Music Together - Background Service Worker
// Gère la connexion WebSocket et la communication entre les composants

const SERVER_URL = 'http://localhost:3000';

let socket = null;
let currentRoom = null;
let isHost = false;
let participants = [];

// Connexion au serveur
function connectToServer() {
    return new Promise((resolve, reject) => {
        if (socket && socket.readyState === WebSocket.OPEN) {
            resolve(socket);
            return;
        }

        socket = new WebSocket(SERVER_URL.replace('http', 'ws'));

        socket.onopen = () => {
            console.log('[YTM Together] Connected to server');
            resolve(socket);
        };

        socket.onmessage = (event) => {
            try {
                const message = JSON.parse(event.data);
                handleServerMessage(message);
            } catch (e) {
                console.error('[YTM Together] Failed to parse message:', e);
            }
        };

        socket.onclose = () => {
            console.log('[YTM Together] Disconnected from server');
            socket = null;
            currentRoom = null;
            chrome.storage.local.remove(['currentRoom', 'isHost', 'participants']);
        };

        socket.onerror = (error) => {
            console.error('[YTM Together] WebSocket error:', error);
            reject(error);
        };
    });
}

// Envoyer un message au serveur
function sendToServer(type, data = {}) {
    if (socket && socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ type, ...data }));
    } else {
        console.error('[YTM Together] Not connected to server');
    }
}

// Gérer les messages du serveur
function handleServerMessage(message) {
    console.log('[YTM Together] Server message:', message);

    switch (message.type) {
        case 'room-created':
            currentRoom = message.roomCode;
            isHost = true;
            participants = [{ id: message.participantId, isHost: true }];
            saveState();
            break;

        case 'room-joined':
            currentRoom = message.roomCode;
            isHost = false;
            participants = message.participants || [];
            saveState();
            notifyContentScript({ action: 'room-joined', roomCode: currentRoom });

            // Demander une synchronisation initiale
            sendToServer('request-sync', { roomCode: currentRoom });
            break;

        case 'participant-joined':
            participants = message.participants || [];
            saveState();

            // Si on est l'hôte, envoyer l'état actuel au nouveau participant
            if (isHost) {
                requestPlayerState().then(state => {
                    if (state) {
                        sendToServer('sync-state', {
                            roomCode: currentRoom,
                            ...state,
                            type: 'full-sync'
                        });
                    }
                });
            }
            break;

        case 'participant-left':
            participants = message.participants || [];
            saveState();
            break;

        case 'sync-state':
            // Synchroniser le player avec l'état reçu
            notifyContentScript({
                action: 'sync-command',
                data: message
            });
            break;

        case 'error':
            console.error('[YTM Together] Server error:', message.message);
            break;
    }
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
                sendToServer('create-room');
                // Attendre la réponse du serveur
                const checkRoom = setInterval(() => {
                    if (currentRoom) {
                        clearInterval(checkRoom);
                        sendResponse({ success: true, roomCode: currentRoom });
                        notifyContentScript({ action: 'room-joined', roomCode: currentRoom });
                    }
                }, 100);
                setTimeout(() => clearInterval(checkRoom), 5000);
            }).catch(err => {
                sendResponse({ success: false, error: err.message });
            });
            return true;

        case 'join-room':
            connectToServer().then(() => {
                sendToServer('join-room', { roomCode: message.roomCode });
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
                        sendResponse({ success: false, error: 'Failed to join room' });
                    }
                }, 5000);
            }).catch(err => {
                sendResponse({ success: false, error: err.message });
            });
            return true;

        case 'leave-room':
            if (currentRoom) {
                sendToServer('leave-room', { roomCode: currentRoom });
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
                isConnected: socket && socket.readyState === WebSocket.OPEN
            });
            break;

        case 'player-event':
            // Événement du player à synchroniser
            if (currentRoom) {
                sendToServer('sync-state', {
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
        // Tenter de reconnecter
        connectToServer().then(() => {
            sendToServer('rejoin-room', { roomCode: result.currentRoom });
        }).catch(() => {
            // Nettoyer si la reconnexion échoue
            chrome.storage.local.remove(['currentRoom', 'isHost', 'participants']);
        });
    }
});

console.log('[YTM Together] Background service worker started');
