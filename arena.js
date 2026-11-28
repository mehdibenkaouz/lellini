(() => {
  "use strict";

  const get = id => document.getElementById(id);
  const loading = get("loading");
  const canvas = get("arena");

  // GLB files are fetched by GLTFLoader and browsers intentionally block
  // those requests from a file:// page. Keep the arena from looking ready
  // when it cannot load the actual fighters, and point to the local launcher.
  if (location.protocol === "file:") {
    loading.textContent = "Avvia avvia-arena.sh e apri l’indirizzo locale per caricare i personaggi 3D.";
    get("combat-state").textContent = "Server locale necessario";
    get("combat-detail").textContent = "I modelli GLB non possono essere caricati da file://. Usa avvia-arena.sh nella cartella LELLINI.";
    return;
  }

  const params = new URLSearchParams(location.search);
  const code = params.get("stanza");
  const online = code !== null || params.get("online") === "1";
  const boss = params.get("grande");
  const other = boss === "lello" ? "lilli" : "lello";
  const bossSize = Number(params.get(boss));
  const playerSize = Number(params.get(other));
  const names = { lello: "Lello", lilli: "Lilli" };
  let lineup = null;
  if (!online && Object.hasOwn(names, boss) && bossSize === 5 && playerSize >= 1 && playerSize <= 5) {
    lineup = { giant: boss, sizes: { [boss]: bossSize, [other]: playerSize } };
    const numbers = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 2 });
    get("player-size").textContent = names[other] + " ×" + numbers.format(playerSize);
    get("boss-size").textContent = names[boss] + " ×" + numbers.format(bossSize);
    get("handoff").hidden = false;
  }

  if (!window.THREE || !window.LelliniArenaWorld) {
    loading.textContent = "I file dell’arena 3D non sono disponibili.";
    return;
  }

  const { PerspectiveCamera, Scene, Vector3, WebGLRenderer, FogExp2, HemisphereLight, DirectionalLight,
    PointLight, ACESFilmicToneMapping, PCFSoftShadowMap, SRGBColorSpace } = THREE;
  const compact = matchMedia("(pointer: coarse)").matches;
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const clamp = (v, a, b) => Math.max(a, Math.min(v, b));
  let renderer;
  try {
    renderer = new WebGLRenderer({ canvas, antialias: !compact, powerPreference: "high-performance" });
  } catch {
    loading.textContent = "WebGL non è disponibile in questo browser. Attiva l’accelerazione grafica per aprire l’arena.";
    return;
  }
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, compact ? 1.35 : 1.55));
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.17;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;

  const scene = new Scene();
  scene.fog = new FogExp2("#dc85ae", .0097);
  scene.add(new HemisphereLight("#fff0e5", "#9c427d", 1.49));
  const sun = new DirectionalLight("#ffe0b5", 2.76);
  sun.position.set(-25, 28, 10);
  sun.target.position.set(0, 0, -4);
  sun.castShadow = true;
  const shadowSize = compact ? 1024 : 2048;
  sun.shadow.mapSize.set(shadowSize, shadowSize);
  Object.assign(sun.shadow.camera, { left: -34, right: 34, top: 32, bottom: -32, near: .5, far: 95 });
  sun.shadow.bias = -.00058;
  sun.shadow.normalBias = .024;
  scene.add(sun, sun.target);
  const fill = new DirectionalLight("#ff75b5", 1.14);
  fill.position.set(9, 14, -24);
  scene.add(fill);
  const portal = new PointLight("#ff63a5", 73, 19);
  portal.position.set(0, 3.54, -10.4);
  scene.add(portal);

  const world = LelliniArenaWorld.createWorld(scene, compact);
  const combatGuard = get("combat-guard");
  const combatCombo = get("combat-combo");
  const combatDistance = get("combat-distance");
  const animeFx = get("anime-fx");
  const playerGuard = get("player-guard");
  const hurtFx = get("hurt-fx");
  let hurtFlash = 0;
  let cameraImpact = 0;
  let room;
  let loadFailed = false;
  const combat = window.LelliniCombat?.createCombatants(scene, {
    lineup,
    online,
    guest: code !== null,
    onReady() { room?.ready(); },
    onLoadError() {
      loadFailed = true;
      room?.fail("Impossibile caricare i personaggi. Ricarica la pagina e riprova.");
    },
    onStatus(status) {
      get("combat-state").textContent = status.label;
      get("combat-detail").textContent = status.detail;
    },
    onHit({ health, max, combo, force }) {
      if (max) combatGuard.max = max;
      combatGuard.value = health;
      combatCombo.hidden = combo < 2;
      combatCombo.textContent = combo + "× combo";
      if (!reduceMotion.matches && force > 0) cameraImpact = force;
    },
    onPlayerHit({ health, max, force }) {
      if (max) playerGuard.max = max;
      playerGuard.value = health;
      if (force > 0) hurtFlash = Math.min(1, .45 + force * .45);
      if (!reduceMotion.matches && force > 0) cameraImpact = Math.max(cameraImpact, force);
    },
    onShake(force) {
      if (!reduceMotion.matches) cameraImpact = Math.max(cameraImpact, force);
    },
    onEnd({ won, winner, loser }) {
      document.exitPointerLock?.();
      get("result-title").textContent = won ? "Vittoria!" : "Sconfitta";
      get("result-detail").textContent = online
        ? winner + " ha vinto il duello."
        : won ? winner + " ha abbattuto " + loser + ", il gigante." : winner + " ha vinto questa volta. Rivincita?";
      get("arena-result").hidden = false;
    },
    onHammerPulse(pattern) {
      if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.(pattern);
    }
  });
  // The camera grows with the player's size from the 2D game.
  const viewScale = combat?.viewScale || 1;
  const bossReach = (combat?.opponentRadius ?? 1.85) + .9;
  if (combat) {
    const { player, opponent } = combat.roster;
    get("boss-name").textContent = opponent.name;
    get("player-name").textContent = player.name;
    combatGuard.max = opponent.health;
    combatGuard.value = opponent.health;
    playerGuard.max = player.health;
    playerGuard.value = player.health;
  }
  const rematch = get("rematch");
  const rematchStatus = get("rematch-status");
  rematch.addEventListener("click", () => {
    if (!room) {
      location.reload();
      return;
    }
    rematch.disabled = true;
    rematchStatus.textContent = "Aspettiamo che anche l’altra persona accetti la rivincita.";
    rematchStatus.hidden = false;
    room.rematch();
  });
  if (online) {
    get("open-online").hidden = true;
    get("boss-role").textContent = "· Avversario";
    get("lock-target").textContent = "l’avversario";
    combatGuard.setAttribute("aria-label", "Vita dell’avversario");
  }
  const camera = new PerspectiveCamera(54, 1, .13, 510);
  const target = new Vector3(0, 3.05, -5.25);
  const follow = target.clone();
  const playerPosition = new Vector3();
  const bossPosition = new Vector3();
  const cameraGoal = new Vector3();
  const moveVector = new Vector3();
  const keys = new Set();
  const pressed = new Set();
  const fingers = new Map();
  const touchKeys = new Map();
  const base = { yaw: .16, pitch: .265, distance: 12.35 * Math.pow(viewScale, .85) };
  const orbit = { ...base };
  const desired = { ...base };
  let time = 0;
  let last = performance.now();
  let started = false;
  let rearSpan = base.distance;
  let lockOn = false;
  let snapBehind = false;
  if (combat) {
    orbit.yaw = combat.getCameraPositions(playerPosition, bossPosition) + Math.PI;
    follow.copy(playerPosition);
  }

  if (online && combat && window.LelliniOnline) {
    const { Room, step, unpack } = window.LelliniOnline;
    const hostInput = { move: new Vector3() };
    const guestInput = { move: new Vector3() };
    const lobby = get("arena-lobby");
    const status = get("lobby-status");
    const start = get("start-online");
    const copy = get("copy-invite");
    const invite = get("invite-link");
    const notice = get("online-notice");
    room = new Room({
      code,
      onStatus(message, retry = true) {
        document.exitPointerLock?.();
        if (!lobby.open) lobby.showModal();
        status.textContent = message;
        start.textContent = code === null ? "Crea stanza" : "Riprova";
        start.hidden = !retry || loadFailed;
      },
      onInvite(link) {
        get("lobby-invite").hidden = !link;
        invite.value = link || "";
        copy.textContent = "Copia link";
      },
      onRound() {
        lobby.close();
        get("arena-result").hidden = true;
        rematch.disabled = false;
        rematchStatus.hidden = true;
        hurtFlash = cameraImpact = 0;
        combat.restart();
        clearInput();
        lockOn = snapBehind = false;
        orbit.yaw = combat.getCameraPositions(playerPosition, bossPosition) + Math.PI;
        follow.copy(playerPosition);
        resetView();
      },
      onPause(message) {
        notice.textContent = message;
        notice.hidden = !message;
        if (message) clearInput();
      },
      onStep(host, guest) {
        combat.update(step, unpack(host, hostInput), unpack(guest, guestInput), reduceMotion.matches);
      }
    });
    start.addEventListener("click", () => room.open());
    lobby.addEventListener("cancel", event => {
      event.preventDefault();
      location.assign("arena.html");
    });
    invite.addEventListener("click", () => invite.select());
    copy.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(invite.value);
        copy.textContent = "Copiato!";
      } catch {
        invite.focus();
        invite.select();
        if (document.execCommand("copy")) copy.textContent = "Copiato!";
        else status.textContent = "Il link è selezionato. Copialo e invialo.";
      }
    });
    lobby.showModal();
    if (code !== null) room.open();
    window.addEventListener("pagehide", () => room.close());
    window.addEventListener("pageshow", event => {
      if (event.persisted) room.fail("La partita è terminata quando hai lasciato la pagina. Riprova.");
    });
  } else if (online) {
    get("lobby-status").textContent = "L’arena online non si è caricata. Ricarica la pagina e riprova.";
    get("start-online").hidden = true;
    get("arena-lobby").showModal();
  }

  function initialDistance() {
    return (combat ? base.distance : 28) + clamp((.85 - camera.aspect) * 13, 0, 7);
  }
  function resize() {
    const { clientWidth: width, clientHeight: height } = get("sanctuary");
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.fov = camera.aspect < .8 ? 58 : 54;
    camera.updateProjectionMatrix();
    if (!started) orbit.distance = desired.distance = initialDistance();
  }
  function resetView() {
    if (combat) {
      lockOn = false;
      snapBehind = true;
    }
    desired.yaw = base.yaw;
    desired.pitch = base.pitch;
    desired.distance = initialDistance();
    canvas.focus({ preventScroll: true });
  }
  function zoom(factor) { desired.distance = clamp(desired.distance * factor, combat ? 8.5 * viewScale : 12, combat ? 22 * viewScale : 48); }
  function fingerDistance() {
    const [a, b] = fingers.values();
    return Math.hypot(a.x - b.x, a.y - b.y);
  }
  canvas.addEventListener("pointerdown", event => {
    canvas.focus({ preventScroll: true });
    if (fingers.size >= 2) return;
    fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener("pointermove", event => {
    const old = fingers.get(event.pointerId);
    if (!old) return;
    const pinch = fingers.size === 2 ? fingerDistance() : 0;
    fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pinch > 0) {
      const distance = fingerDistance();
      if (distance > 0) zoom(pinch / distance);
    } else {
      if (!combat) desired.yaw -= (event.clientX - old.x) * .0054;
      else if (!lockOn) orbit.yaw -= (event.clientX - old.x) * .0054;
      desired.pitch = clamp(desired.pitch + (event.clientY - old.y) * .00465, .08, 1.02);
    }
  });
  for (const event of ["pointerup", "pointercancel", "lostpointercapture"]) {
    canvas.addEventListener(event, e => fingers.delete(e.pointerId));
  }
  canvas.addEventListener("wheel", event => {
    event.preventDefault();
    zoom(Math.exp(clamp(event.deltaY, -125, 125) * .00115));
  }, { passive: false });
  // Like a normal 3D game: click to capture the mouse, move it to turn, Esc to let go.
  const lookSpeed = .0024;
  canvas.addEventListener("click", () => {
    if (!combat || (room && !room.playing) || compact || document.pointerLockElement === canvas) return;
    try {
      canvas.requestPointerLock?.()?.catch?.(() => {});
    } catch { /* Pointer lock can be unavailable in embedded browsers. */ }
  });
  document.addEventListener("mousemove", event => {
    if (document.pointerLockElement !== canvas) return;
    if (!lockOn) orbit.yaw -= event.movementX * lookSpeed;
    desired.pitch = clamp(desired.pitch + event.movementY * lookSpeed * .75, .08, 1.02);
  });
  canvas.addEventListener("mousedown", event => {
    if (document.pointerLockElement !== canvas) return;
    if (event.button === 0) pressed.add("Mouse0");
    else if (event.button === 2) pressed.add("Mouse2");
  });
  canvas.addEventListener("contextmenu", event => event.preventDefault());
  document.addEventListener("pointerlockchange", () => {
    get("sanctuary").classList.toggle("mouse-locked", document.pointerLockElement === canvas);
  });
  const keyMap = {
    KeyW: "forward", ArrowUp: "forward", KeyS: "back", ArrowDown: "back",
    KeyA: "left", ArrowLeft: "left", KeyD: "right", ArrowRight: "right"
  };
  const actionCodes = ["KeyJ", "Space", "ShiftLeft", "ShiftRight", "KeyF", "KeyE", "KeyQ"];
  window.addEventListener("keydown", event => {
    if (event.metaKey || event.ctrlKey || event.altKey || (room && !room.playing) ||
        event.target instanceof HTMLInputElement || (event.code === "Space" && event.target instanceof HTMLButtonElement)) return;
    if (keyMap[event.code]) {
      event.preventDefault();
      keys.add(event.code);
    } else if (actionCodes.includes(event.code)) {
      event.preventDefault();
      if (!event.repeat) pressed.add(event.code);
    } else if (event.code === "KeyR") {
      resetView();
    }
  });
  window.addEventListener("keyup", event => keys.delete(event.code));
  function clearInput() {
    keys.clear();
    pressed.clear();
    fingers.clear();
    touchKeys.clear();
  }
  window.addEventListener("blur", clearInput);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) clearInput();
    room?.visibility(!document.hidden);
  });
  for (const button of get("arena-touch").querySelectorAll("button")) {
    const key = button.dataset.key;
    button.addEventListener("pointerdown", event => {
      event.preventDefault();
      button.setPointerCapture(event.pointerId);
      if (keyMap[key]) touchKeys.set(event.pointerId, key);
      else pressed.add(key);
    });
    for (const name of ["pointerup", "pointercancel", "lostpointercapture"]) {
      button.addEventListener(name, event => touchKeys.delete(event.pointerId));
    }
  }
  get("reset-view").addEventListener("click", resetView);
  const fullscreen = get("fullscreen");
  fullscreen.hidden = !document.fullscreenEnabled;
  fullscreen.addEventListener("click", async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await get("sanctuary").requestFullscreen();
    } catch { /* Fullscreen can be unavailable in embedded browsers. */ }
  });
  document.addEventListener("fullscreenchange", () => fullscreen.setAttribute("aria-label",
    document.fullscreenElement ? "Esci da schermo intero" : "Schermo intero"));
  if (compact) get("orbit-hint").textContent = "Trascina sul gioco per girarti · Pizzica per lo zoom";
  new ResizeObserver(resize).observe(get("sanctuary"));
  resize();

  function limitRearSpan(sin, cos, span) {
    // The boom stays inside the garden and shortens in front of LELLA or the gate.
    const along = follow.x * sin + follow.z * cos;
    const edge = Math.sqrt(along ** 2 + 20.3 ** 2 - follow.x ** 2 - follow.z ** 2) - along;
    let limit = Math.min(span, edge);
    const dx = bossPosition.x - follow.x;
    const dz = bossPosition.z - follow.z;
    const depth = dx * sin + dz * cos;
    const lateral = dx * cos - dz * sin;
    if (depth > 0 && Math.abs(lateral) < bossReach) {
      limit = Math.min(limit, depth - Math.sqrt(bossReach ** 2 - lateral ** 2) - .18);
    }
    if (cos < -.01) {
      const gate = (-9.15 - follow.z) / cos;
      if (gate > 0 && Math.abs(follow.x + gate * sin) < 6.9) limit = Math.min(limit, gate);
    }
    return Math.max(1.05, limit);
  }

  function render(now) {
    const elapsed = Math.max(0, (now - last) / 1000);
    const dt = Math.min(.055, elapsed);
    last = now;
    if (!reduceMotion.matches) time += dt;
    const active = direction => [...keys, ...touchKeys.values()].some(key => keyMap[key] === direction);
    const forward = Number(active("forward")) - Number(active("back"));
    const sideways = Number(active("right")) - Number(active("left"));
    // Movement follows the camera: the mouse turns the view and LILO turns with it.
    const azimuth = orbit.yaw;
    moveVector.set(
      sideways * Math.cos(azimuth) - forward * Math.sin(azimuth),
      0,
      -(forward * Math.cos(azimuth) + sideways * Math.sin(azimuth))
    );
    if (moveVector.lengthSq() > 1) moveVector.normalize();
    if (combat) {
      const punch = pressed.has("KeyJ") || pressed.has("Mouse0");
      const dodge = pressed.has("ShiftLeft") || pressed.has("ShiftRight");
      const hammer = pressed.has("KeyF") || pressed.has("Mouse2");
      const jump = pressed.has("Space") || pressed.has("KeyE");
      if (pressed.has("KeyQ")) lockOn = !lockOn;
      pressed.clear();
      const input = {
        move: moveVector,
        ahead: forward,
        lateral: sideways,
        facing: orbit.yaw + Math.PI,
        punch,
        dodge,
        hammer,
        jump,
        reduceMotion: reduceMotion.matches
      };
      if (room) room.update(elapsed, input);
      else combat.update(Math.min(.12, elapsed), input);
      combat.getCameraPositions(playerPosition, bossPosition);
      // Q locks the view on the giant (Dark Souls style); "Vista iniziale" snaps behind the player.
      const toward = Math.atan2(playerPosition.x - bossPosition.x, playerPosition.z - bossPosition.z);
      if (snapBehind) orbit.yaw = toward;
      else if (lockOn) orbit.yaw += Math.atan2(Math.sin(toward - orbit.yaw), Math.cos(toward - orbit.yaw)) * (1 - Math.exp(-6 * dt));
      snapBehind = false;
      const distance = combat.getDistance().toFixed(1) + " m";
      if (combatDistance.textContent !== distance) combatDistance.textContent = distance;
    }
    const smoothing = reduceMotion.matches || !started ? 1 : 1 - Math.exp(-9 * dt);
    if (!combat) orbit.yaw += (desired.yaw - orbit.yaw) * smoothing;
    for (const key of ["pitch", "distance"]) orbit[key] += (desired[key] - orbit[key]) * smoothing;
    const fx = combat?.getHammerFX() || 0;
    animeFx.style.opacity = reduceMotion.matches ? 0 : fx;
    hurtFlash *= Math.exp(-3.2 * dt);
    hurtFx.style.opacity = Math.min(1, hurtFlash + (combat?.getDangerFX() || 0) * .55).toFixed(3);
    const closeUp = combat ? clamp((7.5 * viewScale - combat.getDistance()) / (4.25 * viewScale), 0, 1) : 0;
    const boomLength = orbit.distance + closeUp * 2 * viewScale + (reduceMotion.matches ? 0 : fx * .8);
    const span = boomLength * Math.cos(orbit.pitch);
    const sin = Math.sin(orbit.yaw);
    const cos = Math.cos(orbit.yaw);
    if (combat) {
      follow.lerp(playerPosition, smoothing);
      const allowedSpan = limitRearSpan(sin, cos, span);
      rearSpan = Math.min(allowedSpan, rearSpan + (allowedSpan - rearSpan) * smoothing);
      const framing = clamp(rearSpan / (7 * viewScale), 0, 1);
      const lookAhead = (.25 + clamp(combat.getDistance() * .47 / viewScale, 2.4, 5.6) * framing) * viewScale;
      const shoulder = (camera.aspect < .85 ? .22 : .74) * framing * viewScale;
      target.set(follow.x - sin * lookAhead + cos * shoulder * .64,
        (1.82 + (2.83 + closeUp * .50) * framing) * viewScale + follow.y * .58,
        follow.z - cos * lookAhead - sin * shoulder * .64);
      cameraGoal.set(follow.x + sin * rearSpan + cos * shoulder,
        2.32 * viewScale + follow.y * .54 + Math.tan(orbit.pitch) * rearSpan,
        follow.z + cos * rearSpan - sin * shoulder);
    } else {
      follow.x = clamp(follow.x + moveVector.x * 8 * dt, -14, 14);
      follow.z = clamp(follow.z + moveVector.z * 8 * dt, -15, 14);
      target.copy(follow);
      cameraGoal.set(target.x + sin * span, target.y + Math.sin(orbit.pitch) * orbit.distance, target.z + cos * span);
    }
    cameraImpact *= Math.exp(-7.6 * dt);
    if (!reduceMotion.matches && cameraImpact > .01) {
      const shake = Math.sin(now * .087) * cameraImpact * .50;
      cameraGoal.x += cos * shake;
      cameraGoal.z -= sin * shake;
      cameraGoal.y += Math.cos(now * .073) * cameraImpact * .41;
    }
    camera.position.copy(cameraGoal);
    camera.lookAt(target);
    portal.intensity = 70 + Math.sin(time * 1.7) * 8;
    world.update(time);
    renderer.render(scene, camera);
    if (!started) {
      started = true;
      loading.hidden = true;
    }
    requestAnimationFrame(render);
  }
  canvas.addEventListener("webglcontextlost", event => {
    event.preventDefault();
    loading.textContent = "La grafica 3D si è interrotta. Ricarica la pagina per riprendere.";
    loading.hidden = false;
  });
  requestAnimationFrame(render);
})();
