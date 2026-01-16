// YouTube Music Together - Popup Script

document.addEventListener('DOMContentLoaded', async () => {
    // Elements
    const mainView = document.getElementById('main-view');
    const roomView = document.getElementById('room-view');
    const warningMessage = document.getElementById('warning-message');
    const statusIndicator = document.getElementById('status-indicator');

    const createRoomBtn = document.getElementById('create-room-btn');
    const joinRoomBtn = document.getElementById('join-room-btn');
    const leaveRoomBtn = document.getElementById('leave-room-btn');
    const copyCodeBtn = document.getElementById('copy-code-btn');
    const roomCodeInput = document.getElementById('room-code-input');
    const currentRoomCode = document.getElementById('current-room-code');
    const participantsList = document.getElementById('participants-list');
    const participantCount = document.getElementById('participant-count');

    // Check if YouTube Music is open
    async function checkYouTubeMusic() {
        const tabs = await chrome.tabs.query({ url: 'https://music.youtube.com/*' });
        return tabs.length > 0;
    }

    // Update UI based on room status
    async function updateUI() {
        const isYTMOpen = await checkYouTubeMusic();

        if (!isYTMOpen) {
            mainView.classList.add('hidden');
            roomView.classList.add('hidden');
            warningMessage.classList.remove('hidden');
            return;
        }

        warningMessage.classList.add('hidden');

        // Get room status from background
        chrome.runtime.sendMessage({ action: 'get-room-status' }, (response) => {
            if (response && response.isInRoom) {
                // In a room
                mainView.classList.add('hidden');
                roomView.classList.remove('hidden');
                currentRoomCode.textContent = response.roomCode || '------';
                updateParticipants(response.participants || []);

                if (response.isConnected) {
                    statusIndicator.classList.add('connected');
                    statusIndicator.querySelector('.status-text').textContent = 'Connecté';
                }
            } else {
                // Not in a room
                mainView.classList.remove('hidden');
                roomView.classList.add('hidden');

                if (response && response.isConnected) {
                    statusIndicator.classList.add('connected');
                    statusIndicator.querySelector('.status-text').textContent = 'En ligne';
                } else {
                    statusIndicator.classList.remove('connected');
                    statusIndicator.querySelector('.status-text').textContent = 'Déconnecté';
                }
            }
        });
    }

    // Update participants list
    function updateParticipants(participants) {
        participantsList.innerHTML = '';
        participantCount.textContent = `(${participants.length})`;

        participants.forEach((participant, index) => {
            const li = document.createElement('li');
            li.innerHTML = `
        <div class="participant-avatar">👤</div>
        <span class="participant-name">Utilisateur ${index + 1}</span>
        ${participant.isHost ? '<span class="participant-badge">Host</span>' : ''}
      `;
            participantsList.appendChild(li);
        });

        if (participants.length === 0) {
            const li = document.createElement('li');
            li.innerHTML = '<span class="participant-name" style="color: var(--text-muted);">Aucun participant</span>';
            participantsList.appendChild(li);
        }
    }

    // Show toast notification
    function showToast(message, type = 'success') {
        const existing = document.querySelector('.toast');
        if (existing) existing.remove();

        const toast = document.createElement('div');
        toast.className = `toast ${type}`;
        toast.textContent = message;
        document.body.appendChild(toast);

        setTimeout(() => toast.classList.add('show'), 10);
        setTimeout(() => {
            toast.classList.remove('show');
            setTimeout(() => toast.remove(), 300);
        }, 3000);
    }

    // Set button loading state
    function setLoading(button, loading) {
        if (loading) {
            button.classList.add('loading');
            button.disabled = true;
        } else {
            button.classList.remove('loading');
            button.disabled = false;
        }
    }

    // Create room
    createRoomBtn.addEventListener('click', async () => {
        setLoading(createRoomBtn, true);

        chrome.runtime.sendMessage({ action: 'create-room' }, (response) => {
            setLoading(createRoomBtn, false);

            if (response && response.success) {
                showToast('Room créée!');
                updateUI();
            } else {
                showToast(response?.error || 'Erreur lors de la création', 'error');
            }
        });
    });

    // Join room
    joinRoomBtn.addEventListener('click', async () => {
        const roomCode = roomCodeInput.value.trim().toUpperCase();

        if (!roomCode || roomCode.length < 4) {
            showToast('Entre un code valide', 'error');
            return;
        }

        setLoading(joinRoomBtn, true);

        chrome.runtime.sendMessage({ action: 'join-room', roomCode }, (response) => {
            setLoading(joinRoomBtn, false);

            if (response && response.success) {
                showToast('Connecté à la room!');
                roomCodeInput.value = '';
                updateUI();
            } else {
                showToast(response?.error || 'Room introuvable', 'error');
            }
        });
    });

    // Leave room
    leaveRoomBtn.addEventListener('click', () => {
        chrome.runtime.sendMessage({ action: 'leave-room' }, () => {
            showToast('Déconnecté');
            updateUI();
        });
    });

    // Copy room code
    copyCodeBtn.addEventListener('click', () => {
        const code = currentRoomCode.textContent;
        navigator.clipboard.writeText(code).then(() => {
            showToast('Code copié!');
            copyCodeBtn.textContent = '✓';
            setTimeout(() => copyCodeBtn.textContent = '📋', 1500);
        });
    });

    // Enter key to join
    roomCodeInput.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') {
            joinRoomBtn.click();
        }
    });

    // Auto-uppercase input
    roomCodeInput.addEventListener('input', (e) => {
        e.target.value = e.target.value.toUpperCase();
    });

    // Initial UI update
    updateUI();

    // Refresh UI periodically
    setInterval(updateUI, 2000);
});
