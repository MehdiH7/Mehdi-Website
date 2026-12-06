const player = document.getElementById('player');
const slot = player.parentElement;
const video = document.getElementById('video');
const handle = document.getElementById('handle');
const ui = document.getElementById('vertical-ui');
const muteBtn = document.getElementById('mute-btn');
const fullBtn = document.getElementById('full-btn');
const playBtn = document.getElementById('play-toggle');
const probe = document.getElementById('dvh-probe');

const gestureQuery = window.matchMedia('(max-width: 767px)');
const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');

const TAP = 8;
const KEY_STEP = 0.08;
const SNAP_MS = 480;
const ease = cubicBezier(0.22, 1, 0.36, 1);

let points = [];
let progress = 0;
let geometry = null;
let session = null;
let anim = null;
let displayedCenter = null;
let lastFraming = '';
let loopOn = false;
let suppressClick = false;
let controlsLocked = true;
let gesture = gestureQuery.matches;

video.playsInline = true;

loadCrops('commands.txt').then(crops => {
    points = crops;
    displayedCenter = targetCenter();
    requestTick();
});

gestureQuery.addEventListener('change', syncMode);
motionQuery.addEventListener('change', () => {});
window.addEventListener('resize', () => {
    geometry = null;
    if (gesture) paintProgress(progress);
    requestTick();
});
if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', () => {
        geometry = null;
        if (gesture) paintProgress(progress);
        requestTick();
    });
}

player.addEventListener('pointerdown', onPointerDown);
player.addEventListener('touchstart', onTouchStart, { passive: false });
player.addEventListener('touchmove', onTouchMove, { passive: false });
player.addEventListener('touchend', onTouchEnd, { passive: false });
player.addEventListener('touchcancel', onTouchEnd, { passive: false });

handle.addEventListener('keydown', onHandleKey);

muteBtn.addEventListener('click', () => {
    if (suppressClick) return;
    video.muted = !video.muted;
    syncMute();
});

fullBtn.addEventListener('click', () => {
    if (suppressClick) return;
    toggleFullscreen();
});

playBtn.addEventListener('click', () => {
    if (suppressClick) return;
    togglePlay();
});

video.addEventListener('play', syncPlay);
video.addEventListener('pause', syncPlay);
video.addEventListener('volumechange', syncMute);
video.addEventListener('loadedmetadata', () => {
    displayedCenter = targetCenter();
    requestTick();
});
video.addEventListener('timeupdate', requestTick);
video.addEventListener('seeked', () => {
    displayedCenter = targetCenter();
    requestTick();
});
video.addEventListener('ended', () => {
    video.currentTime = 0;
    video.play().catch(() => {});
});

syncMode();
syncMute();
syncPlay();
video.play().catch(() => syncPlay());

function onPointerDown(event) {
    if (event.pointerType === 'touch' || event.button !== 0) return;
    if (!beginDrag(event.clientY, event.target)) return;
    session.pointerId = event.pointerId;
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    if (!event.target.closest('.play-toggle')) event.preventDefault();
}

function onPointerMove(event) {
    if (!session || event.pointerId !== session.pointerId) return;
    moveDrag(event.clientY);
}

function onPointerUp(event) {
    if (!session || event.pointerId !== session.pointerId) return;
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', onPointerUp);
    finishDrag(event.clientY, event.target);
}

function onTouchStart(event) {
    if (event.touches.length !== 1) return;
    const touch = event.touches[0];
    if (!beginDrag(touch.clientY, event.target)) return;
    session.touch = true;
    if (!event.target.closest('.play-toggle')) event.preventDefault();
}

function onTouchMove(event) {
    if (!session || !session.touch) return;
    const touch = event.touches[0];
    if (!touch) return;
    event.preventDefault();
    moveDrag(touch.clientY);
}

function onTouchEnd(event) {
    if (!session || !session.touch) return;
    const touch = event.changedTouches[0];
    finishDrag(touch ? touch.clientY : session.y, event.target, event);
}

function beginDrag(clientY, target) {
    if (!gesture || target.closest('.vertical-ui')) return false;
    if (measure().range < 24) return false;

    anim = null;
    session = {
        startY: clientY,
        startProgress: progress,
        fromHandle: Boolean(target.closest('.drag-handle')),
        y: clientY
    };
    player.classList.add('is-dragging');
    document.body.classList.add('is-dragging');
    if (session.fromHandle) handle.focus({ preventScroll: true });
    return true;
}

function moveDrag(clientY) {
    if (!session || !Number.isFinite(clientY)) return;
    session.y = clientY;
    applyDrag();
    updateFocal(performance.now());
    applyFraming();
}

