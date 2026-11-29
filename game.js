(() => {
  "use strict";

  const { Game, World, Progress, HOUSE_COST, clamp, rng } = LelliniModel;
  const $ = id => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  const code = params.get("stanza");
  const online = code !== null || params.get("online") === "1";
  if (location.protocol === "http:" && ["www.mehdi-benkaouz.com", "mehdibenkaouz.github.io"].includes(location.hostname)) {
    const secureUrl = new URL(location.href);
    secureUrl.protocol = "https:";
    if (online) {
      location.replace(secureUrl.href);
      return;
    }
    $("online-link").href = new URL("?online=1", secureUrl).href;
  }
  const canvas = $("world");
  const ctx = canvas.getContext("2d", { alpha: false });
  const playground = $("playground");
  const shop = $("shop");
  const localKind = code === null ? "lello" : "lilli";
  const nameOf = kind => kind === "lello" ? "Lello" : "Lilli";
  const world = new World();
  let storage = null;
  if (!online) {
    try { storage = window.localStorage; } catch { /* Browser has storage disabled. */ }
  }
  let progress = new Progress(storage, world);
  let game = new Game(world, progress);
  let mischief = new LelliniMischief.Mischief(game);
  let room;
  let arenaFrame;
  let arenaHandlers;
  let arenaFade;
  const localBody = () => localKind === "lello" ? game.player : game.partner;
  const otherBody = () => localKind === "lello" ? game.partner : game.player;
  const view = { x: 0, y: 0, width: 0, height: 0 };
  const keys = new Set();
  const touch = new Map();
  const particles = [];
  const dt = 1 / 120;
  const controls = {
    KeyA: "left", ArrowLeft: "left", KeyD: "right", ArrowRight: "right",
    Space: "jump", KeyW: "jump", ArrowUp: "jump", KeyS: "down", ArrowDown: "down",
    KeyE: "eyes", KeyF: "swing"
  };
  let lastFrame = performance.now();
  let accumulator = 0;
  let time = 0;
  let scale = 1;
  let density = 1;
  let toastTimer = 0;
  let lastGuide = "";
  let placing = false;
  let ghost = null;
  let fell = 0;
  let visitedCliff = Boolean(progress.house);
  let visitedGap = Boolean(progress.house);
  let enabledAudio = false;
  let audio = null;
  let jumpTap = false;
  let swingTap = false;
  let lastEncounter = "";
  let arenaOpening = false;
  const touchScreen = matchMedia("(pointer: coarse)");

  const number = new Intl.NumberFormat("it-IT");
  const compact = new Intl.NumberFormat("it-IT", { notation: "compact", maximumFractionDigits: 1 });
  function format(value) { return value < 100000n ? number.format(value) : compact.format(value); }
  const price = value => format(value) + " ♥";
  const growth = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 2 });

  function refreshMallets() {
    for (const kind of ["lello", "lilli"]) {
      const { points, size } = progress.mallets[kind];
      const counter = $(kind + "-points");
      counter.textContent = format(BigInt(points));
      counter.title = number.format(points) + " punti · statura ×" + growth.format(size);
    }
  }

  function updateEncounter() {
    const pass = mischief.crossing;
    const visible = Boolean(pass?.visible && !shop.open && !placing);
    const alarm = visible && mischief.alarm;
    const state = visible ? pass.target + ":" + Boolean(alarm) + ":" + touchScreen.matches : "";
    if (state !== lastEncounter) {
      lastEncounter = state;
      $("encounter").hidden = !visible;
      $("encounter").classList.toggle("alarming", Boolean(alarm));
      playground.classList.toggle("has-encounter", visible);
      if (visible) {
        $("encounter-title").textContent = pass.target === "lello" ? "Tentatrice in vista" : "Tentatore in vista";
        $("encounter-detail").textContent = pass.target === localKind
          ? (alarm ? (touchScreen.matches ? "Tieni premuto Occhi." : "Tieni premuto E.") : "Occhi chiusi. Aspetta che esca.")
          : (alarm ? nameOf(pass.target) + " guarda. +1 punto al secondo per te." : nameOf(pass.target) + " tiene gli occhi chiusi.");
      }
    }
    if (alarm) $("encounter-meter").style.transform = `scaleX(${pass.exposed})`;
  }

  function refreshCounters() {
    $("wallet").textContent = format(progress.wallet);
    $("wallet").title = number.format(progress.wallet);
    $("record").textContent = format(progress.record);
    $("record").title = number.format(progress.record);
    $("shop-wallet").textContent = format(progress.wallet);
    $("family").hidden = !progress.house;
    $("family-count").textContent = progress.children + " / " + progress.capacity;
    $("return-home").hidden = !progress.house;
    const childCost = progress.childCost;
    const upgradeCost = progress.upgradeCost;
    $("buy-house").textContent = progress.house ? "Piazzata" : price(HOUSE_COST);
    $("buy-house").disabled = Boolean(progress.house) || progress.wallet < HOUSE_COST;
    $("house-info").textContent = progress.house
      ? "È il vostro checkpoint. Ci tornate anche quando cadete."
      : "Scegli dove piazzarla. Sarà il vostro checkpoint e ospiterà fino a 5 figli.";
    $("buy-child").textContent = price(childCost);
    $("buy-child").disabled = !progress.house || progress.children >= progress.capacity || progress.wallet < childCost;
    $("child-info").textContent = !progress.house ? "Prima serve una casetta."
      : progress.children >= progress.capacity ? "La casa è piena. Ampliala per fare spazio."
      : "Nasce e resta vicino alla casetta.";
    $("buy-upgrade").textContent = upgradeCost === null ? "25^" + progress.upgradeExponent + " ♥" : price(upgradeCost);
    $("buy-upgrade").disabled = !progress.house || progress.children < progress.capacity ||
      upgradeCost === null || progress.wallet < upgradeCost;
    $("upgrade-info").textContent = progress.children < progress.capacity
      ? "Disponibile quando la casa ospita " + progress.capacity + " figli."
      : "Fate spazio per altri 5 figli.";
  }

  function toast(message, duration = 2.65) {
    $("toast").textContent = message;
    $("toast").hidden = false;
    toastTimer = duration;
  }

  function tone(kind) {
    if (!enabledAudio || !audio || audio.state !== "running") return;
    const notes = {
      jump: [290, 440], heart: [520, 784], house: [392, 523, 659, 784], child: [523, 659, 880],
      reset: [440, 330], upgrade: [440, 554, 659],
      alarm: [680, 510], point: [790], bonk: [230, 126, 288]
    }[kind];
    if (!notes) return;
    for (let i = 0; i < notes.length; i++) {
      const oscillator = audio.createOscillator();
      const gain = audio.createGain();
      const when = audio.currentTime + i * .067;
      oscillator.type = "sine";
      oscillator.frequency.setValueAtTime(notes[i], when);
      gain.gain.setValueAtTime(.0001, when);
      gain.gain.exponentialRampToValueAtTime(kind === "jump" ? .028 : .062, when + .012);
      gain.gain.exponentialRampToValueAtTime(.0001, when + .16);
      oscillator.connect(gain).connect(audio.destination);
      oscillator.start(when);
      oscillator.stop(when + .18);
    }
  }

  function burst(x, y, color, count, label = "") {
    if (label) particles.push({ x, y: y - 13, vx: 0, vy: -38, life: 1.05, label });
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * 2 * Math.PI;
      const speed = 30 + Math.random() * 92;
      particles.push({
        x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - 18,
        life: .46 + Math.random() * .4, size: 3 + Math.random() * 7,
        kind: i % 3 === 0 ? "heart" : "sparkle", color: i % 4 === 0 ? "#fff0c7" : color
      });
    }
  }

  function updateGuide() {
    const p = localBody();
    const a = otherBody();
    let guide = "";
    let title = "";
    let content = "";
    if (placing || (!shop.open && mischief.crossing?.visible)) {
      guide = "";
    } else if (p.riding) {
      guide = "boost";
      title = "Ora salta più in alto";
      content = "Salta di nuovo verso il ripiano.";
    } else if (online) {
      guide = !visitedCliff && p.x >= 310 ? "coop" : "portal";
      title = guide === "coop" ? "Una spalla su cui contare" : "Il Santuario delle Rose";
      content = guide === "coop"
        ? "Uno si accovaccia e l’altro ci salta sopra per raggiungere il ripiano."
        : "Fate crescere uno dei due personaggi fino a ×5 con il martello per aprire l’arena 3D.";
    } else if (game.aiMode === "anchor" && a.y < p.y - 50) {
      guide = "anchor";
      title = "Lilli ti tiene";
      content = "Vai contro il ripiano per farti tirare su dal filo.";
    } else if (game.aiMode === "platform" || (!visitedCliff && p.x < 540)) {
      guide = p.x < 330 ? "intro" : "platform";
      title = "Una spalla su cui contare";
      content = p.x < 330
        ? "Segui i cuori. Quando il ripiano è troppo alto, Lilli si accovaccia per aiutarti."
        : "Salta su Lilli, poi salta ancora per raggiungere il ripiano. Puoi anche accovacciarti per farla salire.";
    } else if (!visitedGap && p.x > 918 && p.x < 1133) {
      guide = "gap";
      title = "Un salto insieme";
      content = "Prendi la rincorsa e salta prima del bordo. Lilli ti seguirà.";
    }
    if (guide === lastGuide) return;
    lastGuide = guide;
    $("guide").hidden = !guide;
    $("guide-title").textContent = title;
    $("guide-text").textContent = content;
  }

  function recenter(snap = false) {
    const p = localBody();
    const a = otherBody();
    const middleX = p.x * .69 + a.x * .31;
    const groundY = Math.min(p.y + 69, p.ground?.top ?? world.at(p.x)?.top ?? p.y);
    const middleY = Math.min(groundY + 16, Math.max(p.y, a.y) + 12);
    const x = Math.max(0, middleX - view.width * .34);
    const y = middleY - view.height * .72;
    view.x += (x - view.x) * (snap ? 1 : .084);
    view.y += (y - view.y) * (snap ? 1 : .079);
  }

  function resize() {
    const bounds = canvas.getBoundingClientRect();
    density = Math.min(devicePixelRatio || 1, 2);
    scale = clamp(bounds.height / 716, .40, 1.55);
    if (bounds.width < 520) scale = Math.min(scale, Math.max(.56, bounds.width / 505));
    canvas.width = Math.round(bounds.width * density);
    canvas.height = Math.round(bounds.height * density);
    view.width = canvas.width / (scale * density);
    view.height = canvas.height / (scale * density);
    recenter(true);
  }

  function resetCamera(andSound) {
    recenter(true);
    particles.length = 0;
    if (andSound) tone("reset");
  }

  function readInput() {
    const active = name => [...keys].some(code => controls[code] === name) || [...touch.values()].includes(name);
    return {
      direction: Number(active("right")) - Number(active("left")),
      crouch: active("down"),
      jump: active("jump"),
      eyes: active("eyes"),
      swing: swingTap
    };
  }
  function clearInput() {
    keys.clear();
    touch.clear();
    jumpTap = false;
    swingTap = false;
    document.querySelectorAll(".touch-controls .active").forEach(button => button.classList.remove("active"));
  }

  function enterArena(large) {
    if (arenaOpening) return;
    if (room) {
      if (!room.guest) {
        room.enterArena({ giant: large, sizes: { lello: progress.mallets.lello.size, lilli: progress.mallets.lilli.size } });
      }
      return;
    }
    arenaOpening = true;
    clearInput();
    const next = new URL("arena.html", location.href);
    next.searchParams.set("grande", large);
    for (const kind of ["lello", "lilli"]) next.searchParams.set(kind, String(progress.mallets[kind].size));
    const fade = document.createElement("div");
    fade.className = "arena-transition";
    fade.setAttribute("role", "status");
    fade.textContent = "Si apre il Santuario delle Rose…";
    document.body.append(fade);
    window.setTimeout(() => location.assign(next.href), 840);
  }

  function simulate(input, partnerInput) {
    const before = game.player;
    game.update(input, dt, partnerInput);
    const encounterView = partnerInput
      ? { x: Math.max(0, game.player.x - 240), y: game.player.y - 470, width: 840, height: 690 }
      : view;
    if (before === game.player) mischief.update(dt, input, encounterView, partnerInput);
    else mischief.reset();
  }

  function playEvents() {
    for (const event of game.events) {
      if (event.type === "heart") {
        const { x, y, value } = event.heart;
        burst(x, y, "#d8548b", value > 1 ? 12 : 7, "+" + value);
        tone("heart");
        refreshCounters();
      } else if (event.type === "jump" && event.body === localBody()) {
        burst(event.body.x, event.body.y - 2, "#ffc2cf", 4);
        tone("jump");
      } else if (event.type === "reset") {
        fell++;
        resetCamera(true);
        toast(progress.house ? "Siete tornati a casa." : "Di nuovo insieme, alla partenza.", fell === 1 ? 2.9 : 1.85);
      }
    }
    game.events.length = 0;
    for (const event of mischief.events) {
      if (event.type === "point") {
        refreshMallets();
        tone("point");
      } else if (event.type === "alarm") {
        tone("alarm");
      } else if (event.type === "bonk") {
        const tall = Math.min(mischief.actors[event.target].size, event.size);
        const label = event.grew ? "BONK!  ×" + growth.format(event.size) : "BONK!";
        burst(event.x, event.y - 83 * tall, event.kind === "lello" ? "#50a7cd" : "#e275a0", 16, label);
        tone("bonk");
        refreshMallets();
        if (event.grew && event.size === 5) enterArena(event.target);
      } else if (event.type === "miss" && event.kind === localKind) {
        toast("Avvicinati a " + nameOf(otherBody().kind) + " per colpire.", 1.4);
      }
    }
    mischief.events.length = 0;
    if (localBody().x >= 590) visitedCliff = true;
    if (localBody().x >= 1270) visitedGap = true;
    recenter();
    world.prune(localBody().x);
  }

  function frame(now) {
    const passed = Math.min(.07, (now - lastFrame) / 1000);
    lastFrame = now;
    if (arenaFrame) {
      requestAnimationFrame(frame);
      return;
    }
    time += passed;
    if (toastTimer > 0) {
      toastTimer -= passed;
      if (toastTimer <= 0) $("toast").hidden = true;
    }
    if (room?.playing) {
      const input = shop.open || placing ? { direction: 0, crouch: false, eyes: false, jump: false, swing: false } : readInput();
      room.update(passed, LelliniOnline.packPlatform(input, !shop.open && !placing && jumpTap));
      jumpTap = swingTap = false;
      playEvents();
    } else if (!online && !shop.open && !placing && !arenaOpening) {
      accumulator += passed;
      const input = readInput();
      input.jump ||= jumpTap;
      while (accumulator >= dt) {
        simulate(input);
        jumpTap = false;
        swingTap = false;
        input.swing = false;
        accumulator -= dt;
      }
      playEvents();
    } else {
      accumulator = 0;
    }
    updateGuide();
    updateEncounter();
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx * passed;
      p.y += p.vy * passed;
      if (!p.label) p.vy += 92 * passed;
      p.life -= passed;
      if (p.life <= 0) particles.splice(i, 1);
    }
    ctx.setTransform(density * scale, 0, 0, density * scale, 0, 0);
    LelliniArt.render(ctx, view, game, time, particles, ghost, mischief);
    requestAnimationFrame(frame);
  }

  function pointerSpot(event) {
    const bounds = canvas.getBoundingClientRect();
    return game.houseSpot(view.x + (event.clientX - bounds.left) / scale, view.y + (event.clientY - bounds.top) / scale);
  }
  function place(spot) {
    if (!spot) {
      toast("Qui la casa non ha abbastanza terreno sotto.");
      return;
    }
    if (room) {
      room.command({ action: "place", ...spot });
      cancelPlacement();
      return;
    }
    applyPlacement(spot);
  }
  function applyPlacement(spot) {
    if (!progress.place(spot)) return;
    placing = false;
    ghost = null;
    playground.classList.remove("placing");
    $("placement").hidden = true;
    canvas.focus({ preventScroll: true });
    refreshCounters();
    burst(spot.x, spot.y - 62, "#da5685", 26);
    tone("house");
    toast("La casetta è piazzata. Questo è il vostro checkpoint!");
  }
  function cancelPlacement() {
    placing = false;
    ghost = null;
    playground.classList.remove("placing");
    $("placement").hidden = true;
  }
  function goHome() {
    if (room) room.command({ action: "home" });
    else applyHome();
  }
  function applyHome() {
    if (!progress.house) return;
    cancelPlacement();
    clearInput();
    game.reset();
    mischief.reset();
    resetCamera(false);
    canvas.focus({ preventScroll: true });
    toast("Siete tornati a casa.");
  }

  $("shop-open").onclick = () => {
    cancelPlacement();
    clearInput();
    refreshCounters();
    shop.showModal();
    $("shop-close").focus();
  };
  $("shop-close").onclick = () => shop.close();
  shop.addEventListener("close", () => {
    if (!placing) canvas.focus({ preventScroll: true });
  });
  shop.addEventListener("click", event => {
    if (event.target !== shop) return;
    const bounds = shop.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientY < bounds.top ||
        event.clientX > bounds.right || event.clientY > bounds.bottom) shop.close();
  });
  $("buy-house").onclick = () => {
    shop.close();
    placing = true;
    ghost = game.houseSpot(localBody().x);
    playground.classList.add("placing");
    $("placement").hidden = false;
    $("place-near").focus();
  };
  function buyChild() {
    if (!progress.buyChild()) return false;
    refreshCounters();
    tone("child");
    const spot = progress.house;
    burst(spot.x, spot.y - 58, "#f584a5", 22);
    toast(progress.children === 1 ? "È nato il vostro primo figlio!" : "La famiglia cresce. Figli: " + progress.children + ".");
    return true;
  }
  function buyUpgrade() {
    if (!progress.upgrade()) return false;
    refreshCounters();
    tone("upgrade");
    const spot = progress.house;
    burst(spot.x, spot.y - 78, "#e3628b", 26);
    toast("La casetta ora ospita fino a " + progress.capacity + " figli.");
    return true;
  }
  $("buy-child").onclick = () => {
    if (room) room.command({ action: "child" });
    else if (!buyChild()) return;
    shop.close();
  };
  $("buy-upgrade").onclick = () => {
    if (room) room.command({ action: "upgrade" });
    else if (!buyUpgrade()) return;
    shop.close();
  };
  $("audio").onclick = async event => {
    if (event.detail > 0) canvas.focus({ preventScroll: true });
    enabledAudio = !enabledAudio;
    if (enabledAudio && !audio) {
      try { audio = new AudioContext(); } catch { enabledAudio = false; }
    }
    if (enabledAudio) {
      try { await audio.resume(); } catch { enabledAudio = false; }
      tone("heart");
    }
    $("audio").setAttribute("aria-pressed", String(enabledAudio));
    $("audio").setAttribute("aria-label", enabledAudio ? "Disattiva audio" : "Attiva audio");
  };
  $("return-home").onclick = goHome;
  $("place-near").onclick = () => place(game.houseSpot(localBody().x));
  $("place-cancel").onclick = cancelPlacement;
  canvas.addEventListener("pointermove", event => { if (placing) ghost = pointerSpot(event); });
  canvas.addEventListener("pointerdown", event => {
    if (placing) place(pointerSpot(event));
    else if (document.activeElement instanceof HTMLButtonElement) document.activeElement.blur();
  });
  canvas.addEventListener("pointerleave", () => { if (placing) ghost = null; });

  window.addEventListener("keydown", event => {
    if (arenaOpening || (online && !room?.playing) || shop.open || event.ctrlKey || event.metaKey || event.altKey) return;
    if (placing) {
      if (event.code === "Escape") { event.preventDefault(); cancelPlacement(); }
      return;
    }
    if (event.code === "KeyR" && !event.repeat && progress.house) {
      event.preventDefault();
      goHome();
      return;
    }
    if (event.code === "Space" && event.target instanceof HTMLButtonElement) return;
    const state = controls[event.code];
    if (state) {
      event.preventDefault();
      keys.add(event.code);
      if (state === "jump" && !event.repeat) jumpTap = true;
      if (state === "swing" && !event.repeat) swingTap = true;
    }
  });
  window.addEventListener("keyup", event => {
    keys.delete(event.code);
  });
  window.addEventListener("blur", clearInput);
  document.addEventListener("visibilitychange", () => { if (document.hidden) clearInput(); });
  document.querySelectorAll(".touch-controls button").forEach(button => {
    button.addEventListener("pointerdown", event => {
      event.preventDefault();
      button.setPointerCapture(event.pointerId);
      touch.set(event.pointerId, button.dataset.control);
      if (button.dataset.control === "jump") jumpTap = true;
      if (button.dataset.control === "swing") swingTap = true;
      button.classList.add("active");
    });
    const release = event => {
      touch.delete(event.pointerId);
      if (!Array.from(touch.values()).includes(button.dataset.control)) button.classList.remove("active");
    };
    button.addEventListener("pointerup", release);
    button.addEventListener("pointercancel", release);
    button.addEventListener("lostpointercapture", release);
  });

  function runCommand(command) {
    if (command.action === "place") {
      // A placement request must be within reach of the current play area on both peers.
      const nearest = Math.min(Math.abs(command.x - game.player.x), Math.abs(command.x - game.partner.x));
      if (nearest > 2000) return;
      const spot = game.houseSpot(command.x, command.y);
      if (spot) applyPlacement(spot);
    } else if (command.action === "child") buyChild();
    else if (command.action === "upgrade") buyUpgrade();
    else if (command.action === "home") applyHome();
  }

  function openArena(lineup) {
    arenaOpening = true;
    cancelPlacement();
    if (shop.open) shop.close();
    clearInput();

    arenaFade = document.createElement("div");
    arenaFade.className = "arena-transition";
    arenaFade.setAttribute("role", "status");
    arenaFade.textContent = "Si apre il Santuario delle Rose…";
    document.body.append(arenaFade);

    window.LelliniArenaRoom = {
      lineup,
      guest: room.guest,
      get playing() { return room.playing && room.phase === "arena"; },
      attach(handlers) { arenaHandlers = handlers; },
      ready() { room.ready(); },
      fail(message) { room.fail(message); },
      update(elapsed, input) { room.update(elapsed, LelliniOnline.packArena(input)); },
      rematch() { room.rematch(); }
    };
    arenaFrame = document.createElement("iframe");
    arenaFrame.id = "online-arena";
    arenaFrame.className = "room-arena";
    arenaFrame.title = "Santuario delle Rose";
    arenaFrame.allowFullscreen = true;
    arenaFrame.src = "arena.html?sessione=3";
    document.body.append(arenaFrame);
  }

  function setupRoom() {
    const lobby = $("room-lobby");
    const status = $("room-status");
    const start = $("create-room");
    const invite = $("invite-link");
    const copy = $("copy-invite");
    const share = $("share-invite");
    const notice = $("online-notice");
    $("online-link").hidden = true;
    lobby.showModal();
    if (!window.LelliniOnline || location.protocol === "file:") {
      status.textContent = "Apri Lellini dal sito per giocare online.";
      start.hidden = true;
      return;
    }
    share.hidden = typeof navigator.share !== "function";

    room = new LelliniOnline.Room({
      code,
      onStatus(message, retry = true) {
        if (arenaFrame) {
          arenaFrame.remove();
          arenaFade?.remove();
          arenaFrame = arenaFade = arenaHandlers = null;
          delete window.LelliniArenaRoom;
        }
        arenaOpening = false;
        $("online-player").hidden = true;
        cancelPlacement();
        clearInput();
        if (shop.open) shop.close();
        if (!lobby.open) lobby.showModal();
        status.textContent = message;
        start.textContent = code === null ? "Crea stanza" : "Riprova";
        start.hidden = !retry;
      },
      onInvite(link) {
        invite.value = link || "";
        $("room-invite").hidden = !link;
        copy.textContent = "Copia link";
      },
      onRound(phase) {
        if (phase === "arena") {
          arenaFade?.remove();
          arenaFade = null;
          arenaHandlers?.round();
          arenaFrame?.focus();
          return;
        }
        progress = new Progress(null, world);
        game = new Game(world, progress);
        // Both peers replay the same controls and use the same encounters regardless of screen size.
        mischief = new LelliniMischief.Mischief(game, rng(Number.parseInt(room.code.slice(0, 8), 16)));
        visitedCliff = visitedGap = false;
        clearInput();
        lobby.close();
        const player = $("online-player");
        player.textContent = "Tu giochi con " + nameOf(localKind);
        player.hidden = false;
        $("place-near").textContent = "Vicino a " + nameOf(localKind);
        refreshCounters();
        refreshMallets();
        resetCamera(false);
        canvas.focus({ preventScroll: true });
      },
      onArena: openArena,
      onPause(message) {
        if (arenaHandlers) arenaHandlers.pause(message);
        else {
          notice.textContent = message;
          notice.hidden = !message;
          if (message) clearInput();
        }
      },
      onStep(host, guest, ...commands) {
        if (room.phase === "arena") {
          arenaHandlers?.step(host, guest);
          return;
        }
        for (const command of commands) runCommand(command);
        const lello = LelliniOnline.unpackPlatform(host);
        const lilli = LelliniOnline.unpackPlatform(guest);
        simulate(lello, lilli);
        lello.swing = lilli.swing = false;
        simulate(lello, lilli);
      }
    });
    start.addEventListener("click", () => room.open());
    invite.addEventListener("click", () => invite.select());
    async function copyInvite() {
      try {
        await navigator.clipboard.writeText(invite.value);
      } catch {
        invite.focus();
        invite.select();
        if (!document.execCommand?.("copy")) {
          status.textContent = "Il link è selezionato. Copialo e invialo.";
          return;
        }
      }
      copy.textContent = "Copiato!";
    }
    copy.addEventListener("click", copyInvite);
    share.addEventListener("click", async () => {
      try {
        await navigator.share({ url: invite.value });
      } catch (error) {
        if (error.name !== "AbortError") await copyInvite();
      }
    });
    lobby.addEventListener("cancel", event => {
      event.preventDefault();
      location.assign("./");
    });
    let resumeLobby = false;
    window.addEventListener("pagehide", event => {
      resumeLobby = event.persisted && room.epoch === 0;
      if (resumeLobby) room.visibility(false);
      else room.close();
    });
    window.addEventListener("pageshow", event => {
      if (!event.persisted) return;
      if (resumeLobby) room.visibility(!document.hidden);
      else room.fail("La partita è terminata quando hai lasciato la pagina. Riprova.");
    });
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) clearInput();
      room.visibility(!document.hidden);
    });
    if (code !== null) room.open();
  }

  new ResizeObserver(resize).observe(playground);
  refreshCounters();
  refreshMallets();
  resize();
  if (online) setupRoom();
  requestAnimationFrame(frame);
})();
