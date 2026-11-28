(() => {
  "use strict";

  const { rng, clamp, THREAD } = LelliniModel;
  const { WINDUP, IMPACT, RECOVERY, BONK } = LelliniMischief;
  const AVATAR_HEIGHT = 91;
  const ink = "#522719";
  const front = {};
  for (const kind of ["lello", "lilli"]) {
    const image = new Image();
    image.src = "assets/" + kind + "-fronte.webp";
    front[kind] = image;
  }

  function shape(ctx, path, fill, stroke, width = 1) {
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill(path);
    }
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = width;
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      ctx.stroke(path);
    }
  }
  function oval(ctx, x, y, rx, ry, fill, rotation = 0) {
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, rotation, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
  }
  function panel(ctx, x, y, width, height, radius, fill, stroke, lineWidth = 1) {
    ctx.beginPath();
    ctx.roundRect(x, y, width, height, radius);
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lineWidth;
      ctx.stroke();
    }
  }
  function gradient(ctx, x, y, x2, y2, stops) {
    const fill = ctx.createLinearGradient(x, y, x2, y2);
    stops.forEach(([at, color]) => fill.addColorStop(at, color));
    return fill;
  }

  const heartShape = new Path2D("M0 8C-1 6-14-1-14-8C-14-15-5-18 0-11C5-18 14-15 14-8C14-1 1 6 0 8Z");
  function heart(ctx, x, y, size, color, stroke, angle = 0) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.scale(size / 28, size / 28);
    shape(ctx, heartShape, color, stroke, 1.4);
    ctx.restore();
  }
  function sparkle(ctx, x, y, size, color) {
    ctx.beginPath();
    ctx.moveTo(x, y - size);
    ctx.quadraticCurveTo(x + size * .2, y - size * .19, x + size * .76, y);
    ctx.quadraticCurveTo(x + size * .18, y + size * .17, x, y + size);
    ctx.quadraticCurveTo(x - size * .17, y + size * .18, x - size * .76, y);
    ctx.quadraticCurveTo(x - size * .18, y - size * .15, x, y - size);
    ctx.fillStyle = color;
    ctx.fill();
  }

  const skies = [
    ["#f7a8c3", "#ffc9d0", "#ffe9cf"], ["#dda6d5", "#fac4db", "#ffe4da"],
    ["#f2a0b0", "#ffc5c1", "#ffeac8"], ["#cba4d8", "#f3c1df", "#ffded7"]
  ];
  const clouds = Array.from({ length: 13 }, (_, i) => {
    const random = rng(128 + i * 67);
    return { x: i * 187 + random() * 70, y: .17 + random() * .39, w: 50 + 105 * random(), alpha: .16 + random() * .35 };
  });
  const dust = Array.from({ length: 63 }, (_, i) => {
    const random = rng(42 + i * 211);
    return { x: random(), y: random(), s: random(), drift: random(), phase: random() * 6 };
  });

  function hill(ctx, width, height, base, amplitude, offset, frequency, fill) {
    ctx.beginPath();
    ctx.moveTo(-40, height + 10);
    for (let x = -40; x <= width + 40; x += 20) {
      const u = (x + offset) / frequency;
      const y = base + (Math.sin(u) * .65 + Math.sin(u * 1.61 + 1.05) * .31 + Math.cos(u * .43) * .19) * amplitude;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(width + 40, height + 10);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  }
  function cloud(ctx, x, y, width, alpha) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(width / 100, width / 100);
    ctx.globalAlpha = alpha;
    const puff = new Path2D("M-59 15C-61 9-50 5-36 5C-33-8-17-12-7-6C0-24 27-26 37-8C50-8 58-1 57 5C74 5 82 15 69 19C59 23-51 24-59 15Z");
    shape(ctx, puff, "#fff4e7");
    ctx.restore();
  }
  function tree(ctx, x, y, scale, palette) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.beginPath();
    ctx.moveTo(-2, 4);
    ctx.quadraticCurveTo(2, -42, -2, -74);
    ctx.moveTo(0, -37);
    ctx.lineTo(20, -56);
    ctx.moveTo(-1, -25);
    ctx.lineTo(-18, -44);
    ctx.strokeStyle = palette.trunk;
    ctx.lineWidth = 4;
    ctx.lineCap = "round";
    ctx.stroke();
    heart(ctx, -2, -69, 67, palette.back, null, -.19);
    heart(ctx, -10, -71, 57, palette.main, null, -.22);
    heart(ctx, 20, -51, 27, palette.front, null, .37);
    heart(ctx, -21, -42, 24, palette.back, null, -.41);
    oval(ctx, -16, -78, 9, 2.8, "#ffffff42", -.27);
    ctx.restore();
  }

  function background(ctx, view, time) {
    const { width, height, x, y } = view;
    const palette = skies[Math.floor(x / 3700) % skies.length];
    ctx.fillStyle = gradient(ctx, 0, 0, 0, height, [[0, palette[0]], [.54, palette[1]], [.85, palette[2]], [1, "#f3a6b7"]]);
    ctx.fillRect(0, 0, width, height);
    const sunsetX = width * .72 - Math.sin(x / 1840) * Math.min(130, width * .13);
    const sunsetY = height * .32 - y * .05;
    const radius = Math.min(width * .32, height * .37);
    const glow = ctx.createRadialGradient(sunsetX, sunsetY, 0, sunsetX, sunsetY, radius * 1.9);
    glow.addColorStop(0, "#fff9daea");
    glow.addColorStop(.38, "#fff2da92");
    glow.addColorStop(1, "#fff4da00");
    ctx.fillStyle = glow;
    ctx.fillRect(sunsetX - radius * 1.9, sunsetY - radius * 1.9, radius * 3.8, radius * 3.8);
    heart(ctx, sunsetX, sunsetY + radius * .24, radius * .83, "#fff9e6c9", "#fff9eb76", -.09);
    for (const c of clouds) {
      const px = ((c.x - x * .105 - time * 2.5) % 2431 + 2431) % 2431 - 160;
      if (px < width + c.w) cloud(ctx, px, height * c.y - y * .07, c.w, c.alpha);
    }
    cloud(ctx, sunsetX + radius * .08, sunsetY + radius * .27, radius * 1.33, .59);
    for (const d of dust) {
      const px = ((d.x * width - (x * (.035 + d.drift * .09)) % width + width) % width);
      const py = d.y * height * .69 + Math.sin(time * .8 + d.phase) * 5;
      if (d.s > .86) sparkle(ctx, px, py, 3 + d.drift * 3, "#fff5e0b8");
      else oval(ctx, px, py, 1 + d.s, 1 + d.s, "#fff2e49c");
    }
    hill(ctx, width, height, height * .66 - y * .12, 52, x * .19 - 340, 200, "#e68faa43");
    hill(ctx, width, height, height * .73 - y * .19, 58, x * .27, 137, "#ce6e9b40");
    hill(ctx, width, height, height * .84 - y * .34, 49, x * .4 + 730, 119, "#b455873d");

    const origin = Math.floor(x * .51 / 131);
    for (let i = origin; i < origin + width / 131 + 3; i++) {
      const random = rng(Math.imul(i + 824, 37107));
      const px = i * 131 - x * .51 + random() * 102 - 60;
      if (random() < .32) continue;
      const py = height * .88 + Math.cos((px + x * .4) / 125) * 39 - y * .28;
      tree(ctx, px, py, .51 + random() * .4, { trunk: "#b9719852", main: "#d57ba459", back: "#bf70a457", front: "#f09eb75f" });
    }
    const mist = gradient(ctx, 0, height * .66, 0, height, [[0, "#f7b7cb00"], [1, "#ed9fbdd1"]]);
    ctx.fillStyle = mist;
    ctx.fillRect(0, height * .66, width, height * .34);
  }

  const decorationCache = new WeakMap();
  function decorations(s) {
    if (decorationCache.has(s)) return decorationCache.get(s);
    const random = rng(Math.imul(Math.floor(s.left) + 11, 206129));
    const details = { flowers: [], stones: [], trees: [] };
    for (let x = s.left + 14; x < s.right - 10; x += 14 + random() * 31) {
      details.flowers.push({ x, size: .55 + random() * .65, kind: random() });
    }
    for (let x = s.left + 19; x < s.right - 8; x += 14 + random() * 25) {
      details.stones.push({ x, y: 19 + random() * 214, r: 1.3 + random() * 4.4 });
    }
    for (let x = s.left + 54; x < s.right - 82; x += 195 + random() * 165) {
      details.trees.push({ x, size: .67 + random() * .6 });
    }
    decorationCache.set(s, details);
    return details;
  }
  function flower(ctx, x, y, scale, kind, time) {
    ctx.save();
    ctx.translate(x, y + 2);
    ctx.scale(scale, scale);
    const sway = Math.sin(time * 1.4 + x * .035) * 1.7;
    const tall = kind > .61 ? 24 : 13;
    ctx.strokeStyle = kind > .21 ? "#b8547f" : "#d77f96";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(sway * .52, -tall * .44, sway, -tall);
    ctx.stroke();
    oval(ctx, -2, -tall * .36, 4.6, 2, "#be6387", .57);
    oval(ctx, 3.2, -tall * .51, 4.2, 1.9, "#c6708e", -.56);
    if (kind > .57) {
      heart(ctx, sway, -tall, kind > .86 ? 15 : 10.5, kind > .86 ? "#bb4776" : "#ef82a5", null, sway * .1);
    } else if (kind > .24) {
      for (let i = 0; i < 5; i++) {
        const angle = i * Math.PI * 2 / 5;
        oval(ctx, sway + Math.cos(angle) * 3, -tall + Math.sin(angle) * 3, 2.6, 2.2, "#fff2dc", angle);
      }
      oval(ctx, sway, -tall, 1.7, 1.7, "#efae79");
    }
    ctx.restore();
  }

  function terrain(ctx, surfaces, view, time, layer) {
    const bottom = Math.max(view.y + view.height + 45, 815);
    for (let index = 0; index < surfaces.length; index++) {
      const s = surfaces[index];
      if (s.right < view.x - 30 || s.left > view.x + view.width + 30) continue;
      const { left, right, top } = s;
      const details = decorations(s);
      if (layer === "scenery") {
        for (const t of details.trees) {
          if (t.x > 117 && t.x < 360) continue;
          tree(ctx, t.x, top + 3, t.size, { trunk: "#bb6889", main: "#e084a0", back: "#cf6c90", front: "#ec91a9" });
          oval(ctx, t.x, top + 1, 22, 3, "#b8517951");
        }
        continue;
      }
      if (layer === "flowers") {
        for (const f of details.flowers) flower(ctx, f.x, top, f.size, f.kind, time);
        continue;
      }
      const prev = surfaces[index - 1];
      const next = surfaces[index + 1];
      const lRound = prev?.right === left && prev.top <= top ? 0 : 12;
      const rRound = next?.left === right && next.top <= top ? 0 : 12;
      const span = right - left;
      ctx.beginPath();
      ctx.moveTo(left, bottom);
      ctx.lineTo(left, top + lRound);
      ctx.quadraticCurveTo(left, top, left + lRound, top);
      ctx.lineTo(right - rRound, top);
      ctx.quadraticCurveTo(right, top, right, top + rRound);
      ctx.lineTo(right, bottom);
      ctx.closePath();
      ctx.save();
      ctx.clip();
      ctx.fillStyle = gradient(ctx, 0, top, 0, bottom, [[0, "#d86d90"], [.10, "#cc5d82"], [.45, "#b95279"], [1, "#8d3c63"]]);
      ctx.fillRect(left, top, span, bottom - top);
      ctx.beginPath();
      ctx.moveTo(left + 5, top);
      for (let x = left + 5; x <= right + 8; x += 9) {
        const u = x * .03;
        ctx.lineTo(x, top + 14 + Math.sin(u) * 3.4 + Math.sin(u * 3.7) * 2.6);
      }
      ctx.lineTo(right + 8, top - 4);
      ctx.lineTo(left - 5, top - 4);
      ctx.closePath();
      ctx.fillStyle = "#fff0d5";
      ctx.fill();
      ctx.fillStyle = "#ffb6c3";
      ctx.fillRect(left, top + 14, span, 4);
      ctx.fillStyle = "#92345135";
      ctx.fillRect(left, top + 4, Math.min(7, span), bottom - top);
      for (const stone of details.stones) {
        oval(ctx, stone.x, top + stone.y, stone.r * 1.54, stone.r * .62, stone.r > 3.9 ? "#f6acc44d" : "#96385458", -.27);
      }
      for (let n = 0; n < 3; n++) {
        ctx.beginPath();
        for (let x = left; x <= right + 12; x += 12) {
          const y = top + 42 + n * 51 + Math.sin(x * .015 + n * .6) * (7 + n);
          if (x === left) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = "#f7a4ba46";
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  const torso = new Path2D("M31 54Q44 52 66 54C75 62 79 73 75 83Q71 94 55 94H42Q24 94 24 81C21 72 25 63 31 54Z");
  const frontMaskLello = new Path2D("M-10-16H110V63H80C72 67 65 69 51 69C37 69 28 67 21 63H-10Z");
  const frontMaskLilli = new Path2D("M-10-16H110V65H78C67 70 56 73 50 72C40 73 29 70 22 65H-10Z");
  const frontJawLello = new Path2D("M23 64C31 68 41 69 51 69C61 69 70 67 77 64");
  // Paths for the three-quarter views follow the user's silhouettes.  The ear
  // and face positions are shared with the arm/leg rig at either orientation.
  const headSide = new Path2D("M20 28C11 21 15 9 24 7C31 4 39 7 43 15C49 13 56 13 62 15C67 7 74 7 80 10C85 13 88 21 83 29C90 35 94 44 93 51C93 61 85 68 74 71C64 74 51 74 40 72C23 68 14 65 12 56C8 46 12 35 20 28Z");
  const earInner = new Path2D("M21 24C15 18 22 8 29 10C34 11 36 14 37 18Q29 18 24 25ZM65 17C67 10 76 10 80 16Q83 20 80 25Q74 19 65 17Z");
  const lilliSide = new Path2D("M13 31C7 27 7 16 13 13C20 8 28 11 32 18C38 14 46 11 50 12C55 11 66 11 73 15C79 10 86 13 88 17C91 23 90 27 87 31C91 37 95 47 93 55C93 64 84 70 72 73C60 77 39 78 24 72C13 68 9 62 9 53C7 46 9 38 13 31Z");
  const band = new Path2D("M13 36C16 26 28 15 41 12Q59 7 75 16Q80 19 83 24Q72 15 60 15C39 15 24 23 13 36Z");
  const bow = new Path2D("M48 13C40 15 27 11 24 0C36-4 47 1 52 8C56-1 65-2 75-2C76 8 67 14 57 13Z");
  const mouth = new Path2D("M-8-3Q-9 2-4 2Q-2 2 0-1Q3 2 6 1Q8 0 8-3M-5 2Q-5 12 1 12Q7 11 6 2");
  const innerMouth = new Path2D("M-5 2Q-5 12 1 12Q7 11 6 2Q3 3 0-1Q-2 2-5 2Z");
  const patch = new Path2D("M48 11C44 19 46 31 56 34C56 43 74 53 94 48L94 9Z");

  function coat(ctx, kind) {
    if (kind === "lello") return gradient(ctx, 19, 40, 83, 96, [[0, "#e2a990"], [.56, "#d09577"], [1, "#ba7c62"]]);
    return gradient(ctx, 26, 31, 78, 98, [[0, "#fffdf9"], [.68, "#fff7f0"], [1, "#efd7d3"]]);
  }
  function head(ctx, kind, idle, closed = false) {
    const image = front[kind];
    if (!closed && idle > .08 && image?.complete && image.naturalWidth > 0) {
      ctx.save();
      const lilli = kind === "lilli";
      const mask = lilli ? frontMaskLilli : frontMaskLello;
      ctx.clip(mask);
      if (lilli) ctx.drawImage(image, -2, -3, 104, 123);
      else ctx.drawImage(image, -.5, -8.2, 101, 138);
      ctx.restore();
      if (!lilli) shape(ctx, frontJawLello, null, ink, 1.65);
      return;
    }
    const lilli = kind === "lilli";
    const child = kind === "child";
    ctx.save();
    if (lilli) {
      shape(ctx, lilliSide, ink);
      const face = new Path2D("M14 34C20 25 31 17 48 15C64 12 77 16 85 26C90 35 94 46 92 55C92 64 81 70 71 73C57 77 38 76 24 71C13 67 10 62 10 53C8 46 10 39 14 34Z");
      shape(ctx, face, coat(ctx, kind), ink, 2.1);
      shape(ctx, band, "#f78f9a", ink, 1.9);
      shape(ctx, bow, "#ff9aa4", ink, 2.1);
      shape(ctx, new Path2D("M45 8L52 12L61 7"), null, ink, 1.5);
      oval(ctx, 54, 11, 5.1, 4.8, ink, .3);
      oval(ctx, 54.2, 10.8, 3.6, 3.3, "#fd9ca7", .3);
    } else {
      shape(ctx, headSide, coat(ctx, kind), ink, 2.15);
      shape(ctx, earInner, child ? "#fae8d8" : "#95634c");
      if (child) {
        ctx.save();
        ctx.clip(headSide);
        shape(ctx, patch, "#d8a486");
        ctx.restore();
      }
      shape(ctx, new Path2D("M20 28Q24 31 28 29M62 15Q65 16 68 20"), null, ink, 1.75);
    }
    if (closed) {
      shape(ctx, new Path2D("M47 46Q52 51 58 46M75 44Q79 48 83 43"), null, ink, 2.5);
    } else {
      oval(ctx, 52.4, 47, 3.7, 4.15, ink);
      oval(ctx, 79.1, 44.5, 2.9, 3.8, ink, -.18);
    }
    oval(ctx, 40, 56.8, 8.4, 7.2, lilli || child ? "#ffb3b5" : "#ffcf83", -.10);
    oval(ctx, 88.1, 52.7, 4, 5.8, lilli || child ? "#ffb3b5" : "#ffcf83", -.23);
    if (lilli) shape(ctx, new Path2D("M37 58L39 54M41 59L43 55M86 54L87 51M89 54L90 51"), null, "#ee7d8c", 1.13);
    ctx.translate(66.2, 49.6);
    ctx.scale(.69, .69);
    shape(ctx, innerMouth, "#ff8b9f");
    shape(ctx, mouth, null, ink, 1.9);
    ctx.restore();
  }

  const paw = new Path2D("M-4 0Q-8 6-7 13Q-6 17 0 17Q7 17 7 12L6 3Z");
  const arm = new Path2D("M-5 0Q-8 7-5 17Q-2 23 4 18Q7 11 5 4L4 0Z");
  function limb(ctx, x, y, angle, path, fill) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    shape(ctx, path, fill, ink, 2.1);
    ctx.restore();
  }
  const crouchBody = new Path2D("M4 43C4 39 6 34 11 32C5 23 10 16 17 15Q24 13 29 20C38 16 49 17 57 22C66 31 70 42 63 52C56 60 29 59 18 56C7 59 0 54 4 43Z");
  const crouchFrontLeg = new Path2D("M50 49C53 42 61 41 70 43C77 46 78 52 75 56C70 60 54 61 51 56Q48 54 50 49Z");
  const crouchBackLeg = new Path2D("M7 48C8 45 12 44 15 45C22 48 24 56 17 57C11 59 4 55 7 48Z");

  function character(ctx, body, time, height = AVATAR_HEIGHT, actor) {
    const { x, y, kind, walk, idle, vx, vy, ground, riding } = body;
    const attacking = Boolean(actor?.swing);
    const crouch = body.crouch && !attacking;
    const face = actor?.swing?.facing ?? body.face;
    const closed = actor?.closed || actor?.bonk > .45;
    const stunned = actor?.bonk > 0;
    const squash = stunned ? Math.sin(clamp((BONK - actor.bonk) / .29, 0, 1) * Math.PI) : 0;
    const moving = Math.abs(vx ?? 0) > 13;
    const air = !ground && !riding;
    const stride = moving && !air ? Math.sin(walk) : 0;
    const scale = height / 104;
    ctx.save();
    ctx.translate(x, y);
    if (!air) oval(ctx, 0, 2, height * (crouch ? .43 : .31), 4.8 * scale, "#73284d32");
    ctx.scale(scale * face * (1 + .15 * squash), scale * (1 - .19 * squash));
    if (crouch) {
      const lilli = kind === "lilli";
      ctx.translate(-48, -59);
      const fur = lilli ? "#fff8f1" : "#d79d82";
      shape(ctx, crouchBody, fur, ink, 2.25);
      shape(ctx, crouchBackLeg, fur, ink, 2.2);
      ctx.save();
      ctx.translate(35, -4);
      ctx.rotate(-.12);
      ctx.scale(.62, .69);
      head(ctx, kind, 0, closed);
      ctx.restore();
      shape(ctx, crouchFrontLeg, fur, ink, 2.2);
      shape(ctx, new Path2D("M68 59Q70 57 69 54M73 57Q74 55 73 53"), null, ink, 1.35);
      ctx.restore();
      return;
    }
    const frontAmount = kind !== "child" && idle > .76 && !closed && !attacking && !stunned;
    if (frontAmount && face < 0) ctx.scale(-1, 1);
    ctx.translate(-50, -103 + (air ? -1 : -Math.abs(stride) * 2.05));
    if (air) ctx.rotate(clamp((vy ?? 0) / 11000, -.055, .055));
    const fur = coat(ctx, kind);
    const rear = kind === "lello" ? "#b97e66" : "#ecd5d1";
    const pose = air ? -.28 : stride * .62;
    limb(ctx, 59, 83 + Math.abs(stride) * 2, -pose, paw, rear);
    limb(ctx, 68, 58, pose * .76 - .27, arm, rear);
    shape(ctx, torso, fur, ink, 2.16);
    if (kind === "child") oval(ctx, 52, 81, 13, 8.3, "#eac4aa");
    limb(ctx, 39, 84 + Math.abs(stride) * 2, pose, paw, fur);
    if (!attacking) limb(ctx, 34, 58, -pose * .83 + .23, arm, fur);
    ctx.translate(0, (idle ?? 0) * Math.sin(time * 2.9) * 1.35 - 1.9);
    head(ctx, kind, frontAmount ? 1 : 0, closed);
    ctx.restore();
  }

  function thread(ctx, a, b, time, actors) {
    const distance = Math.hypot(a.x - b.x, a.y - b.y);
    const taut = clamp((distance - THREAD * .55) / (THREAD * .45), 0, 1);
    const ax = a.x, ay = a.y - (a.crouch ? 17 : 34) * Math.min(actors.lello.size, 2.4);
    const bx = b.x, by = b.y - (b.crouch ? 17 : 34) * Math.min(actors.lilli.size, 2.4);
    const center = (ax + bx) / 2;
    const centerY = (ay + by) / 2;
    const slack = Math.min(46 * (1 - taut), Math.abs(ax - bx) * .29) + Math.sin(time * 4) * (1 - taut) * 1.9;
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.quadraticCurveTo(center, centerY + slack * 2, bx, by);
    ctx.lineCap = "round";
    ctx.strokeStyle = "#fff2e3dc";
    ctx.lineWidth = 7;
    ctx.stroke();
    ctx.strokeStyle = taut > .78 ? "#c23763" : "#e04e83";
    ctx.lineWidth = 3.8;
    ctx.stroke();
    if (distance > 59) heart(ctx, center, centerY + slack + 2, 12 + 3 * taut, "#e95688", "#fff2e2");
  }

  const whiteCoat = new Path2D("M33 55Q50 52 68 57Q78 65 75 82Q72 93 57 92H43Q26 92 25 79Q23 69 33 55Z");
  const leather = new Path2D("M28 71Q54 79 74 70L78 87Q75 95 59 94L52 91L46 95Q32 95 25 88Z");
  const scarf = new Path2D("M21 51Q39 52 52 56Q67 55 83 51Q78 61 69 69L48 60L36 64Z");
  const heartTie = new Path2D("M49 59C45 56 39 55 38 59C37 63 40 66 45 64L40 70L45 72L50 66L54 72L59 69L55 64C61 67 63 60 60 57Q56 55 51 59Z");
  const closedWink = new Path2D("M35 39Q40 43 45 38M36 39L33 36M38 40L36 37");
  const duck = new Path2D("M-4 3C-7-2-4-8 0-9C6-11 9-6 8-2C12-6 16-5 17-1C23 5 14 10 7 10C2 10-3 8-4 3Z");
  const gold = "#ffca72";
  const blueHammer = { outline: "#3299bd", tip: "#68c7e5", body: "#d7f2fc", shade: "#97d7ec", glow: "#eafcff", flower: "#f38c79" };
  const pinkHammer = { outline: "#d9537d", tip: "#fa91ac", body: "#fff3fa", shade: "#ffc4d8", glow: "#fff7fa", flower: "#f28d74" };

  function temptress(ctx, stride, wink) {
    const fur = coat(ctx, "lilli");
    limb(ctx, 59, 82, -.31 * stride, paw, "#e6bfc0");
    limb(ctx, 34, 82, .31 * stride, paw, fur);
    limb(ctx, 68, 59, -.23 + .64 * stride, arm, fur);
    shape(ctx, whiteCoat, fur, ink, 2);
    limb(ctx, 31, 58, .46 - .64 * stride, arm, fur);
    oval(ctx, 23, 20, 14, 14, "#5b2c23");
    oval(ctx, 76, 18, 14, 14, "#5b2c23");
    oval(ctx, 50, 37.5, 39.7, 27.2, ink);
    oval(ctx, 50, 37.3, 37.4, 25.2, "#fff2e8");
    oval(ctx, 29, 49, 7.4, 5.6, "#fba6ae", -.25);
    oval(ctx, 74, 48, 7.4, 5.6, "#fba6ae", .24);
    shape(ctx, new Path2D("M26 49L28 46M30 51L32 48M71 49L73 46M75 51L77 48"), null, "#e97489", 1.25);
    oval(ctx, 65, 38, 4.4, 4.9, ink);
    oval(ctx, 64.2, 36.5, 1.35, 1.55, "#fff8e7");
    shape(ctx, new Path2D("M65 34Q70 34 71 30M67 35L72 32"), null, ink, 1.38);
    if (wink) shape(ctx, closedWink, null, ink, 1.9);
    else {
      oval(ctx, 39, 39, 4.1, 4.9, ink);
      oval(ctx, 38.4, 37.4, 1.3, 1.4, "#fff4e1");
    }
    ctx.save();
    ctx.translate(53, 45);
    ctx.scale(.68, .68);
    shape(ctx, innerMouth, "#f68da4");
    shape(ctx, mouth, null, ink, 1.8);
    ctx.restore();
    shape(ctx, new Path2D("M17 23Q52-1 83 22"), null, gold, 4);
    heart(ctx, 37, 18, 24, "#582f2b", "#f58fa3", -.29);
    heart(ctx, 64, 18, 24, "#582f2b", "#f58fa3", .26);
    shape(ctx, new Path2D("M31 16L36 10M35 16L40 10M60 16L65 10M64 17L69 11"), null, "#ffece4", 1.45);
    shape(ctx, new Path2D("M30 58Q53 69 72 57"), null, "#f88fa4", 2.5);
    shape(ctx, heartTie, "#f5879e", ink, 1.5);
    heart(ctx, 50.4, 63, 9.2, gold, "#fff2d4");
    for (let i = 0; i < 4; i++) oval(ctx, 80.5 - stride * i * .7, 62 + i * 2.2, 1.5, 1.65, gold);
    heart(ctx, 80.5 - stride * 2.8, 72, 7, "#ea7a98", gold);
    sparkle(ctx, 87, 15, 4, "#ffe098");
  }

  function tempter(ctx, stride, wink) {
    const fur = gradient(ctx, 16, 11, 82, 89, [[0, "#e0a688"], [1, "#b9775b"]]);
    limb(ctx, 66, 83, -.42 * stride, paw, "#b47a62");
    limb(ctx, 39, 83, .42 * stride, paw, fur);
    limb(ctx, 73, 54, -.4 + .40 * stride, arm, "#b77d62");
    limb(ctx, 28, 54, .40 - .40 * stride, arm, fur);
    shape(ctx, whiteCoat, fur, ink, 2.2);
    shape(ctx, new Path2D("M41 63Q41 72 52 70Q62 72 64 63M42 71Q43 76 52 74Q62 76 62 72M52 62V75"), null, "#9a5d4f", 1.36);
    shape(ctx, leather, "#4e3537", "#4b2725", 2.2);
    shape(ctx, new Path2D("M30 79L43 78L40 86L29 88M60 80L73 82L71 89L62 89M40 52L38 66L31 75M67 54L68 69L74 77M29 76Q51 82 75 76"), null, "#3f292b", 3.2);
    panel(ctx, 48, 75, 10, 7, 1.5, "#5e3735", gold, 2.1);
    panel(ctx, 34, 64, 6, 7, 1.2, "#603c3b", gold, 1.3);
    panel(ctx, 64, 64, 6, 7, 1.2, "#603c3b", gold, 1.3);
    shape(ctx, new Path2D("M55 56Q27 63 14 47C5 29 18 18 21 17C15 5 24 1 32 3Q40 4 45 12Q56 7 68 11Q75 0 84 5C92 7 93 17 85 22C94 29 92 43 87 49Q74 59 55 56Z"), fur, ink, 2.4);
    shape(ctx, new Path2D("M23 14Q20 7 28 6Q34 6 37 12L29 18ZM72 13Q78 5 85 9Q90 13 84 18Z"), "#8f5c49");
    shape(ctx, new Path2D("M18 13Q14 15 17 18M20 16Q16 18 19 22"), null, gold, 2.1);
    shape(ctx, new Path2D("M37 30L47 33M65 33L74 29"), null, "#592c22", 2.8);
    if (wink) shape(ctx, new Path2D("M39 38Q44 42 49 37"), null, ink, 2);
    else oval(ctx, 44, 38, 4.4, 4.7, ink);
    oval(ctx, 70, 37, 3.8, 4.4, ink);
    oval(ctx, 34, 45.4, 7.3, 6.3, "#ffd08b", -.22);
    oval(ctx, 81, 43, 6.3, 6.2, "#ffd08b", .18);
    shape(ctx, new Path2D("M71 48L80 41M73 42L79 50"), null, "#9c5a43", 1.37);
    shape(ctx, scarf, "#a84648", "#4c2b29", 1.7);
    shape(ctx, new Path2D("M26 52Q46 57 55 61L80 53"), null, "#d36b60", 1.15);
    sparkle(ctx, 70, 61, 4, gold);
  }

  function visitor(ctx, pass) {
    if (!pass?.visible) return;
    const stride = Math.sin(pass.seen * 10.8);
    const wink = Math.cos(pass.seen * 2.7) > .24;
    const white = pass.target === "lello";
    // The visitor walks on a parallax layer behind the two player sprites.
    ctx.save();
    ctx.translate(pass.x, pass.y);
    ctx.globalAlpha = .86;
    oval(ctx, 0, 2, 24, 4, "#973e6125");
    for (let i = 0; i < 3; i++) {
      const t = (pass.seen * .57 + i / 3) % 1;
      const x = -pass.direction * (29 + t * 31);
      const y = -20 - t * 39;
      if (i === 1) heart(ctx, x, y, 8 + t * 4, "#eb789d8c", null, t * .57);
      else sparkle(ctx, x, y, 3.2 + t * 2.7, "#fff5c7bc");
    }
    ctx.scale(.88 * pass.direction, .88);
    ctx.translate(-50, -99 - Math.abs(stride) * 2.1);
    ctx.rotate(stride * .019);
    if (white) temptress(ctx, stride, wink);
    else {
      tempter(ctx, stride, wink);
      ctx.translate(57.5, 42);
      ctx.scale(.68, .68);
      shape(ctx, innerMouth, "#f48d8a");
      shape(ctx, mouth, null, ink, 1.8);
    }
    ctx.restore();
  }

  function malletFlower(ctx, x, y, size, color) {
    for (let i = 0; i < 5; i++) {
      const angle = i * Math.PI * .4;
      oval(ctx, x + Math.cos(angle) * size * .54, y + Math.sin(angle) * size * .54, size * .53, size * .53, color);
    }
    oval(ctx, x, y, size * .31, size * .31, "#fff8f2");
  }

  function swingMallet(ctx, body, target, actor, targetActor) {
    const swing = actor.swing;
    if (!swing) return;
    const { age, facing: direction } = swing;
    const ease = t => t * t * (3 - 2 * t);
    const rise = ease(clamp(age / WINDUP, 0, 1));
    const strike = ease(clamp((age - WINDUP) / (IMPACT - WINDUP), 0, 1));
    const follow = ease(clamp((age - IMPACT) / (RECOVERY - IMPACT), 0, 1));
    const bloom = Math.min(1, age / .092) * (1 - Math.max(0, (follow - .68) / .32));
    const unit = Math.sqrt(actor.size);
    const h = AVATAR_HEIGHT * actor.size;
    const shoulder = { x: body.x + direction * .18 * h, y: body.y - h * .40 };
    const hand = {
      x: shoulder.x + direction * unit * (13 - rise * 11 + strike * 19 - follow * 6),
      y: shoulder.y + unit * (12 - rise * 27 + strike * 5 + follow * 15)
    };
    const hx = target.x + direction * 3 - hand.x;
    const hy = target.y - AVATAR_HEIGHT * (target.crouch ? .43 : .9) * targetActor.size - hand.y;
    const aimed = Math.atan2(hx, -hy);
    const backswing = direction * (-.9 - rise * .51);
    const angle = backswing * (1 - strike) + aimed * strike + direction * follow * .65;
    const desired = Math.hypot(hx, hy);
    const length = Math.max(25 * unit, Math.min(490, desired)) * (.63 + strike * .37) * (.62 + rise * .38);
    const palette = body.kind === "lello" ? blueHammer : pinkHammer;

    ctx.save();
    ctx.globalAlpha = Math.min(1, bloom * 2);
    ctx.beginPath();
    ctx.moveTo(shoulder.x, shoulder.y);
    ctx.quadraticCurveTo(shoulder.x - direction * 4 * unit, hand.y + 7 * unit, hand.x, hand.y);
    ctx.lineCap = "round";
    ctx.lineWidth = (13 + unit) * unit;
    ctx.strokeStyle = ink;
    ctx.stroke();
    ctx.lineWidth = 10.5 * unit;
    ctx.strokeStyle = body.kind === "lello" ? "#d39678" : "#fff6f0";
    ctx.stroke();
    ctx.translate(hand.x, hand.y);
    ctx.rotate(angle);
    if (strike > 0 && strike < 1) {
      ctx.beginPath();
      ctx.arc(0, 5, length + 13, -2.65, -1.56);
      ctx.strokeStyle = "#fff2ddba";
      ctx.lineWidth = 3.4 * unit;
      ctx.stroke();
    }
    panel(ctx, -4.3 * unit, -length + 12 * unit, 8.6 * unit, Math.max(10, length - 7 * unit), 4 * unit, palette.tip, palette.outline, 1.7 * unit);
    panel(ctx, -1.5 * unit, -9 * unit, 3 * unit, 12 * unit, 1.5 * unit, palette.glow);
    ctx.translate(0, -length);
    ctx.scale(unit * Math.max(.2, bloom), unit * Math.max(.2, bloom));
    panel(ctx, -28, -15, 56, 30, 10, palette.body, palette.outline, 1.9);
    panel(ctx, -27, 5, 54, 9, [0, 0, 8, 8], palette.shade);
    oval(ctx, -26.8, 0, 8.6, 15.2, palette.outline);
    oval(ctx, -26.8, 0, 6.7, 13.5, palette.tip);
    oval(ctx, 26.8, 0, 8.6, 15.2, palette.outline);
    oval(ctx, 26.8, 0, 6.7, 13.5, palette.tip);
    oval(ctx, 25, -3.5, 1.9, 6, palette.glow, -.13);
    ctx.save();
    ctx.translate(-4, 1);
    ctx.scale(.84, .70);
    shape(ctx, duck, "#ffcc53");
    oval(ctx, -4, -3, 3.7, 2.3, "#ff9875", -.10);
    ctx.restore();
    malletFlower(ctx, -17, 6, 3.8, palette.flower);
    malletFlower(ctx, 16, -6, 4.1, palette.flower);
    malletFlower(ctx, -10, -9, 2.7, "#ffc9b9");
    shape(ctx, new Path2D("M-16-11Q4-12 18-10"), null, palette.glow, 2);
    ctx.restore();
    oval(ctx, hand.x, hand.y, 6.6 * unit, 5.8 * unit, ink);
    oval(ctx, hand.x, hand.y - 1.2 * unit, 5.2 * unit, 4.4 * unit, body.kind === "lello" ? "#dba68a" : "#fff8f3");
  }

  function bonkStars(ctx, body, actor) {
    if (!actor.bonk) return;
    const past = BONK - actor.bonk;
    const top = body.y - AVATAR_HEIGHT * actor.size * (body.crouch ? .52 : 1);
    for (let i = 0; i < 4; i++) {
      const phase = past * 8.8 + i * Math.PI * .5;
      const x = body.x + Math.sin(phase) * (27 + 6 * actor.size);
      const y = top - 11 + Math.cos(phase) * 5;
      const color = i % 2 ? "#d65788" : "#ffd66e";
      if (i % 2) heart(ctx, x, y, 10 + Math.cos(phase), color, "#fff2e7", phase * .2);
      else sparkle(ctx, x, y, 5 + Math.cos(phase) * 2, color);
    }
  }

  function collectible(ctx, coin, time) {
    const { x, y, value } = coin;
    const py = y + Math.sin(time * 3.4 + x * .018) * 4;
    const big = value > 1;
    const size = big ? 34 : 24;
    const halo = ctx.createRadialGradient(x, py, 0, x, py, size);
    halo.addColorStop(0, big ? "#fff2acaa" : "#fff6eabb");
    halo.addColorStop(1, "#fff7e800");
    ctx.fillStyle = halo;
    ctx.fillRect(x - size, py - size, size * 2, size * 2);
    heart(ctx, x, py + 1.2, size, big ? "#e88550" : "#c83e70", "#a12b5952", -.10);
    heart(ctx, x, py - 1.3, size, big ? "#ffb760" : "#f2749a", "#fff5e6", -.10);
    oval(ctx, x - size * .22, py - size * .40, size * .13, size * .06, "#ffeadce8", -.48);
    if (big) sparkle(ctx, x + 16, py - 13, 5.7, "#fff6cf");
    if (big) {
      ctx.fillStyle = "#762c47";
      ctx.font = "700 12px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("+" + value, x, py + 17);
    }
  }

  function scenerySign(ctx, x, y, pit = false) {
    ctx.save();
    ctx.translate(x, y);
    panel(ctx, -3.5, -43, 7, 45, 3, "#a65670");
    const board = new Path2D("M-23-51H18L29-37L18-23H-23Q-28-23-28-29V-45Q-28-51-23-51Z");
    shape(ctx, board, "#ffebd4", "#c9728e", 2.2);
    if (pit) {
      shape(ctx, new Path2D("M-15-34Q-3-50 12-34M7-35L12-33L14-40"), null, "#9c4764", 2);
    } else heart(ctx, -3, -35, 16, "#e46390");
    ctx.restore();
  }

  function cottage(ctx, spot, level, time, ghost = false, childCount = 0) {
    const s = 1 + Math.log2(Math.max(1, level + 1)) * .37;
    const { x, y } = spot;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);
    if (ghost) ctx.globalAlpha = .74 + Math.cos(time * 5) * .08;
    oval(ctx, 0, 2, 73, 7, "#70274228");
    panel(ctx, -47, -62, 94, 61, [8, 8, 6, 6], "#ffe9d3", "#a65170", 2.5);
    panel(ctx, 21, -95, 11, 27, 3, "#e283a1", "#a65170", 2.2);
    shape(ctx, new Path2D("M-56-60Q-61-63-57-68L-7-106Q0-113 8-106L57-68Q64-62 54-59L47-60L0-93L-46-59Z"), "#ef87a8", "#a65170", 2.8);
    shape(ctx, new Path2D("M-49-66Q-42-65-38-71L-3-99Q0-103 4-99"), null, "#ffc5d3", 3);
    panel(ctx, -13, -36, 27, 36, [13, 13, 2, 2], "#e6819f", "#a65170", 2);
    oval(ctx, 7, -15, 2, 2, "#fff1c6");
    for (const win of [-34, 20]) {
      panel(ctx, win, -44, 15, 16, 5, "#ffcc90", "#be6a82", 2);
      ctx.fillStyle = "#fff2ce";
      ctx.fillRect(win + 6.5, -43, 2, 14);
      ctx.fillRect(win + 1, -37, 13, 2);
    }
    heart(ctx, 0, -66, 18, "#e06992", "#fff1d9");
    if (level > 0) {
      oval(ctx, -38, -12, 8, 2.8, "#cd7896");
      oval(ctx, 36, -12, 8, 2.8, "#cd7896");
      heart(ctx, -38, -17, 10, "#e685a0");
      heart(ctx, 36, -17, 10, "#e685a0");
    }
    if (!ghost) {
      const smoke = (time * .45) % 1;
      const alpha = (1 - smoke) * .51;
      heart(ctx, 28 + smoke * 15, -99 - smoke * 29, 6 + smoke * 10, "rgba(255,243,228," + alpha + ")", null, -.3);
    }
    ctx.restore();
    if (!ghost) {
      for (let i = 0; i < childCount; i++) {
        const row = Math.floor(i / 9);
        const side = i % 2 ? -1 : 1;
        const offset = side * (21 + (Math.floor((i % 9) / 2) + 1) * 21) + Math.sin(i * 5.9 + time * 1.1) * 6;
        const bounce = Math.max(0, Math.sin(time * 2.1 + i * 2.24)) ** 6 * 10;
        character(ctx, { x: x + offset, y: y + 2 - bounce - row * 17, kind: "child", face: side, vx: 0, vy: 0, walk: 0, idle: .7, ground: true }, time + i, 41 - Math.min(row * 2.5, 15));
      }
    }
  }

  function partnerCue(ctx, game, time) {
    const a = game.partner;
    if (game.aiMode !== "platform" || !a.crouch || game.player.riding || Math.abs(game.player.x - a.x) > 144) return;
    const x = a.x, y = a.y - 77 + Math.sin(time * 4) * 3;
    oval(ctx, x, y, 12.5, 12.5, "#fff5e8e9");
    shape(ctx, new Path2D(`M${x - 4.6} ${y + 1}L${x} ${y - 4}L${x + 4.6} ${y + 1}M${x} ${y - 3}V${y + 5}`), null, "#a23058", 2);
  }

  function render(ctx, view, game, time, particles, ghost, mischief) {
    background(ctx, view, time);
    ctx.save();
    ctx.translate(-view.x, -view.y);
    const chunks = [...game.world.between(view.x - 160, view.x + view.width + 160)];
    const surfaces = chunks.flatMap(chunk => chunk.surfaces);
    terrain(ctx, surfaces, view, time, "scenery");
    terrain(ctx, surfaces, view, time, "ground");
    visitor(ctx, mischief.crossing);
    terrain(ctx, surfaces, view, time, "flowers");
    if (view.x < 580) scenerySign(ctx, 461, 535);
    if (view.x + view.width > 1070 && view.x < 1130) scenerySign(ctx, 1091, 448, true);
    const { house, upgrades, children } = game.progress;
    if (house && Math.abs(house.x - view.x - view.width / 2) < view.width / 2 + 190) cottage(ctx, house, upgrades, time, false, children);
    for (const chunk of chunks) {
      for (const coin of chunk.hearts) {
        if (!game.progress.has(coin) && coin.x > view.x - 50 && coin.x < view.x + view.width + 50) collectible(ctx, coin, time);
      }
    }
    const { player, partner } = game;
    const { lello, lilli } = mischief.actors;
    thread(ctx, player, partner, time, mischief.actors);
    character(ctx, partner, time, AVATAR_HEIGHT * lilli.size, lilli);
    character(ctx, player, time, AVATAR_HEIGHT * lello.size, lello);
    swingMallet(ctx, partner, player, lilli, lello);
    swingMallet(ctx, player, partner, lello, lilli);
    bonkStars(ctx, partner, lilli);
    bonkStars(ctx, player, lello);
    partnerCue(ctx, game, time);
    if (ghost) cottage(ctx, ghost, 0, time, true);
    for (const p of particles) {
      ctx.save();
      ctx.globalAlpha = clamp(p.life * 1.8, 0, 1);
      if (p.label) {
        ctx.font = "bold 18px sans-serif";
        ctx.textAlign = "center";
        ctx.lineWidth = 4;
        ctx.strokeStyle = "#fff2e8";
        ctx.strokeText(p.label, p.x, p.y);
        ctx.fillStyle = "#a42751";
        ctx.fillText(p.label, p.x, p.y);
      } else if (p.kind === "heart") heart(ctx, p.x, p.y, p.size, p.color, null, p.vx * .006);
      else sparkle(ctx, p.x, p.y, p.size, p.color);
      ctx.restore();
    }
    ctx.restore();
  }

  globalThis.LelliniArt = { render };
})();