function finishDrag(clientY, target, event) {
    if (!session) return;
    if (Number.isFinite(clientY)) session.y = clientY;
    applyDrag();
    applyFraming();
    const moved = Math.abs(session.y - session.startY);
    const fromHandle = session.fromHandle;
    endSession();
    syncChrome();

    if (moved < TAP) {
        if (!fromHandle && !target.closest('.play-toggle')) {
            if (event && event.cancelable) event.preventDefault();
            togglePlay();
        }
        return;
    }

    if (event && event.cancelable) event.preventDefault();
    suppressClick = true;
    setTimeout(() => { suppressClick = false; }, 0);
}

function onHandleKey(event) {
    if (!gesture) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
        event.preventDefault();
        snapTo(progress + KEY_STEP);
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
        event.preventDefault();
        snapTo(progress - KEY_STEP);
    } else if (event.key === 'End') {
        event.preventDefault();
        snapTo(1);
    } else if (event.key === 'Home') {
        event.preventDefault();
        snapTo(0);
    }
}

function endSession() {
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', onPointerUp);
    session = null;
    player.classList.remove('is-dragging');
    document.body.classList.remove('is-dragging');
}

function applyDrag() {
    if (!session) return;
    const range = measure().range;
    const next = session.startProgress + (session.y - session.startY) / range;
    paintProgress(clamp(next, 0, 1));
}

function snapTo(target) {
    target = clamp(target, 0, 1);
    syncChrome(target);
    const duration = motionQuery.matches ? 0 : SNAP_MS;
    if (duration === 0 || Math.abs(target - progress) < 0.004) {
        anim = null;
        paintProgress(target);
        revealPlayer();
        return;
    }
    anim = { from: progress, to: target, start: performance.now(), duration };
    requestTick();
}

function tickAnim(now) {
    if (!anim) return;
    const t = clamp((now - anim.start) / anim.duration, 0, 1);
    paintProgress(anim.from + (anim.to - anim.from) * ease(t));
    if (t >= 1) {
        const dest = anim.to;
        paintProgress(dest);
        anim = null;
        revealPlayer();
    }
}

function revealPlayer() {
    if (!gesture) return;
    const box = player.getBoundingClientRect();
    if (box.top >= -8 && box.bottom <= window.innerHeight - 8) return;
    player.scrollIntoView({
        block: 'start',
        behavior: motionQuery.matches ? 'auto' : 'smooth'
    });
}

function paintProgress(next) {
    if (!Number.isFinite(next)) return;
    progress = clamp(next, 0, 1);
    player.style.setProperty('--expand-progress', progress.toFixed(4));
    if (gesture) {
        const { compact, expanded } = measure();
        player.style.height = `${compact + (expanded - compact) * progress}px`;
    } else {
        player.style.height = '';
    }
    const lock = progress <= 0.12;
    player.classList.toggle('is-open', !lock);
    if (lock !== controlsLocked) {
        controlsLocked = lock;
        ui.inert = lock;
    }
}

function syncChrome(value = progress) {
    handle.setAttribute('aria-valuenow', String(Math.round(value * 100)));
    handle.setAttribute('aria-valuetext', aspectLabel(value));
}

function aspectLabel(value) {
    const { width, compact, expanded } = measure();
    const height = compact + (expanded - compact) * clamp(value, 0, 1);
    if (height < 1) return '16:9';
    return `${(width / height).toFixed(2)}:1`;
}

function measure() {
    if (geometry) return geometry;
    const width = slot.clientWidth || window.innerWidth;
    const compact = width * 9 / 16;
    const portrait = width * 16 / 9;
    const cap = probe.getBoundingClientRect().height || window.innerHeight;
    const expanded = Math.min(portrait, cap);
    geometry = { width, compact, expanded, range: Math.max(0, expanded - compact) };
    return geometry;
}

function updateFocal(now) {
    if (!video.videoWidth || !points.length) return;
    const target = targetCenter();
    if (displayedCenter == null) {
        displayedCenter = target;
        return;
    }
    const previous = updateFocal.now || now;
    const dt = Math.min(0.05, (now - previous) / 1000);
    updateFocal.now = now;
    const follow = 1 - Math.exp(-dt * 10);
    displayedCenter += (target - displayedCenter) * follow;
    if (Math.abs(target - displayedCenter) < 0.4) displayedCenter = target;
}

function targetCenter() {
    const width = video.videoWidth || 0;
    if (!width || !points.length) return width / 2;
    const crop = cropAt(video.currentTime || 0);
    const center = crop.cropX + crop.cropW / 2;
    return clamp(center, crop.cropW / 2, width - crop.cropW / 2);
}

