/* The simulation is shared by the game and its physics checks. Positions are
 * measured at each character's feet, with positive Y pointing down. */
(() => {
  "use strict";

  const CHUNK = 1740;
  const GRAVITY = 1440;
  const JUMP = 588;
  const BOOST = 660;
  const RADIUS = 17;
  const CROUCH_HEIGHT = 43;
  const THREAD = 248;
  const STEP = 107;
  const HOUSE_COST = 12n;
  const CHILD_COST = 6n;
  const UPGRADE_COST = 25n;
  const SAVE_KEY = "lellini.v1";

  const clamp = (x, min, max) => Math.max(min, Math.min(max, x));
  const sign = x => Math.sign(x);
  const approach = (value, target, limit) => value + clamp(target - value, -limit, limit);

  function rng(seed) {
    let state = seed | 0;
    return () => {
      state = (state + 0x6D2B79F5) | 0;
      let h = Math.imul(state ^ (state >>> 15), state | 1);
      h ^= h + Math.imul(h ^ (h >>> 7), h | 61);
      return ((h ^ (h >>> 14)) >>> 0) / 4294967296;
    };
  }

  function makeChunk(index) {
    const random = rng(Math.imul(index + 1, 935177) ^ 0x1241f);
    const pick = (a, b) => Math.floor(a + (b + 1 - a) * random());
    const surfaces = [];
    const hearts = [];
    const offset = index * CHUNK;
    function ground(left, right, top) {
      surfaces.push({ id: index + ":" + surfaces.length, left: offset + left, right: offset + right, top });
    }
    function heart(x, y, value = 1) {
      hearts.push({ id: hearts.length, x: x + offset, y, value, index });
    }
    if (index === 0) {
      ground(0, 560, 535);
      ground(560, 894, 368);
      ground(894, 1130, 448);
      ground(1252, 1490, 431);
      ground(1490, CHUNK, 535);
      [270, 330, 393, 452].forEach(x => heart(x, 492));
      heart(515, 435);
      [625, 690, 754].forEach(x => heart(x, 324));
      heart(822, 309, 3);
      heart(955, 404);
      heart(1021, 403);
      heart(1102, 385);
      heart(1176, 330, 3);
      [1295, 1357, 1420].forEach(x => heart(x, 385));
      [1548, 1615, 1680].forEach(x => heart(x, 492));
    } else {
      const first = pick(244, 346);
      const high = pick(149, 169);
      const variant = Math.floor(random() * 4);
      const middle = pick(744, 858);
      const gap = pick(100, 136);
      switch (variant) {
        case 0:
          ground(0, first, 535);
          ground(first, middle, 535 - high);
          ground(middle, 1080, 465);
          ground(1080 + gap, 1460, 432);
          ground(1460, CHUNK, 535);
          break;
        case 1:
          ground(0, first, 535);
          ground(first + gap, middle, 505);
          ground(middle, 1190, 505 - high);
          ground(1190, 1470, 459);
          ground(1470, CHUNK, 535);
          break;
        case 2:
          ground(0, first, 535);
          ground(first, middle, 475);
          ground(middle + gap, 1190, 434);
          ground(1190, 1435, 458);
          ground(1435, CHUNK, 535);
          break;
        default:
          ground(0, first, 535);
          ground(first, middle, 535 - high);
          ground(middle + gap, 1240, 391);
          ground(1240, 1475, 462);
          ground(1475, CHUNK, 535);
          break;
      }
      surfaces.forEach((s, i) => {
        for (let x = s.left - offset + 48; x < s.right - offset - 24; x += pick(47, 66)) {
          const special = hearts.length % 6 === 4;
          heart(x, s.top - (special ? pick(65, 98) : pick(40, 49)), special ? 3 + Math.floor(index / 10) : 1);
        }
        const next = surfaces[i + 1];
        if (next && next.left > s.right) {
          heart((next.left + s.right) / 2 - offset, Math.min(s.top, next.top) - 98, 4 + Math.floor(index / 8));
        }
      });
    }
    return { index, surfaces, hearts };
  }

  class World {
    constructor() { this.chunks = new Map(); }
    chunk(index) {
      if (!this.chunks.has(index)) this.chunks.set(index, makeChunk(index));
      return this.chunks.get(index);
    }
    *between(left, right) {
      const first = Math.max(0, Math.floor(left / CHUNK));
      const last = Math.floor(right / CHUNK);
      for (let i = first; i <= last; i++) yield this.chunk(i);
    }
    prune(x) {
      const center = Math.floor(x / CHUNK);
      for (const index of this.chunks.keys()) if (Math.abs(index - center) > 3) this.chunks.delete(index);
    }
    near(x, range = 270) {
      return Array.from(this.between(x - range, x + range)).flatMap(chunk => chunk.surfaces)
        .filter(surface => surface.left <= x + range && surface.right >= x - range);
    }
    at(x) {
      if (x < 0) return null;
      return this.chunk(Math.floor(x / CHUNK)).surfaces.find(s => x >= s.left && x < s.right) ?? null;
    }
    adjacent(surface, direction) {
      const edge = direction > 0 ? surface.right : surface.left;
      const nearby = this.near(edge, 190);
      return direction > 0
        ? nearby.find(other => other.id !== surface.id && other.left >= edge)
        : nearby.findLast(other => other.id !== surface.id && other.right <= edge);
    }
  }

  function cleanCount(value) {
    try { return typeof value === "string" && /^\d+$/.test(value) ? BigInt(value) : 0n; }
    catch { return 0n; }
  }

  class Progress {
    constructor(storage, world) {
      this.storage = storage;
      let saved = {};
      try { saved = JSON.parse(storage?.getItem(SAVE_KEY) || "{}") ?? {}; } catch { /* Start with an empty save. */ }
      this.wallet = cleanCount(saved.wallet);
      this.record = cleanCount(saved.record);
      if (this.record < this.wallet) this.record = this.wallet;
      const x = saved.house?.x;
      const spot = typeof x === "number" && Number.isFinite(x) && x >= 0 && x < Number.MAX_SAFE_INTEGER / 4 ? world.at(x) : null;
      this.house = spot && saved.house.y === spot.top && x - spot.left >= 58 && spot.right - x >= 58
        ? { x, y: spot.top } : null;
      this.collected = new Map(Object.entries(saved.collected ?? {}).filter(([index, mask]) =>
        /^\d+$/.test(index) && Number.isSafeInteger(Number(index)) && Number.isSafeInteger(mask) && mask >= 0));
      const upgrades = saved.upgrades;
      this.upgrades = this.house && Number.isSafeInteger(upgrades) && upgrades >= 0 && upgrades <= 32 ? upgrades : 0;
      const children = saved.children;
      this.children = this.house && Number.isSafeInteger(children) && children >= 0 && children <= this.capacity ? children : 0;
      this.mallets = {};
      for (const kind of ["lello", "lilli"]) {
        const previous = saved.mallets?.[kind];
        const points = previous?.points;
        const size = previous?.size;
        this.mallets[kind] = {
          points: Number.isSafeInteger(points) && points >= 0 ? points : 0,
          size: typeof size === "number" && Number.isFinite(size) ? clamp(size, 1, 5) : 1
        };
      }
    }
    get capacity() { return (this.upgrades + 1) * 5; }
    get childCost() { return CHILD_COST * 3n ** BigInt(this.children); }
    get upgradeExponent() { return 2 ** this.upgrades; }
    get upgradeCost() {
      const exponent = this.upgradeExponent;
      if (exponent > Math.max(24, this.wallet.toString().length)) return null;
      return UPGRADE_COST ** BigInt(exponent);
    }
    has(heart) { return Boolean((this.collected.get(String(heart.index)) ?? 0) & (1 << heart.id)); }
    collect(heart) {
      if (this.has(heart)) return false;
      const key = String(heart.index);
      this.collected.set(key, ((this.collected.get(key) ?? 0) | (1 << heart.id)) >>> 0);
      this.wallet += BigInt(heart.value);
      this.record += BigInt(heart.value);
      this.save();
      return true;
    }
    place(spot) {
      if (this.house || this.wallet < HOUSE_COST || !spot) return false;
      this.wallet -= HOUSE_COST;
      this.house = { x: spot.x, y: spot.y };
      this.save();
      return true;
    }
    buyChild() {
      const cost = this.childCost;
      if (!this.house || this.children >= this.capacity || this.wallet < cost) return false;
      this.wallet -= cost;
      this.children++;
      this.save();
      return true;
    }
    upgrade() {
      const cost = this.upgradeCost;
      if (!this.house || this.children < this.capacity || cost === null || this.wallet < cost) return false;
      this.wallet -= cost;
      this.upgrades++;
      this.save();
      return true;
    }
    save() {
      try {
        this.storage?.setItem(SAVE_KEY, JSON.stringify({
          wallet: String(this.wallet), record: String(this.record), house: this.house,
          children: this.children, upgrades: this.upgrades, collected: Object.fromEntries(this.collected),
          mallets: this.mallets
        }));
      } catch { /* Keep the active game usable if storage is unavailable. */ }
    }
  }

  function makeBody(kind, x, surface) {
    return {
      kind, x, y: surface.top, vx: 0, vy: 0, face: 1, ground: surface, riding: false,
      crouch: false, grace: .1, jumpBuffer: 0, jumpHeld: false, walk: 0, idle: 1, pull: false
    };
  }

  class Game {
    constructor(world, progress) {
      this.world = world;
      this.progress = progress;
      this.events = [];
      this.reset();
    }
    reset() {
      const { house } = this.progress;
      const x = house?.x ?? 154;
      const ground = this.world.at(x);
      this.player = makeBody("lello", x - (house ? 30 : 0), ground);
      this.partner = makeBody("lilli", x + (house ? 42 : -79), ground);
      this.aiMode = "follow";
      this.assistTime = 0;
      this.world.prune(x);
    }
    houseSpot(x, y) {
      const ground = this.world.at(x);
      if (!ground || ground.right - ground.left < 122 ||
          (y !== undefined && (y < ground.top - 131 || y > ground.top + 87))) return null;
      return { x: clamp(x, ground.left + 60, ground.right - 60), y: ground.top };
    }
    threadLength() { return Math.hypot(this.player.x - this.partner.x, this.player.y - this.partner.y); }
    ledge(body, direction, range = 204) {
      const surface = body.ground ?? this.world.at(body.x);
      if (!surface) return null;
      const next = this.world.adjacent(surface, direction);
      if (!next) return null;
      const edge = direction > 0 ? surface.right : surface.left;
      const start = direction > 0 ? next.left : next.right;
      if (Math.abs(edge - body.x) > range) return null;
      return { edge, gap: Math.abs(start - edge), rise: surface.top - next.top, next, direction };
    }
    pullTarget(body, anchor, direction) {
      if (!direction || !anchor.ground || body.y < anchor.ground.top + 9 ||
          Math.abs(anchor.x - body.x) > THREAD + 1) return null;
      const start = direction > 0 ? anchor.ground.left : anchor.ground.right;
      const approachDistance = (start - body.x) * direction;
      if (approachDistance < 0 || approachDistance > 78 || (anchor.x - body.x) * direction < 0) return null;
      const ledge = this.ledge(body, direction, 82);
      if (ledge && ledge.next.id === anchor.ground.id && ledge.gap < 4 && ledge.rise > STEP) return ledge;
      const previous = this.world.adjacent(anchor.ground, -direction);
      if (previous && !body.ground && !this.world.at(body.x)) {
        const edge = direction > 0 ? previous.right : previous.left;
        const gap = (start - edge) * direction;
        if (gap > 1 && approachDistance < gap && body.y < anchor.ground.top + 99) return { direction };
      }
      return null;
    }
    partnerControls(input, dt) {
      const a = this.partner;
      const p = this.player;
      const walls = [this.ledge(p, p.face), this.ledge(p, -p.face, 114)];
      const wall = walls.find(candidate => candidate && candidate.rise > STEP && candidate.gap < 4);
      const moveTo = (x, tolerance = 5) => Math.abs(x - a.x) > tolerance ? sign(x - a.x) : 0;
      const playerFloor = p.ground ?? this.world.at(p.x);
      const partnerFloor = a.ground ?? this.world.at(a.x);
      const sameFloor = wall && a.y > wall.next.top + 27 && playerFloor && partnerFloor &&
        Math.abs(partnerFloor.top - playerFloor.top) < 26;

      if (p.riding && a.crouch) {
        this.aiMode = "platform";
        return { direction: 0, crouch: true, jump: false };
      }
      if (a.riding && wall && p.crouch) {
        this.aiMode = "climb";
        this.assistTime = .65;
        return { direction: wall.direction, crouch: false, jump: true };
      }
      if (this.assistTime > 0 && !a.ground) {
        this.assistTime -= dt;
        return { direction: a.face, crouch: false, jump: false };
      }
      if (wall && a.ground?.id === wall.next.id && Math.abs(a.x - wall.edge) < 220) {
        this.aiMode = "anchor";
        return { direction: moveTo(wall.edge + wall.direction * 81), crouch: false, jump: false };
      }
      if (sameFloor && p.crouch && Math.abs(p.x - wall.edge) < 118) {
        this.aiMode = "climb";
        const direction = moveTo(p.x, 5);
        return { direction, crouch: false, jump: !!a.ground && Math.abs(a.x - p.x) < 92 };
      }
      if (sameFloor && Math.abs(a.x - wall.edge) < 330) {
        this.aiMode = "platform";
        const x = wall.edge - wall.direction * 51;
        return { direction: moveTo(x), crouch: !!a.ground && Math.abs(a.x - x) < 8, jump: false };
      }
      this.aiMode = "follow";
      const desiredPull = this.pullTarget(a, p, sign(p.x - a.x));
      if (desiredPull) return { direction: desiredPull.direction, crouch: false, jump: false };
      const followSide = !input.direction && Math.abs(p.vx) < 14 ? sign(p.x - a.x) || p.face : p.face;
      const target = p.x - followSide * 72;
      let direction = moveTo(target, 16);
      const chase = Math.abs(p.x - a.x) > 105 && Math.abs(target - a.x) < 52;
      if (chase) direction = moveTo(p.x, 49);
      const ledge = direction && this.ledge(a, direction, 73);
      let jump = false;
      if (ledge && a.ground) {
        const fromEdge = Math.abs(a.x - ledge.edge);
        const playerAhead = (p.x - ledge.edge) * direction > -35;
        if (ledge.gap && playerAhead && fromEdge < 52) jump = true;
        else if (!ledge.gap && ledge.rise > 7 && ledge.rise <= STEP && fromEdge < 57) jump = true;
      }
      if (input.direction && p.vy < -180 && p.y < a.y - 64 && a.ground && !ledge &&
          Math.abs(p.x - a.x) < 175 && p.y + 14 < (p.ground?.top ?? a.y)) jump = true;
      return { direction, crouch: false, jump };
    }
    advance(body, other, controls, dt) {
      let { direction, crouch, jump } = controls;
      const supported = !!body.ground || body.riding;
      body.grace = supported ? .11 : Math.max(0, body.grace - dt);
      body.jumpBuffer = jump && !body.jumpHeld ? .12 : Math.max(0, body.jumpBuffer - dt);
      body.jumpHeld = jump;
      body.crouch = crouch && !!body.ground;
      const pulling = this.pullTarget(body, other, direction);
      body.pull = !!pulling;
      if (pulling) {
        body.crouch = false;
        body.vy = Math.min(body.vy, -385);
      }
      if (body.jumpBuffer > 0 && body.grace > 0 && !body.crouch) {
        body.vy = body.riding ? -BOOST : -JUMP;
        body.ground = null;
        body.riding = false;
        body.jumpBuffer = 0;
        body.grace = 0;
        this.events.push({ type: "jump", body });
      }
      if (body.crouch || (body.riding && other.crouch && Math.abs(body.x - other.x) >= 22 && sign(body.x - other.x) === direction)) {
        direction = body.riding && controls.jump ? direction : 0;
      }
      const maxSpeed = body.kind === "lilli" ? 272 : 242;
      body.vx = approach(body.vx, direction * maxSpeed, (direction ? 1750 : 2260) * dt);
      if (direction) body.face = direction;
      body.vy = Math.min(880, body.vy + GRAVITY * dt);
      this.slide(body, other, body.vx * dt, body.vy * dt);
      body.walk += Math.abs(body.vx) * dt / 17;
      body.idle = approach(body.idle, body.ground && !body.crouch && Math.abs(body.vx) < 8 ? 1 : 0, 4.5 * dt);
    }
    slide(body, other, dx, dy, correction = false) {
      const near = this.world.near(body.x, Math.max(80, Math.abs(dx) + 32));
      const oldX = body.x;
      const oldY = body.y;
      body.x = Math.max(RADIUS + 12, oldX + dx);
      for (const s of near) {
        if (oldY <= s.top + .32) continue;
        if (dx > 0 && oldX + RADIUS <= s.left + .55 && body.x + RADIUS > s.left) {
          body.x = s.left - RADIUS;
          body.vx = Math.min(0, body.vx);
        }
        if (dx < 0 && oldX - RADIUS >= s.right - .55 && body.x - RADIUS < s.right) {
          body.x = s.right + RADIUS;
          body.vx = Math.max(0, body.vx);
        }
      }
      body.y = oldY + dy;
      body.ground = null;
      body.riding = false;
      if (dy >= -0.00001) {
        for (const s of near) {
          if (body.x + RADIUS - 3 > s.left && body.x - RADIUS + 3 < s.right &&
              oldY <= s.top + .7 && body.y >= s.top - .00001) {
            body.y = s.top;
            body.ground = s;
            if (!correction || body.vy > 0) body.vy = 0;
          }
        }
        const head = other.y - CROUCH_HEIGHT;
        if (other.crouch && other.ground && Math.abs(body.x - other.x) < 35 &&
            oldY <= head + 1 && body.y >= head) {
          body.y = head;
          body.vy = 0;
          body.ground = null;
          body.riding = true;
        }
      }
    }
    limitThread(before) {
      const a = this.player;
      const b = this.partner;
      for (let step = 0; step < 5; step++) {
        const length = this.threadLength();
        if (length <= THREAD + .05) return;
        const nx = (b.x - a.x) / length;
        const ny = (b.y - a.y) / length;
        const excess = length - THREAD;
        const aWeight = a.ground ? (b.ground ? .5 : .04) : (b.ground ? .96 : .5);
        const x = nx * excess;
        const y = ny * excess;
        this.slide(a, b, x * aWeight, y * aWeight, true);
        this.slide(b, a, -x * (1 - aWeight), -y * (1 - aWeight), true);
        const separating = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
        if (separating > 0) {
          a.vx += nx * separating * aWeight;
          b.vx -= nx * separating * (1 - aWeight);
          if (!a.ground) a.vy += ny * separating * aWeight;
          if (!b.ground) b.vy -= ny * separating * (1 - aWeight);
        }
      }
      if (this.threadLength() > THREAD + .65) {
        // Collision with a ledge may block both positional corrections.
        Object.assign(a, before[0]);
        Object.assign(b, before[1]);
      }
    }
    update(input, dt, partnerInput) {
      const a = this.player;
      const b = this.partner;
      const before = [a, b].map(({ x, y, ground, riding }) => ({ x, y, ground, riding }));
      const partnerControls = partnerInput ?? this.partnerControls(input, dt);
      this.advance(a, b, input, dt);
      this.advance(b, a, partnerControls, dt);
      this.limitThread(before);
      for (const body of [a, b]) {
        for (const chunk of this.world.between(body.x - 33, body.x + 33)) {
          for (const heart of chunk.hearts) {
            const center = body.y - (body.crouch ? 23 : 42);
            if (Math.abs(heart.x - body.x) < 28 && Math.abs(heart.y - center) < 38 &&
                this.progress.collect(heart)) this.events.push({ type: "heart", heart, body });
          }
        }
      }
      if (a.y > 790 || b.y > 790) {
        this.reset();
        this.events.push({ type: "reset" });
      }
    }
  }

  globalThis.LelliniModel = { Game, World, Progress, makeChunk, rng, clamp, CHUNK, THREAD, HOUSE_COST };
})();
