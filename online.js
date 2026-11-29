(() => {
  "use strict";

  const protocol = "lellini-v2";
  const roomPattern = /^[a-f0-9]{24}$/;
  const step = 1 / 60;
  const maxSteps = 6;
  const maxQueued = 360;
  const actionKeys = ["punch", "dodge", "hammer", "jump"];
  const neutral = [0, 0, 0, 0, 0, 0];
  // Phones on mobile data sit behind the carrier's NAT and can only meet through a TURN relay.
  // PeerJS's built-in relay (eu-0/us-0.turn.peerjs.com) no longer exists, so the servers are listed here.
  const iceServers = [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }];
  // Address that hands out the relay credentials as an iceServers list (Metered's credentials API,
  // or a small Worker for Cloudflare). Empty: no relay, only devices on friendly networks connect.
  const relayUrl = "";
  let relayServers;
  // Signalling-server errors: unless the peer is destroyed, PeerJS follows them with "disconnected".
  const serverErrors = new Set(["network", "socket-error", "socket-closed", "server-error", "disconnected"]);
  const linkWait = 20000;
  const hostWait = 180000;
  const knockEvery = 3000;
  const maxLinkFailures = 3;
  const maxRejoins = 8;
  let peerScript;

  function loadPeer() {
    if (globalThis.Peer) return Promise.resolve(globalThis.Peer);
    if (!peerScript) {
      peerScript = new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = "vendor/peerjs-1.5.5.min.js";
        script.onload = () => globalThis.Peer ? resolve(globalThis.Peer) : reject(new Error("PeerJS assente"));
        script.onerror = reject;
        document.head.append(script);
      }).catch(error => {
        peerScript = null;
        throw error;
      });
    }
    return peerScript;
  }

  function loadRelay() {
    if (!relayUrl) return Promise.resolve([]);
    relayServers ??= fetch(relayUrl, { signal: AbortSignal.timeout(5000) })
      .then(response => response.ok ? response.json() : Promise.reject(new Error("TURN " + response.status)))
      .then(data => {
        const list = Array.isArray(data) ? data : data?.iceServers;
        if (!Array.isArray(list)) throw new Error("TURN: risposta senza iceServers");
        return list;
      })
      .catch(() => {
        relayServers = null;
        return [];
      });
    return relayServers;
  }

  function packArena(input) {
    return [
      input.move.x, input.move.z, input.ahead, input.lateral,
      Math.atan2(Math.sin(input.facing), Math.cos(input.facing))
    ].map(value => Math.round(value * 10000) / 10000)
      .concat(actionKeys.reduce((mask, key, i) => mask | (input[key] ? 1 << i : 0), 0));
  }

  function validInput(input) {
    return Array.isArray(input) && input.length === 6 &&
      input.slice(0, 4).every(value => Number.isFinite(value) && Math.abs(value) <= 1) &&
      Number.isFinite(input[4]) && Math.abs(input[4]) <= 3.142 &&
      Number.isInteger(input[5]) && input[5] >= 0 && input[5] <= 15;
  }

  function unpackArena(input, target) {
    const [x, z, ahead, lateral, facing, mask] = input;
    target.move.set(x, 0, z);
    target.ahead = ahead;
    target.lateral = lateral;
    target.facing = facing;
    for (let i = 0; i < actionKeys.length; i++) target[actionKeys[i]] = Boolean(mask & (1 << i));
    return target;
  }

  function packPlatform(input, jumpTap) {
    return [input.direction, Number(input.crouch), Number(input.eyes), Number(input.jump), 0,
      (input.swing ? 1 : 0) | (jumpTap ? 2 : 0)];
  }

  function unpackPlatform([direction, crouch, eyes, jump, , mask]) {
    return { direction, crouch: Boolean(crouch), eyes: Boolean(eyes), jump: Boolean(jump || (mask & 2)), swing: Boolean(mask & 1) };
  }

  function validCommand(command) {
    return command && (["home", "child", "upgrade"].includes(command.action) ||
      (command.action === "place" && Number.isFinite(command.x) && Number.isFinite(command.y)));
  }

  function validLineup(lineup) {
    return lineup && ["lello", "lilli"].includes(lineup.giant) &&
      lineup.sizes?.[lineup.giant] === 5 &&
      ["lello", "lilli"].every(kind => Number.isFinite(lineup.sizes[kind]) &&
        lineup.sizes[kind] >= 1 && lineup.sizes[kind] <= 5);
  }

  class Room {
    constructor({ code, onStatus, onInvite, onRound, onArena, onPause, onStep }) {
      this.guest = code !== null;
      this.code = code;
      this.onStatus = onStatus;
      this.onInvite = onInvite;
      this.onRound = onRound;
      this.onArena = onArena;
      this.onPause = onPause;
      this.onStep = onStep;
      this.epoch = 0;
      this.localReady = false;
      this.visible = !document.hidden;
      this.close();
    }

    async open() {
      this.close();
      this.onInvite(null);
      if (this.guest && !roomPattern.test(this.code)) {
        this.onStatus("Il link d’invito è incompleto. Chiedi all’altra persona di copiarlo di nuovo.");
        return;
      }
      const unsupportedBrowser = "Apri il link in Safari, Chrome o Firefox per giocare online.";
      if (typeof globalThis.RTCPeerConnection !== "function") {
        this.onStatus(unsupportedBrowser);
        return;
      }
      this.onStatus(this.guest ? "Connessione alla stanza…" : "Creazione della stanza…", false);
      this.timer = setTimeout(() => this.fail("La connessione è scaduta. Riprova."), 18000);
      const attempt = this.attempt;
      try {
        const [Peer, relay] = await Promise.all([loadPeer(), loadRelay()]);
        if (attempt !== this.attempt) return;
        const peerOptions = { secure: true, config: { iceServers: [...iceServers, ...relay] } };
        if (!this.guest) {
          this.code = Array.from(crypto.getRandomValues(new Uint8Array(12)), value => value.toString(16).padStart(2, "0")).join("");
        }
        this.hostId = protocol + "-" + this.code;
        const peer = this.guest ? new Peer(peerOptions) : new Peer(this.hostId, peerOptions);
        this.peer = peer;
        peer.on("open", () => {
          // Also fires again after rejoinServer, with the same id.
          if (this.peer !== peer || this.connection?.open) return;
          clearTimeout(this.timer);
          this.rejoins = 0;
          if (this.guest) this.knock();
          else this.waitForGuest();
        });
        peer.on("connection", connection => {
          if (this.peer !== peer || this.guest || connection.metadata !== protocol) {
            connection.close();
          } else if (this.connection?.open) {
            connection.on("open", () => {
              connection.send({ type: "busy" });
              setTimeout(() => connection.close(), 400);
            });
          } else {
            // A guest knocking again replaces its own attempt that never opened.
            this.dropLink();
            this.attach(connection);
          }
        });
        peer.on("error", error => {
          if (this.peer !== peer) return;
          if (serverErrors.has(error.type) && (this.connection?.open || !peer.destroyed)) return;
          if (error.type === "browser-incompatible") this.fail(unsupportedBrowser);
          else if (this.guest && error.type === "peer-unavailable") this.knockLater(true);
          else if (error.type === "webrtc" && this.connection && !this.connection.open) this.linkFailed(this.connection);
          else this.fail("Connessione multiplayer non riuscita. Controlla la rete e riprova.");
        });
        peer.on("disconnected", () => {
          // A running game talks browser to browser and no longer needs the server.
          if (this.peer === peer && !this.connection?.open) this.rejoinServer();
        });
        peer.on("close", () => {
          if (this.peer === peer) this.fail("Connessione multiplayer non riuscita. Controlla la rete e riprova.");
        });
      } catch {
        if (attempt === this.attempt) this.fail("Impossibile avviare il multiplayer. Ricarica la pagina e riprova.");
      }
    }

    waitForGuest() {
      const link = new URL("./", location.href);
      link.searchParams.set("stanza", this.code);
      this.onInvite(link.href);
      this.onStatus("Stanza aperta. Invia il link, poi torna su questa pagina: la stanza ti aspetta.", false);
    }

    rejoinServer() {
      const peer = this.peer;
      clearTimeout(this.serverTimer);
      // On a phone the page loses the server while it is away sending the link: rejoin once it is back on screen.
      if (!peer?.disconnected || peer.destroyed || this.connection?.open || !this.visible) return;
      if (++this.rejoins > maxRejoins) {
        this.fail("Connessione al servizio interrotta. Riprova.");
        return;
      }
      this.onStatus("Riconnessione al servizio…", false);
      this.serverTimer = setTimeout(() => {
        if (this.peer === peer && peer.disconnected && !peer.destroyed) peer.reconnect();
      }, Math.min(8000, 250 * 2 ** this.rejoins));
    }

    knock() {
      const peer = this.peer;
      clearTimeout(this.knockTimer);
      if (!peer || peer.destroyed || this.connection?.open) return;
      if (peer.disconnected) {
        this.rejoinServer();
        return;
      }
      this.knockSince ||= performance.now();
      this.dropLink();
      this.attach(peer.connect(this.hostId, { serialization: "json", reliable: true, metadata: protocol }));
    }

    knockLater(away) {
      // The host's phone may still be in another app sending the link: keep knocking for a while.
      this.dropLink();
      if (away ? performance.now() - this.knockSince > hostWait : ++this.linkFailures >= maxLinkFailures) {
        this.fail(away
          ? "Stanza non disponibile. Verifica che chi ti ha invitato abbia ancora il gioco aperto."
          : "I due dispositivi non riescono a collegarsi da queste reti. Riprova, oppure collegatevi alla stessa Wi-Fi.");
        return;
      }
      this.onStatus(away
        ? "Aspetto chi ti ha invitato: deve tornare sul gioco. Tieni aperta questa pagina."
        : "Il collegamento non è riuscito. Riprovo…", false);
      this.knockTimer = setTimeout(() => this.knock(), knockEvery);
    }

    linkFailed(connection) {
      if (this.connection !== connection) return;
      if (this.guest) this.knockLater(false);
      else {
        this.dropLink();
        this.onStatus("Il collegamento con l’altra persona non è riuscito. La stanza resta aperta.", false);
      }
    }

    dropLink() {
      const connection = this.connection;
      this.connection = null;
      clearTimeout(this.linkTimer);
      connection?.close();
    }

    attach(connection) {
      this.connection = connection;
      let opened = false;
      clearTimeout(this.linkTimer);
      this.linkTimer = setTimeout(() => this.linkFailed(connection), linkWait);
      connection.on("open", () => {
        if (this.connection !== connection) return;
        opened = true;
        clearTimeout(this.linkTimer);
        clearTimeout(this.timer);
        this.lastPacket = performance.now();
        this.heartbeat = setInterval(() => {
          if (performance.now() - this.lastPacket > 35000) this.fail("L’altra persona ha perso la connessione.");
          else this.send({ type: "ping" });
        }, 5000);
        this.onStatus("Connessione stabilita. Aspettiamo che entrambi i giochi siano pronti…", false);
        this.announceReady();
        this.maybeStart();
      });
      connection.on("data", message => {
        if (this.connection === connection) this.receive(message);
      });
      const dropped = () => {
        if (this.connection !== connection) return;
        if (opened) this.fail("L’altra persona ha lasciato la stanza o perso la connessione.");
        else this.linkFailed(connection);
      };
      connection.on("close", dropped);
      connection.on("error", dropped);
    }

    send(message) {
      if (!this.connection?.open) return false;
      try {
        this.connection.send(message);
        return true;
      } catch {
        this.fail("La connessione si è interrotta. Riprova.");
        return false;
      }
    }

    ready() {
      if (this.localReady) return;
      this.localReady = true;
      this.announceReady();
      this.maybeStart();
    }

    announceReady() {
      this.send({ type: "ready", phase: this.phase, ready: this.localReady, visible: this.visible });
    }

    visibility(visible) {
      this.visible = visible;
      this.send({ type: "visibility", visible });
      this.refreshPause();
      if (visible) this.rejoinServer();
    }

    receive(message) {
      if (!message || typeof message !== "object") return;
      this.lastPacket = performance.now();
      const { type } = message;
      if (type === "busy" && this.guest && !this.playing) {
        this.fail("La stanza è già occupata. Chiedi un nuovo invito.");
      } else if (type === "ready" && message.phase === this.phase && !this.playing &&
          typeof message.ready === "boolean" && typeof message.visible === "boolean") {
        this.remoteReady = message.ready;
        this.remoteVisible = message.visible;
        this.maybeStart();
      } else if (type === "visibility" && typeof message.visible === "boolean") {
        this.remoteVisible = message.visible;
        this.refreshPause();
      } else if (type === "start" && this.guest && this.localReady && message.phase === this.phase &&
          message.epoch === this.epoch + 1) {
        this.begin(message.epoch);
      } else if (this.playing && message.epoch === this.epoch) {
        if (this.guest && type === "arena" && this.phase === "platform" && validLineup(message.lineup)) {
          this.prepareArena(message.lineup);
        } else if (this.guest && type === "ticks") this.receiveTicks(message);
        if (!this.guest && type === "input" && validInput(message.input)) {
          this.remoteInput = message.input;
          if (!this.paused) this.remoteActions |= message.input[5];
        }
        if (!this.guest && type === "command" && this.phase === "platform" && validCommand(message.command)) {
          if (this.commands.length < 8) this.commands.push(message.command);
        }
        if (!this.guest && type === "rematch" && this.phase === "arena") {
          this.remoteRematch = true;
          this.maybeStart();
        }
      }
    }

    receiveTicks({ first, ticks }) {
      if (first !== this.received || !Array.isArray(ticks) || !ticks.length || ticks.length > maxSteps ||
          !ticks.every(tick => Array.isArray(tick) && tick.length >= 2 && tick.length <= 10 &&
            validInput(tick[0]) && validInput(tick[1]) &&
            (tick.length === 2 || (this.phase === "platform" && tick.slice(2).every(validCommand))))) {
        this.fail("Le due partite non sono più sincronizzate. Crea una nuova stanza.");
        return;
      }
      if (this.queue.length + ticks.length > maxQueued) {
        this.fail("La partita è rimasta in sospeso troppo a lungo. Riprova.");
        return;
      }
      this.received += ticks.length;
      this.queue.push(...ticks);
    }

    rematch() {
      if (!this.playing || this.phase !== "arena") return;
      this.localRematch = true;
      if (this.guest) this.send({ type: "rematch", epoch: this.epoch });
      else this.maybeStart();
    }

    command(command) {
      if (!this.playing || this.phase !== "platform") return;
      if (this.guest) this.send({ type: "command", epoch: this.epoch, command });
      else if (this.commands.length < 8) this.commands.push(command);
    }

    enterArena(lineup) {
      if (this.guest || !this.playing || this.phase !== "platform" || !validLineup(lineup)) return;
      if (this.send({ type: "arena", epoch: this.epoch, lineup })) this.prepareArena(lineup);
    }

    prepareArena(lineup) {
      this.phase = "arena";
      this.playing = this.localReady = this.remoteReady = false;
      this.resetRound();
      this.onPause("");
      this.arenaTimer = setTimeout(() => this.fail("Il Santuario non si è caricato. Riprova a creare la stanza."), 90000);
      this.onArena(lineup);
    }

    maybeStart() {
      if (this.guest || !this.connection?.open || !this.localReady || !this.remoteReady ||
          (this.playing && !(this.localRematch && this.remoteRematch))) return;
      const epoch = this.epoch + 1;
      if (this.send({ type: "start", phase: this.phase, epoch })) this.begin(epoch);
    }

    begin(epoch) {
      this.epoch = epoch;
      clearTimeout(this.arenaTimer);
      this.resetRound();
      this.playing = true;
      this.onRound(this.phase);
      this.refreshPause();
    }

    resetRound() {
      this.queue = [];
      this.received = 0;
      this.tick = 0;
      this.accumulator = 0;
      this.remoteInput = neutral;
      this.commands = [];
      this.localActions = this.remoteActions = 0;
      this.lastInput = "";
      this.localRematch = this.remoteRematch = false;
      this.paused = false;
    }

    refreshPause() {
      if (!this.playing) return;
      const paused = !this.visible || !this.remoteVisible;
      if (this.paused !== paused) {
        this.paused = paused;
        this.accumulator = 0;
        this.localActions = this.remoteActions = 0;
        this.remoteInput = neutral;
        this.lastInput = "";
      }
      this.onPause(paused ? (this.visible ? "In pausa. L’altra persona deve tornare al gioco." : "In pausa. Torna al gioco per riprendere.") : "");
    }

    update(elapsed, input) {
      if (!this.playing) return;
      this.accumulator = Math.min(maxSteps * step, this.accumulator + Math.min(elapsed, .1));
      if (this.guest) {
        const key = input.slice(0, 5).join(",");
        if (!this.paused && (input[5] || key !== this.lastInput)) {
          this.lastInput = key;
          if (!this.send({ type: "input", epoch: this.epoch, input })) return;
        }
        // Keep a short queue to absorb uneven packet arrival without changing the simulation step.
        while (this.accumulator >= step && this.queue.length > (this.paused ? 0 : 2)) {
          this.onStep(...this.queue.shift());
          this.accumulator -= step;
          if (this.queue.length > 8) this.accumulator += step / 2;
        }
        this.accumulator = Math.min(this.accumulator, step);
        return;
      }

      if (this.paused) return;
      this.localActions |= input[5];
      const ticks = [];
      while (this.accumulator >= step && ticks.length < maxSteps) {
        const host = [...input.slice(0, 5), this.localActions];
        const guest = [...this.remoteInput.slice(0, 5), this.remoteActions];
        this.localActions = this.remoteActions = 0;
        const tick = [host, guest, ...this.commands.splice(0)];
        this.onStep(...tick);
        ticks.push(tick);
        this.accumulator -= step;
      }
      if (!ticks.length) return;
      this.send({ type: "ticks", epoch: this.epoch, first: this.tick, ticks });
      this.tick += ticks.length;
    }

    fail(message) {
      this.close();
      this.onInvite(null);
      this.onPause("");
      this.onStatus(message);
    }

    close() {
      this.attempt = (this.attempt ?? 0) + 1;
      this.phase = "platform";
      this.localReady = true;
      this.playing = this.remoteReady = false;
      this.remoteVisible = true;
      this.epoch = 0;
      this.knockSince = this.linkFailures = this.rejoins = 0;
      this.resetRound();
      clearTimeout(this.timer);
      clearTimeout(this.linkTimer);
      clearTimeout(this.serverTimer);
      clearTimeout(this.knockTimer);
      clearTimeout(this.arenaTimer);
      clearInterval(this.heartbeat);
      const peer = this.peer;
      this.connection = this.peer = null;
      peer?.destroy();
    }
  }

  globalThis.LelliniOnline = { Room, step, packArena, unpackArena, packPlatform, unpackPlatform };
})();
