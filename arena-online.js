(() => {
  "use strict";

  const protocol = "lellini-arena-v1";
  const roomPattern = /^[a-f0-9]{24}$/;
  const step = 1 / 60;
  const maxSteps = 6;
  const maxQueued = 360;
  const actionKeys = ["punch", "dodge", "hammer", "jump"];
  const neutral = [0, 0, 0, 0, 0, 0];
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

  function pack(input) {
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

  function unpack(input, target) {
    const [x, z, ahead, lateral, facing, mask] = input;
    target.move.set(x, 0, z);
    target.ahead = ahead;
    target.lateral = lateral;
    target.facing = facing;
    for (let i = 0; i < actionKeys.length; i++) target[actionKeys[i]] = Boolean(mask & (1 << i));
    return target;
  }

  class Room {
    constructor({ code, onStatus, onInvite, onRound, onPause, onStep }) {
      this.guest = code !== null;
      this.code = code;
      this.onStatus = onStatus;
      this.onInvite = onInvite;
      this.onRound = onRound;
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
      this.onStatus(this.guest ? "Connessione alla stanza…" : "Creazione della stanza…", false);
      this.timer = setTimeout(() => this.fail("La connessione è scaduta. Riprova."), 18000);
      const attempt = this.attempt;
      let Peer;
      try {
        Peer = await loadPeer();
        if (attempt !== this.attempt) return;
        if (!this.guest) {
          this.code = Array.from(crypto.getRandomValues(new Uint8Array(12)), value => value.toString(16).padStart(2, "0")).join("");
        }
        const id = protocol + "-" + this.code;
        const peer = this.guest ? new Peer({ secure: true }) : new Peer(id, { secure: true });
        this.peer = peer;
        peer.on("open", () => {
          if (this.peer !== peer) return;
          if (this.guest) {
            this.attach(peer.connect(id, { serialization: "json", reliable: true, metadata: protocol }));
          } else {
            clearTimeout(this.timer);
            const link = new URL("arena.html", location.href);
            link.searchParams.set("stanza", this.code);
            this.onInvite(link.href);
            this.onStatus("Stanza aperta. Copia il link e tieni aperta questa pagina.", false);
          }
        });
        peer.on("connection", connection => {
          if (this.peer !== peer || this.guest || connection.metadata !== protocol) {
            connection.close();
          } else if (this.connection) {
            connection.on("open", () => {
              connection.send({ type: "busy" });
              setTimeout(() => connection.close(), 400);
            });
          } else this.attach(connection);
        });
        peer.on("error", error => {
          if (this.peer !== peer || (this.connection?.open && error.type === "network")) return;
          this.fail(error.type === "peer-unavailable"
            ? "Stanza non disponibile. Verifica che chi ti ha invitato abbia ancora il gioco aperto."
            : "Connessione multiplayer non riuscita. Controlla la rete e riprova.");
        });
        peer.on("disconnected", () => {
          if (this.peer === peer && !this.connection?.open) this.fail("Connessione al servizio interrotta. Riprova.");
        });
      } catch {
        if (attempt === this.attempt) this.fail("Il multiplayer non si è avviato. Riprova con un browser aggiornato.");
      }
    }

    attach(connection) {
      this.connection = connection;
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.fail("I due browser non sono riusciti a collegarsi. Riprova."), 20000);
      connection.on("open", () => {
        if (this.connection !== connection) return;
        clearTimeout(this.timer);
        this.lastPacket = performance.now();
        this.heartbeat = setInterval(() => {
          if (performance.now() - this.lastPacket > 35000) this.fail("L’altra persona ha perso la connessione.");
          else this.send({ type: "ping" });
        }, 5000);
        this.onStatus("Connessione stabilita. Aspettiamo che entrambi i giochi siano pronti…", false);
        this.send({ type: "ready", ready: this.localReady, visible: this.visible });
      });
      connection.on("data", message => {
        if (this.connection === connection) this.receive(message);
      });
      const dropped = () => {
        if (this.connection === connection) this.fail("L’altra persona ha lasciato la stanza o perso la connessione.");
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
      this.send({ type: "ready", ready: true, visible: this.visible });
      this.maybeStart();
    }

    visibility(visible) {
      this.visible = visible;
      this.send({ type: "visibility", visible });
      this.refreshPause();
    }

    receive(message) {
      if (!message || typeof message !== "object") return;
      this.lastPacket = performance.now();
      const { type } = message;
      if (type === "busy" && this.guest && !this.playing) {
        this.fail("La stanza è già occupata. Chiedi un nuovo invito.");
      } else if (type === "ready" && !this.playing && typeof message.ready === "boolean" && typeof message.visible === "boolean") {
        this.remoteReady = message.ready;
        this.remoteVisible = message.visible;
        this.maybeStart();
      } else if (type === "visibility" && typeof message.visible === "boolean") {
        this.remoteVisible = message.visible;
        this.refreshPause();
      } else if (type === "start" && this.guest && this.localReady && message.epoch === this.epoch + 1) {
        this.begin(message.epoch);
      } else if (this.playing && message.epoch === this.epoch) {
        if (this.guest && type === "ticks") this.receiveTicks(message);
        if (!this.guest && type === "input" && validInput(message.input)) {
          this.remoteInput = message.input;
          if (!this.paused) this.remoteActions |= message.input[5];
        }
        if (!this.guest && type === "rematch") {
          this.remoteRematch = true;
          this.maybeStart();
        }
      }
    }

    receiveTicks({ first, ticks }) {
      if (first !== this.received || !Array.isArray(ticks) || !ticks.length || ticks.length > maxSteps ||
          !ticks.every(pair => Array.isArray(pair) && pair.length === 2 && pair.every(validInput))) {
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
      if (!this.playing) return;
      this.localRematch = true;
      if (this.guest) this.send({ type: "rematch", epoch: this.epoch });
      else this.maybeStart();
    }

    maybeStart() {
      if (this.guest || !this.connection?.open || !this.localReady || !this.remoteReady ||
          (this.playing && !(this.localRematch && this.remoteRematch))) return;
      const epoch = this.epoch + 1;
      if (this.send({ type: "start", epoch })) this.begin(epoch);
    }

    begin(epoch) {
      this.epoch = epoch;
      this.resetRound();
      this.playing = true;
      this.onRound();
      this.refreshPause();
    }

    resetRound() {
      this.queue = [];
      this.received = 0;
      this.tick = 0;
      this.accumulator = 0;
      this.remoteInput = neutral;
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

    update(elapsed, rawInput) {
      if (!this.playing) return;
      this.accumulator = Math.min(maxSteps * step, this.accumulator + Math.min(elapsed, .1));
      if (this.guest) {
        const input = pack(rawInput);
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
      const input = pack(rawInput);
      this.localActions |= input[5];
      const ticks = [];
      while (this.accumulator >= step && ticks.length < maxSteps) {
        const host = [...input.slice(0, 5), this.localActions];
        const guest = [...this.remoteInput.slice(0, 5), this.remoteActions];
        this.localActions = this.remoteActions = 0;
        this.onStep(host, guest);
        ticks.push([host, guest]);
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
      this.playing = this.remoteReady = false;
      this.remoteVisible = true;
      this.epoch = 0;
      this.resetRound();
      clearTimeout(this.timer);
      clearInterval(this.heartbeat);
      const peer = this.peer;
      this.connection = this.peer = null;
      peer?.destroy();
    }
  }

  globalThis.LelliniOnline = { Room, step, unpack };
})();