function applyFraming() {
    const box = player.getBoundingClientRect();
    const frameWidth = video.videoWidth;
    const frameHeight = video.videoHeight;
    if (!frameWidth || !frameHeight || box.width < 2 || box.height < 2) return;

    const viewportAspect = box.width / box.height;
    const videoAspect = frameWidth / frameHeight;
    let x = 50;

    if (gesture && viewportAspect < videoAspect * 0.985) {
        const visibleFraction = viewportAspect / videoAspect;
        const hidden = 1 - visibleFraction;
        const visibleWidth = frameWidth * visibleFraction;
        const center = displayedCenter == null ? frameWidth / 2 : displayedCenter;
        const left = clamp(center - visibleWidth / 2, 0, frameWidth - visibleWidth);
        const p = hidden > 0.02 ? left / (frameWidth * hidden) : 0.5;
        x = clamp(p, 0, 1) * 100;
    }

    const framing = `${x.toFixed(2)}% 50%`;
    if (framing === lastFraming) return;
    lastFraming = framing;
    video.style.objectPosition = framing;
}

function cropAt(time) {
    let lo = 0;
    let hi = points.length - 1;
    let found = points[0];
    while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (points[mid].timestamp <= time + 0.001) {
            found = points[mid];
            lo = mid + 1;
        } else {
            hi = mid - 1;
        }
    }
    return found;
}

function requestTick() {
    if (loopOn) return;
    loopOn = true;
    requestAnimationFrame(tick);
}

function tick(now) {
    applyDrag();
    tickAnim(now);
    updateFocal(now);
    applyFraming();
    if (session || anim || !video.paused) requestAnimationFrame(tick);
    else loopOn = false;
}

function syncMode() {
    gesture = gestureQuery.matches;
    player.classList.toggle('is-gesture', gesture);
    geometry = null;
    if (gesture) {
        video.removeAttribute('controls');
        paintProgress(progress);
    } else {
        endSession();
        anim = null;
        paintProgress(0);
        syncChrome();
        video.setAttribute('controls', '');
        video.style.objectPosition = '50% 50%';
        lastFraming = '50% 50%';
    }
    syncPlay();
    requestTick();
}

function syncPlay() {
    playBtn.hidden = !gesture || !video.paused;
}

function syncMute() {
    const audible = !video.muted && video.volume > 0;
    ui.classList.toggle('is-audible', audible);
    muteBtn.setAttribute('aria-pressed', String(video.muted));
    muteBtn.setAttribute('aria-label', video.muted ? 'Unmute' : 'Mute');
}

function togglePlay() {
    if (video.paused) video.play().catch(() => {});
    else video.pause();
}

function toggleFullscreen() {
    const active = document.fullscreenElement || document.webkitFullscreenElement;
    if (active) {
        const exit = document.exitFullscreen || document.webkitExitFullscreen;
        if (exit) exit.call(document);
        return;
    }
    if (player.requestFullscreen) player.requestFullscreen();
    else if (video.webkitEnterFullscreen) video.webkitEnterFullscreen();
}

function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
}

function cubicBezier(x1, y1, x2, y2) {
    const cx = 3 * x1;
    const bx = 3 * (x2 - x1) - cx;
    const ax = 1 - cx - bx;
    const cy = 3 * y1;
    const by = 3 * (y2 - y1) - cy;
    const ay = 1 - cy - by;
    const sampleX = t => ((ax * t + bx) * t + cx) * t;
    const sampleY = t => ((ay * t + by) * t + cy) * t;
    const sampleDX = t => (3 * ax * t + 2 * bx) * t + cx;

    return x => {
        if (x <= 0) return 0;
        if (x >= 1) return 1;
        let t = x;
        for (let i = 0; i < 6; i++) {
            const slope = sampleDX(t);
            if (Math.abs(slope) < 1e-6) break;
            t -= (sampleX(t) - x) / slope;
            t = clamp(t, 0, 1);
        }
        return sampleY(t);
    };
}

function loadCrops(url) {
    return fetch(url)
        .then(response => {
            if (!response.ok) throw new Error(`Could not load crops (${response.status})`);
            return response.text();
        })
        .then(text => {
            const crops = [];
            for (const raw of text.split('\n')) {
                const line = raw.trim().replace(/;$/, '');
                if (!line) continue;
                const timestamp = parseFloat(line);
                const cropW = Number(line.match(/crop w (\d+)/)?.[1]);
                const cropX = Number(line.match(/crop x (\d+)/)?.[1]);
                if (!Number.isFinite(timestamp) || !cropW || !Number.isFinite(cropX)) continue;
                crops.push({ timestamp, cropW, cropX });
            }
            crops.sort((a, b) => a.timestamp - b.timestamp);
            return crops;
        })
        .catch(error => {
            console.error(error);
            return [];
        });
}
