# YouTube Music Together

Extension Chrome permettant d'écouter YouTube Music de manière synchronisée avec vos amis en temps réel.

## 🎵 Fonctionnalités

- **Créer une Room** : Génère un code unique à partager
- **Rejoindre une Room** : Utilisez le code d'un ami pour le rejoindre
- **Synchronisation en temps réel** :
  - Play/Pause synchronisé
  - Position de lecture (seek) synchronisée
  - Changement de piste synchronisé

## 📁 Structure du projet

```
youtube-music-together/
├── extension/           # Extension Chrome
│   ├── manifest.json    # Configuration de l'extension
│   ├── background.js    # Service worker WebSocket
│   ├── content.js       # Script injecté dans YouTube Music
│   ├── popup.html       # Interface utilisateur
│   ├── popup.css        # Styles
│   ├── popup.js         # Logique du popup
│   └── icons/           # Icônes de l'extension
└── server/              # Serveur de synchronisation
    ├── package.json
    └── server.js        # Serveur WebSocket Node.js
```

## 🚀 Installation

### 1. Lancer le serveur

```bash
cd server
npm install
npm start
```

Le serveur démarre sur `ws://localhost:3000`

### 2. Installer l'extension Chrome

1. Ouvrez Chrome et allez sur `chrome://extensions/`
2. Activez le **Mode développeur** (en haut à droite)
3. Cliquez sur **Charger l'extension non empaquetée**
4. Sélectionnez le dossier `extension/`

### 3. Utiliser l'extension

1. Ouvrez [YouTube Music](https://music.youtube.com)
2. Cliquez sur l'icône de l'extension dans la barre d'outils
3. **Pour créer une room** : Cliquez sur "Créer une Room"
4. **Pour rejoindre** : Entrez le code et cliquez sur "Rejoindre"

## 🔧 Développement

### Prérequis

- Node.js 18+
- Chrome ou un navigateur Chromium

### Mode développement

```bash
# Serveur avec logs détaillés
cd server && npm start
```

### Déploiement du serveur

Le serveur peut être déployé sur :
- [Railway](https://railway.app)
- [Render](https://render.com)
- [Fly.io](https://fly.io)

N'oubliez pas de mettre à jour `SERVER_URL` dans `extension/background.js` avec l'URL de production.

## ⚠️ Limitations connues

- Les utilisateurs sans abonnement YouTube Music Premium peuvent avoir des publicités qui désynchronisent la lecture
- La latence réseau peut causer de légers décalages
- L'extension ne fonctionne que sur `music.youtube.com`

## 📄 Licence

MIT
