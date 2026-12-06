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

const OPEN_AT = 0.35;
const FLICK = 0.55;
const TAP = 8;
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

loadCrops('../stand-alone/commands.txt').then(crops => {
    points = crops;
    displayedCenter = targetCenter();
    requestTick();
});

gestureQuery.addEventListener('change', syncMode);
motionQuery.addEventListener('change', () => {});
window.addEventListener('resize', () => {
    geometry = null;
    requestTick();
});
if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', () => {
        geometry = null;
        requestTick();
    });
}

player.addEventListener('pointerdown', onPointerDown);
player.addEventListener('pointermove', onPointerMove);
player.addEventListener('pointerup', onPointerUp);
player.addEventListener('pointercancel', onPointerUp);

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

syncMode();
syncMute();
syncPlay();
video.play().catch(() => syncPlay());

function onPointerDown(event) {
    if (!gesture || event.button !== 0) return;
    if (event.target.closest('.vertical-ui')) return;

    const range = measure().range;
    if (range < 24) return;

    anim = null;
    session = {
        id: event.pointerId,
        startY: event.clientY,
        startProgress: progress,
        fromHandle: Boolean(event.target.closest('.drag-handle')),
        samples: [{ y: event.clientY, t: performance.now() }]
    };
    player.classList.add('is-dragging');
    document.body.classList.add('is-dragging');
    try { player.setPointerCapture(event.pointerId); } catch (_) { /* pointer already gone */ }
    if (session.fromHandle) handle.focus({ preventScroll: true });
    if (!event.target.closest('.play-toggle')) event.preventDefault();
}

function onPointerMove(event) {
    if (!session || event.pointerId !== session.id) return;
    const now = performance.now();
    session.samples.push({ y: event.clientY, t: now });
    const cutoff = now - 90;
    while (session.samples.length > 2 && session.samples[0].t < cutoff) session.samples.shift();
    requestTick();
}

function onPointerUp(event) {
    if (!session || event.pointerId !== session.id) return;
    applyDrag();
    const moved = Math.abs(event.clientY - session.startY);
    const velocity = dragVelocity(session.samples);
    const fromHandle = session.fromHandle;
    endSession();

    if (moved < TAP) {
        if (fromHandle) snapTo(progress > 0.5 ? 0 : 1);
        else if (!event.target.closest('.play-toggle')) togglePlay();
        return;
    }

    suppressClick = true;
    setTimeout(() => { suppressClick = false; }, 0);

    let target = progress > OPEN_AT ? 1 : 0;
    if (velocity > FLICK) target = 1;
    if (velocity < -FLICK) target = 0;
    snapTo(target);
}

function onHandleKey(event) {
    if (!gesture) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowRight' || event.key === 'End') {
        event.preventDefault();
        snapTo(1);
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft' || event.key === 'Home') {
        event.preventDefault();
        snapTo(0);
    } else if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        snapTo(progress > 0.5 ? 0 : 1);
    }
}

function endSession() {
    if (session) {
        try {
            if (player.hasPointerCapture(session.id)) player.releasePointerCapture(session.id);
        } catch (_) { /* pointer already gone */ }
    }
    session = null;
    player.classList.remove('is-dragging');
    document.body.classList.remove('is-dragging');
}

function applyDrag() {
    if (!session) return;
    const latest = session.samples[session.samples.length - 1];
    const range = measure().range;
    const next = session.startProgress + (latest.y - session.startY) / range;
    paintProgress(clamp(next, 0, 1));
}

function snapTo(target) {
    target = clamp(target, 0, 1);
    syncChrome(target);
    const duration = motionQuery.matches ? 0 : SNAP_MS;
    if (duration === 0 || Math.abs(target - progress) < 0.004) {
        anim = null;
        paintProgress(target);
        if (target === 1) revealPlayer();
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
        if (dest === 1) revealPlayer();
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
    progress = clamp(next, 0, 1);
    player.style.setProperty('--expand-progress', progress.toFixed(4));
    const lock = progress <= 0.92;
    player.classList.toggle('is-open', !lock);
    if (lock !== controlsLocked) {
        controlsLocked = lock;
        ui.inert = lock;
    }
}

function syncChrome(value = progress) {
    const open = value >= 0.5;
    handle.setAttribute('aria-valuenow', String(Math.round(value * 100)));
    handle.setAttribute('aria-valuetext', open ? 'Portrait, 9:16' : 'Widescreen, 16:9');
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

function dragVelocity(samples) {
    if (samples.length < 2) return 0;
    const first = samples[0];
    const last = samples[samples.length - 1];
    const dt = last.t - first.t;
    if (dt <= 0) return 0;
    return (last.y - first.y) / dt;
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
