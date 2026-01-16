// YouTube Music Together - Content Script
// Injecté dans music.youtube.com pour contrôler le player

(function() {
  'use strict';

  let isInRoom = false;
  let isSyncing = false; // Empêche les boucles infinies lors de la synchronisation
  let lastVideoId = null;
  let syncCheckInterval = null;

  // Obtenir l'élément video
  function getVideoElement() {
    return document.querySelector('video.html5-main-video') || document.querySelector('video');
  }

  // Obtenir l'ID de la vidéo actuelle
  function getCurrentVideoId() {
    const url = new URL(window.location.href);
    return url.searchParams.get('v');
  }

  // Obtenir les informations de la chanson actuelle
  function getCurrentTrackInfo() {
    const titleEl = document.querySelector('.title.ytmusic-player-bar');
    const artistEl = document.querySelector('.byline.ytmusic-player-bar');
    
    return {
      videoId: getCurrentVideoId(),
      title: titleEl?.textContent?.trim() || 'Unknown',
      artist: artistEl?.textContent?.trim() || 'Unknown'
    };
  }

  // Contrôles du player
  const PlayerControls = {
    play() {
      const video = getVideoElement();
      if (video && video.paused) {
        video.play();
      }
    },

    pause() {
      const video = getVideoElement();
      if (video && !video.paused) {
        video.pause();
      }
    },

    seek(time) {
      const video = getVideoElement();
      if (video) {
        video.currentTime = time;
      }
    },

    getCurrentTime() {
      const video = getVideoElement();
      return video ? video.currentTime : 0;
    },

    isPaused() {
      const video = getVideoElement();
      return video ? video.paused : true;
    },

    navigateToVideo(videoId) {
      if (videoId && videoId !== getCurrentVideoId()) {
        window.location.href = `https://music.youtube.com/watch?v=${videoId}`;
      }
    }
  };

  // Écouter les événements du player
  function setupPlayerListeners() {
    const video = getVideoElement();
    if (!video) {
      setTimeout(setupPlayerListeners, 1000);
      return;
    }

    video.addEventListener('play', () => {
      if (!isSyncing && isInRoom) {
        sendToBackground('player-event', {
          type: 'play',
          currentTime: video.currentTime,
          videoId: getCurrentVideoId()
        });
      }
    });

    video.addEventListener('pause', () => {
      if (!isSyncing && isInRoom) {
        sendToBackground('player-event', {
          type: 'pause',
          currentTime: video.currentTime
        });
      }
    });

    video.addEventListener('seeked', () => {
      if (!isSyncing && isInRoom) {
        sendToBackground('player-event', {
          type: 'seek',
          currentTime: video.currentTime
        });
      }
    });

    // Vérifier les changements de piste
    syncCheckInterval = setInterval(() => {
      const currentId = getCurrentVideoId();
      if (currentId && currentId !== lastVideoId) {
        lastVideoId = currentId;
        if (!isSyncing && isInRoom) {
          const trackInfo = getCurrentTrackInfo();
          sendToBackground('player-event', {
            type: 'track-change',
            ...trackInfo
          });
        }
      }
    }, 1000);

    console.log('[YTM Together] Player listeners initialized');
  }

  // Envoyer un message au background script
  function sendToBackground(action, data) {
    chrome.runtime.sendMessage({ action, data });
  }

  // Recevoir les commandes de synchronisation
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    console.log('[YTM Together] Received:', message);

    switch (message.action) {
      case 'room-joined':
        isInRoom = true;
        showNotification('Connecté à la room!');
        break;

      case 'room-left':
        isInRoom = false;
        showNotification('Déconnecté de la room');
        break;

      case 'sync-command':
        handleSyncCommand(message.data);
        break;

      case 'get-state':
        sendResponse({
          isPlaying: !PlayerControls.isPaused(),
          currentTime: PlayerControls.getCurrentTime(),
          ...getCurrentTrackInfo()
        });
        break;

      case 'check-status':
        sendResponse({ 
          isInRoom,
          hasVideo: !!getVideoElement()
        });
        break;
    }

    return true;
  });

  // Gérer les commandes de synchronisation
  function handleSyncCommand(data) {
    isSyncing = true;

    switch (data.type) {
      case 'play':
        if (data.videoId && data.videoId !== getCurrentVideoId()) {
          PlayerControls.navigateToVideo(data.videoId);
        } else {
          PlayerControls.seek(data.currentTime);
          PlayerControls.play();
        }
        break;

      case 'pause':
        PlayerControls.pause();
        if (data.currentTime !== undefined) {
          PlayerControls.seek(data.currentTime);
        }
        break;

      case 'seek':
        PlayerControls.seek(data.currentTime);
        break;

      case 'track-change':
        if (data.videoId) {
          PlayerControls.navigateToVideo(data.videoId);
        }
        break;

      case 'full-sync':
        // Synchronisation complète avec l'état actuel
        if (data.videoId && data.videoId !== getCurrentVideoId()) {
          PlayerControls.navigateToVideo(data.videoId);
        } else {
          PlayerControls.seek(data.currentTime);
          if (data.isPlaying) {
            PlayerControls.play();
          } else {
            PlayerControls.pause();
          }
        }
        break;
    }

    // Réactiver les événements après un délai
    setTimeout(() => {
      isSyncing = false;
    }, 500);
  }

  // Afficher une notification dans la page
  function showNotification(message) {
    const existing = document.getElementById('ytm-together-notification');
    if (existing) existing.remove();

    const notification = document.createElement('div');
    notification.id = 'ytm-together-notification';
    notification.innerHTML = `
      <div style="
        position: fixed;
        bottom: 80px;
        right: 20px;
        background: linear-gradient(135deg, #ff0050, #ff4081);
        color: white;
        padding: 12px 20px;
        border-radius: 8px;
        font-family: 'YouTube Sans', 'Roboto', sans-serif;
        font-size: 14px;
        font-weight: 500;
        z-index: 99999;
        box-shadow: 0 4px 20px rgba(255, 0, 80, 0.4);
        animation: slideIn 0.3s ease-out;
      ">
        🎵 ${message}
      </div>
      <style>
        @keyframes slideIn {
          from { transform: translateX(100%); opacity: 0; }
          to { transform: translateX(0); opacity: 1; }
        }
      </style>
    `;
    document.body.appendChild(notification);

    setTimeout(() => {
      notification.style.animation = 'slideIn 0.3s ease-out reverse';
      setTimeout(() => notification.remove(), 300);
    }, 3000);
  }

  // Initialisation
  function init() {
    console.log('[YTM Together] Content script loaded');
    lastVideoId = getCurrentVideoId();
    
    // Attendre que la page soit complètement chargée
    if (document.readyState === 'complete') {
      setupPlayerListeners();
    } else {
      window.addEventListener('load', setupPlayerListeners);
    }

    // Vérifier si on est déjà dans une room
    chrome.storage.local.get(['currentRoom'], (result) => {
      if (result.currentRoom) {
        isInRoom = true;
        console.log('[YTM Together] Already in room:', result.currentRoom);
      }
    });
  }

  init();
})();
