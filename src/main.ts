import { Game } from './game/game';
import { Hud } from './ui/hud';
import { Lobby } from './ui/lobby';
import { DEFAULT_CONFIG } from './game/config';
import { TouchControls } from './ui/touch';

declare global {
  interface Window {
    /** Test/debug hook used by scripts/e2e.mjs. */
    __f1?: Game;
    __touch?: TouchControls;
  }
}


/** The opening sequence is a presentation overlay; the town is initialized underneath it. */
function setupLivescapeTitle(): void {
  const root = document.getElementById('title-screen');
  if (!root || new URLSearchParams(location.search).has('autostart')) {
    root?.remove();
    return;
  }
  const brand = document.getElementById('intro-brand');
  const credit = document.getElementById('intro-credit');
  const startGate = document.getElementById('intro-start-gate');
  const startButton = document.getElementById('intro-start-button');
  const videoWrap = document.getElementById('intro-video-wrap');
  const video = document.getElementById('intro-video') as HTMLVideoElement | null;
  const skipButton = document.getElementById('intro-skip-button');
  const menu = document.getElementById('title-menu');
  const fill = document.getElementById('title-loading-fill') as HTMLElement | null;
  const copy = document.getElementById('title-loading-copy');
  const music = document.getElementById('livescape-title-audio') as HTMLAudioElement | null;
  if (!brand || !credit || !startGate || !startButton || !videoWrap || !video || !skipButton || !menu || !fill || !copy || !music) return;

  let loadingDone = false;
  let musicDone = false;
  let sunsetShown = false;
  let gameStarted = false;
  let musicAttempted = false;
  let gestureHooksAdded = false;
  let fallbackTimer = 0;
  let autoStartTimer = 0;

  const startGame = (): void => {
    if (gameStarted || !loadingDone || !musicDone || !sunsetShown) return;
    gameStarted = true;
    root.classList.add('leaving');
    window.setTimeout(() => root.remove(), 1700);
  };

  const maybeStartGame = (): void => {
    if (!loadingDone || !musicDone || !sunsetShown || gameStarted || autoStartTimer) return;
    // Let the sunset breathe for a moment after the soundtrack ends.
    autoStartTimer = window.setTimeout(startGame, 4200);
  };

  const showSunset = (): void => {
    if (sunsetShown) return;
    sunsetShown = true;
    videoWrap.classList.remove('active');
    menu.classList.add('active');
    maybeStartGame();
  };

  const finishMusic = (): void => {
    if (musicDone) return;
    musicDone = true;
    if (fallbackTimer) window.clearTimeout(fallbackTimer);
    showSunset();
    maybeStartGame();
  };

  const startFallback = (): void => {
    if (Number.isFinite(music.duration) && music.duration > 0) {
      if (fallbackTimer) window.clearTimeout(fallbackTimer);
      fallbackTimer = window.setTimeout(finishMusic, music.duration * 1000 + 2000);
    }
  };

  const resumeMusic = (): void => {
    if (musicDone || musicAttempted) return;
    musicAttempted = true;
    void music.play().then(() => {
      startFallback();
    }).catch(() => {
      musicAttempted = false;
      if (!gestureHooksAdded) {
        gestureHooksAdded = true;
        document.addEventListener('pointerdown', resumeMusic, { once: true });
        document.addEventListener('keydown', resumeMusic, { once: true });
      }
    });
  };

  music.addEventListener('loadedmetadata', startFallback, { once: true });
  music.addEventListener('ended', finishMusic, { once: true });
  music.addEventListener('error', finishMusic, { once: true });
  music.addEventListener('timeupdate', () => {
    if (Number.isFinite(music.duration) && music.duration > 0 &&
        music.currentTime >= music.duration - 0.2) finishMusic();
  });

  window.setTimeout(() => {
    brand.classList.remove('active');
    credit.classList.add('active');
  }, 2400);

  window.setTimeout(() => {
    credit.classList.remove('active');
    startGate.classList.add('active');
  }, 5000);

  video.addEventListener('click', () => videoWrap.classList.add('skip-visible'));
  skipButton.addEventListener('click', (event) => {
    event.stopPropagation();
    // Skip means skip the entire cinematic gate, not merely advance to a
    // menu that is still waiting for the soundtrack/loading timers.
    loadingDone = true;
    musicDone = true;
    if (fallbackTimer) window.clearTimeout(fallbackTimer);
    if (autoStartTimer) window.clearTimeout(autoStartTimer);
    video.pause();
    music.pause();
    videoWrap.classList.remove('skip-visible');
    showSunset();
    if (autoStartTimer) window.clearTimeout(autoStartTimer);
    startGame();
  });

  startButton.addEventListener('click', () => {
    startGate.classList.remove('active');
    videoWrap.classList.add('active');
    video.currentTime = 0;
    void video.play().catch(() => {});
    // The button click is the user's audio gesture, so the title song can start reliably.
    resumeMusic();
  }, { once: true });

  const messages = [
    'Building your world…', 'Waking up Harborview…', 'Setting the scene…',
    'Getting everything ready…', 'Almost ready…',
  ];
  window.setTimeout(() => {
    let progress = 0;
    const timer = window.setInterval(() => {
      progress = Math.min(100, progress + 2);
      fill.style.width = `${progress}%`;
      copy.textContent = messages[Math.min(messages.length - 1, Math.floor(progress / 22))];
      if (progress >= 100) {
        window.clearInterval(timer);
        copy.textContent = 'Your story is ready.';
        loadingDone = true;
        maybeStartGame();
      }
    }, 115);
  }, 5000);
}

function boot(): void {
  const canvas = document.getElementById('game') as HTMLCanvasElement | null;
  if (!canvas) throw new Error('Missing #game canvas');
  const hud = new Hud(document);
  window.__touch = new TouchControls();
  try {
    const lobby = new Lobby(document);
    const game = new Game(canvas, hud, lobby);
    window.__f1 = game;
    // ?autostart skips the lobby (used by the automated browser tests).
    if (new URLSearchParams(window.location.search).has('autostart')) game.startSession({ ...DEFAULT_CONFIG });
    game.start();
  } catch (err) {
    console.error(err);
    hud.showError(err instanceof Error ? err.message : String(err));
  }
}

setupLivescapeTitle();
boot();
