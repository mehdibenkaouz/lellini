(() => {
  "use strict";

  const { clamp } = LelliniModel;
  const KINDS = ["lello", "lilli"];
  const otherKind = kind => kind === "lello" ? "lilli" : "lello";
  const PASS_RADIUS = 48;
  const WINDUP = .23;
  const IMPACT = .37;
  const RECOVERY = .68;
  const BONK = .76;

  class Mischief {
    constructor(game, random = Math.random) {
      this.game = game;
      this.progress = game.progress;
      this.random = random;
      this.time = 0;
      this.nextPass = 6.5;
      this.nextTarget = "lello";
      this.nextAiSwing = this.progress.mallets.lilli.points ? 3.8 : Infinity;
      this.crossing = null;
      this.alarm = null;
      this.events = [];
      this.actors = {};
      for (const kind of KINDS) this.actors[kind] = {
        closed: false, swing: null, bonk: 0, size: this.progress.mallets[kind].size
      };
    }

    body(kind) { return kind === "lello" ? this.game.player : this.game.partner; }

    reset() {
      this.events.length = 0;
      this.nextAiSwing = this.progress.mallets.lilli.points ? this.time + 2.7 : Infinity;
      this.nextPass = this.time + 6.5;
      this.crossing = null;
      this.alarm = null;
      for (const kind of KINDS) Object.assign(this.actors[kind], {
        closed: false, swing: null, bonk: 0, size: this.progress.mallets[kind].size
      });
    }

    beginPass(view) {
      const target = this.nextTarget;
      const duration = 7.6 + this.random() * 1.8;
      this.nextTarget = otherKind(target);
      this.crossing = {
        target, direction: this.random() < .5 ? 1 : -1, age: 0, duration,
        y: this.game.player.y - 18, x: view.x, visible: false, exposed: 0, seen: 0,
        aiPeeks: this.random() < .72, reaction: .45 + this.random() * 1.7
      };
    }

    updatePass(view, dt) {
      if (!this.crossing && this.time >= this.nextPass) this.beginPass(view);
      const pass = this.crossing;
      if (!pass) return;
      pass.age += dt;
      if (pass.age >= pass.duration) {
        this.crossing = null;
        this.nextPass = this.time + 12 + this.random() * 9;
        return;
      }

      const phase = pass.age / pass.duration;
      const fraction = pass.direction > 0 ? phase : 1 - phase;
      const x = (view.width + PASS_RADIUS * 2) * fraction - PASS_RADIUS;
      pass.visible = x + PASS_RADIUS > 0 && x - PASS_RADIUS < view.width;
      pass.x = view.x + x;
      const nextX = pass.x + pass.direction * 56;
      const top = this.game.world.at(nextX)?.top ?? this.game.world.at(pass.x)?.top;
      const fallback = this.game.world.at(this.game.player.x)?.top ?? this.game.player.y;
      const goalY = clamp((top ?? fallback) - 18, view.y + 200, view.y + view.height * .79);
      pass.y += (goalY - pass.y) * Math.min(1, dt * 6);
      if (pass.visible) pass.seen += dt;
    }

    withinReach(kind) {
      const body = this.body(kind);
      const target = this.body(otherKind(kind));
      const size = this.actors[otherKind(kind)].size;
      return Math.abs(body.x - target.x) <= 124 + Math.min(36, (size - 1) * 12) &&
        Math.abs(body.y - target.y) <= 83;
    }

    swing(kind) {
      const actor = this.actors[kind];
      if (actor.swing) return false;
      const body = this.body(kind);
      const target = this.body(otherKind(kind));
      actor.swing = { age: 0, facing: Math.sign(target.x - body.x) || body.face, hit: false };
      return true;
    }

    impact(kind) {
      const actor = this.actors[kind];
      if (!this.withinReach(kind)) {
        this.events.push({ type: "miss", kind });
        return;
      }
      const targetKind = otherKind(kind);
      const target = this.progress.mallets[targetKind];
      const attacker = this.progress.mallets[kind];
      const before = target.size;
      if (attacker.points > 0) attacker.points--;
      else target.size = Math.min(5, before * 1.2);
      actor.swing.hit = true;
      const body = this.body(targetKind);
      this.actors[targetKind].bonk = BONK;
      this.progress.save();
      this.events.push({ type: "bonk", kind, target: targetKind, x: body.x, y: body.y, grew: target.size > before, size: target.size });
    }

    update(dt, input, view, partnerInput) {
      this.time += dt;
      this.updatePass(view, dt);
      const pass = this.crossing;
      this.actors.lello.closed = input.eyes;
      this.actors.lilli.closed = partnerInput?.eyes ?? !!(pass?.visible && pass.target === "lilli" &&
        (pass.seen >= pass.reaction && (!pass.aiPeeks || !(pass.seen > 3 && pass.seen < 5.7))));

      const alarm = pass?.visible && !this.actors[pass.target].closed ? pass.target : null;
      if (alarm && this.alarm !== alarm) this.events.push({ type: "alarm" });
      this.alarm = alarm;
      if (alarm) {
        pass.exposed += dt;
        if (pass.exposed >= 1 - 1e-9) {
          pass.exposed = Math.max(0, pass.exposed - 1);
          const receiver = otherKind(alarm);
          this.progress.mallets[receiver].points = Math.min(Number.MAX_SAFE_INTEGER, this.progress.mallets[receiver].points + 1);
          this.progress.save();
          this.events.push({ type: "point", kind: receiver });
          if (!partnerInput && receiver === "lilli" && this.nextAiSwing === Infinity) {
            this.nextAiSwing = this.time + 2.4 + this.random() * 2.5;
          }
        }
      }

      if (input.swing) this.swing("lello");
      if (partnerInput?.swing) this.swing("lilli");
      const { player, partner } = this.game;
      if (!partnerInput && this.time >= this.nextAiSwing && this.progress.mallets.lilli.points && this.withinReach("lilli") &&
          player.ground && partner.ground && !player.crouch && !partner.crouch && this.swing("lilli")) {
        this.nextAiSwing = this.time + 2.9 + this.random() * 3.9;
      }

      for (const kind of KINDS) {
        const actor = this.actors[kind];
        actor.size += (this.progress.mallets[kind].size - actor.size) * Math.min(1, dt * 8.5);
        actor.bonk = Math.max(0, actor.bonk - dt);
        const swing = actor.swing;
        if (!swing) continue;
        const before = swing.age;
        swing.age += dt;
        if (before < IMPACT && swing.age >= IMPACT) this.impact(kind);
        if (swing.age >= RECOVERY) actor.swing = null;
      }
    }
  }

  globalThis.LelliniMischief = { Mischief, WINDUP, IMPACT, RECOVERY, BONK };
})();
