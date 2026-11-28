(() => {
  "use strict";

  const T = globalThis.THREE;
  const TAU = Math.PI * 2;
  const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
  const smoothstep = T.MathUtils.smoothstep;

  function glowTexture() {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 96;
    const context = canvas.getContext("2d");
    const gradient = context.createRadialGradient(48, 48, 0, 48, 48, 48);
    gradient.addColorStop(0, "rgba(255,255,255,.98)");
    gradient.addColorStop(.16, "rgba(255,228,255,.78)");
    gradient.addColorStop(.46, "rgba(247,116,255,.28)");
    gradient.addColorStop(1, "rgba(239,59,255,0)");
    context.fillStyle = gradient;
    context.fillRect(0, 0, 96, 96);
    const texture = new T.CanvasTexture(canvas);
    texture.colorSpace = T.SRGBColorSpace;
    return texture;
  }

  function addShadow(scene, x, z, width = 1.6, depth = .72) {
    const shadow = new T.Mesh(
      new T.PlaneGeometry(2, 2),
      new T.MeshBasicMaterial({ map: glowTexture(), color: "#2c102b", transparent: true, opacity: .67, depthWrite: false })
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.scale.set(width, depth, 1);
    shadow.position.set(x, .243, z);
    shadow.renderOrder = 1;
    scene.add(shadow);
    return shadow;
  }

  function addModel(loader, actor, url, onLoad) {
    loader.load(url, gltf => {
      const model = gltf.scene;
      model.traverse(node => {
        if (node.isBone) {
          const name = node.userData.name || node.name;
          actor.bones[name] = node;
          actor.restPose[name] = node.quaternion.clone();
        }
        if (!node.isMesh) return;
        node.receiveShadow = true;
        node.frustumCulled = false;
        const materials = Array.isArray(node.material) ? node.material : [node.material];
        for (const material of materials) {
          material.metalness = 0;
          material.metalnessMap = null;
          material.roughness = .8;
          material.roughnessMap = null;
          material.normalScale?.multiplyScalar(.36);
          if (material.specularIntensity !== undefined) material.specularIntensity = .38;
          if (material.emissive && !material.userData.baseEmissive) {
            material.userData.baseEmissive = material.emissive.clone();
            actor.materials.push(material);
          }
        }
      });
      // The export is centered at ground level with a unit rest height.
      model.scale.setScalar(actor.height);
      actor.visual.add(model);
      actor.shadow.visible = true;
      actor.ready = true;
      onLoad();
    }, undefined, error => {
      console.error("Impossibile caricare il modello 3D", url, error);
      actor.error = true;
      onLoad();
    });
  }

  function createActor(scene, spec, loader, onLoad) {
    const root = new T.Group();
    root.position.set(spec.x, .245, spec.z);
    scene.add(root);
    const action = new T.Group();
    root.add(action);
    const visual = new T.Group();
    visual.rotation.order = "YXZ";
    visual.rotation.y = spec.rotationY;
    action.add(visual);
    const aura = new T.Sprite(new T.SpriteMaterial({
      map: glowTexture(), color: "#ff84f1", transparent: true, opacity: .2,
      depthWrite: false, blending: T.AdditiveBlending, toneMapped: false
    }));
    aura.scale.set(5.2, 5.2, 1);
    aura.position.set(0, spec.height * .53, -.22);
    aura.visible = false;
    action.add(aura);
    const actor = {
      root, action, visual, aura, bones: {}, restPose: {}, materials: [], ready: false, error: false,
      x: spec.x, z: spec.z, floor: root.position.y, height: spec.height,
      shadow: addShadow(scene, spec.x, spec.z, spec.shadowWidth, spec.shadowDepth)
    };
    actor.shadow.visible = false;
    addModel(loader, actor, spec.url, onLoad);
    return actor;
  }

  function createWeapon(action, height) {
    const weapon = new T.Group();
    weapon.position.set(-height * .29, height * .34, height * .08);
    weapon.scale.setScalar(.83);
    weapon.rotation.z = .36;
    weapon.visible = false;
    action.add(weapon);
    const handleMaterial = new T.MeshStandardMaterial({ color: "#6b3148", roughness: .61, metalness: .18 });
    const hammerMaterial = new T.MeshStandardMaterial({
      color: "#ef75a7", emissive: "#a73470", emissiveIntensity: .36,
      roughness: .39, metalness: .22
    });
    const gold = new T.MeshStandardMaterial({ color: "#ffd88b", roughness: .38, metalness: .31 });
    const crystal = new T.MeshBasicMaterial({ color: "#ffd4f4", toneMapped: false });
    const handle = new T.Mesh(new T.CylinderGeometry(.105, .13, 2.25, 12), handleMaterial);
    handle.position.y = .80;
    weapon.add(handle);
    const head = new T.Mesh(new T.CylinderGeometry(.37, .37, 1.28, 10), hammerMaterial);
    head.position.y = 1.94;
    head.rotation.z = Math.PI / 2;
    weapon.add(head);
    for (const sign of [-1, 1]) {
      const cap = new T.Mesh(new T.CylinderGeometry(.32, .44, .24, 10), gold);
      cap.position.set(.67 * sign, 1.94, 0);
      cap.rotation.z = -sign * Math.PI / 2;
      weapon.add(cap);
    }
    const gem = new T.Mesh(new T.OctahedronGeometry(.25), crystal);
    gem.position.set(0, 1.94, .32);
    weapon.add(gem);
    return weapon;
  }

  function energyShell() {
    return new T.ShaderMaterial({
      transparent: true, depthWrite: false, toneMapped: false,
      side: T.DoubleSide, blending: T.AdditiveBlending,
      uniforms: { time: { value: 0 }, strength: { value: 0 } },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          vec3 p = position;
          p.xz *= .85 + .25 * sin(3.14159 * uv.y);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: `
        varying vec2 vUv;
        uniform float time, strength;
        void main() {
          float a = vUv.x * 6.283185;
          float y = vUv.y;
          float helix = sin(a * 3.0 + y * 24.0 - time * 22.0 + sin(y * 13.0 + time * 12.0) * .37);
          float ripples = sin(a * 7.0 - y * 49.0 + time * 36.0);
          float filaments = pow(max(0.0, helix), 12.0);
          float threads = pow(max(0.0, ripples), 19.0);
          vec3 hot = mix(vec3(1.0, .025, .24), vec3(1.0, .75, .28), filaments);
          float alpha = (.22 + filaments * .58 + threads * .24) * smoothstep(0.0, .13, y) * strength;
          gl_FragColor = vec4(hot, alpha);
        }
      `
    });
  }

  function rushTexture() {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 128;
    const ctx = canvas.getContext("2d");
    const glow = ctx.createRadialGradient(64, 64, 2, 64, 64, 63);
    glow.addColorStop(0, "#fff8d9");
    glow.addColorStop(.2, "#ffc098e8");
    glow.addColorStop(.43, "#ff4e8b90");
    glow.addColorStop(1, "#ff276d00");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = "#fff6dd";
    for (let i = 0; i < 12; i++) {
      const angle = i * TAU / 12;
      const length = i % 3 === 0 ? 60 : 28 + i * 1.25;
      ctx.save();
      ctx.translate(64, 64);
      ctx.rotate(angle);
      ctx.beginPath();
      ctx.moveTo(0, -4);
      ctx.lineTo(length, 0);
      ctx.lineTo(0, 4);
      ctx.fill();
      ctx.restore();
    }
    const texture = new T.CanvasTexture(canvas);
    texture.colorSpace = T.SRGBColorSpace;
    return texture;
  }

  function createBeam(scene) {
    const group = new T.Group();
    group.visible = false;
    scene.add(group);
    const outer = new T.Mesh(new T.CylinderGeometry(.55, .78, 1, 24, 12, true), energyShell());
    const inner = new T.Mesh(new T.CylinderGeometry(.19, .37, 1, 16, 1, true), new T.MeshBasicMaterial({
      color: "#fff3d8", transparent: true, opacity: .98, depthWrite: false,
      blending: T.AdditiveBlending, toneMapped: false
    }));
    group.add(outer, inner);
    group.renderOrder = 40;
    const light = new T.PointLight("#ff628e", 0, 13);
    scene.add(light);
    const hit = new T.Group();
    const ring = new T.Mesh(new T.TorusGeometry(.78, .06, 8, 28), new T.MeshBasicMaterial({
      color: "#ffd7ff", transparent: true, opacity: 0, depthWrite: false, depthTest: false,
      blending: T.AdditiveBlending, toneMapped: false
    }));
    const flare = new T.Sprite(new T.SpriteMaterial({
      map: glowTexture(), color: "#f878ff", transparent: true, opacity: 0,
      depthWrite: false, depthTest: false, blending: T.AdditiveBlending, toneMapped: false
    }));
    flare.scale.set(4.2, 4.2, 1);
    hit.add(ring, flare);
    hit.renderOrder = 41;
    scene.add(hit);
    const burst = new T.Sprite(new T.SpriteMaterial({
      map: rushTexture(), transparent: true, opacity: 0, depthWrite: false, depthTest: false,
      blending: T.AdditiveBlending, toneMapped: false
    }));
    hit.add(burst);
    function floorWave(color, thickness) {
      const wave = new T.Mesh(new T.TorusGeometry(1, thickness, 6, 64), new T.MeshBasicMaterial({
        color, transparent: true, opacity: 0, depthWrite: false, blending: T.AdditiveBlending, toneMapped: false
      }));
      wave.rotation.x = -Math.PI / 2;
      wave.visible = false;
      scene.add(wave);
      return wave;
    }
    const launchWave = floorWave("#ffd79e", .025);
    const shockwaves = [floorWave("#fff1c5", .024), floorWave("#ff447f", .035), floorWave("#ff8ead", .016)];

    const charge = new T.Sprite(new T.SpriteMaterial({
      map: glowTexture(), color: "#ffc6f1", depthWrite: false,
      blending: T.AdditiveBlending, transparent: true, toneMapped: false
    }));
    charge.visible = false;
    scene.add(charge);
    const launch = new T.Sprite(burst.material.clone());
    launch.visible = false;
    scene.add(launch);
    const arcs = new T.Group();
    arcs.visible = false;
    for (let i = 0; i < 3; i++) {
      const arc = new T.Mesh(new T.TorusGeometry(1.6 + i * .39, .035 + i * .023, 6, 36, Math.PI * 1.15), ring.material.clone());
      arc.rotation.set(.3 + i * .61, i * .8, i * 2.1);
      arc.material.color.set(i === 1 ? "#ff477f" : "#ffd695");
      arc.material.depthTest = true;
      arcs.add(arc);
    }
    scene.add(arcs);
    const trail = Array.from({ length: 18 }, () => {
      const sprite = new T.Sprite(charge.material.clone());
      sprite.visible = false;
      scene.add(sprite);
      return { sprite, age: 1 };
    });

    const shard = new T.OctahedronGeometry(.18);
    const sparks = Array.from({ length: 34 }, () => {
      const mesh = new T.Mesh(shard, new T.MeshBasicMaterial({
        color: "#ffd8a9", transparent: true, depthWrite: false,
        toneMapped: false, blending: T.AdditiveBlending
      }));
      mesh.visible = false;
      scene.add(mesh);
      return { mesh, velocity: new T.Vector3() };
    });
    return { group, outer, inner, light, hit, ring, flare, burst, shockwaves, launchWave, charge, launch, arcs, trail, sparks };
  }

  // Sizes come from the 2D game: ×5 is the giant. LELLA at ×5 is 11.6 m tall.
  const UNIT = 11.6 / 5;
  const MODELS = {
    lello: { name: "LILO", url: "arena-assets/LILO-arena.glb", radius: .18, shadow: [.49, .35] },
    lilli: { name: "LELLA", url: "arena-assets/LELLA-arena.glb", radius: .16, shadow: [.40, .22] }
  };
  const ARENA_SCALE = 3;
  const wrap = angle => Math.atan2(Math.sin(angle), Math.cos(angle));

  function createRings(scene, count) {
    const geometry = new T.TorusGeometry(1, .035, 6, 72);
    return Array.from({ length: count }, () => {
      const mesh = new T.Mesh(geometry, new T.MeshBasicMaterial({
        color: "#fff1c5", transparent: true, opacity: 0, depthWrite: false,
        blending: T.AdditiveBlending, toneMapped: false
      }));
      mesh.rotation.x = -Math.PI / 2;
      mesh.visible = false;
      scene.add(mesh);
      return { mesh, age: 1, life: 1, from: 1, to: 1, opacity: 1, linear: false };
    });
  }

  function createPuffs(scene, count) {
    const map = glowTexture();
    return Array.from({ length: count }, () => {
      const sprite = new T.Sprite(new T.SpriteMaterial({
        map, color: "#f3c1ca", transparent: true, opacity: 0, depthWrite: false, toneMapped: false
      }));
      sprite.visible = false;
      scene.add(sprite);
      return { sprite, velocity: new T.Vector3(), age: 1, life: 1, size: 1 };
    });
  }

  function createDanger(scene) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 128;
    const ctx = canvas.getContext("2d");
    const glow = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    glow.addColorStop(0, "rgba(255,70,120,.05)");
    glow.addColorStop(.6, "rgba(255,70,120,.2)");
    glow.addColorStop(.86, "rgba(255,110,150,.7)");
    glow.addColorStop(.93, "rgba(255,226,236,.95)");
    glow.addColorStop(1, "rgba(255,70,120,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, 128, 128);
    const texture = new T.CanvasTexture(canvas);
    texture.colorSpace = T.SRGBColorSpace;
    const disc = new T.Mesh(new T.PlaneGeometry(2, 2), new T.MeshBasicMaterial({
      map: texture, transparent: true, opacity: 0, depthWrite: false, toneMapped: false
    }));
    disc.rotation.x = -Math.PI / 2;
    disc.renderOrder = 2;
    disc.visible = false;
    scene.add(disc);
    return disc;
  }

  function createCombatants(scene, options = {}) {
    if (!T.GLTFLoader) {
      options.onStatus?.({ label: "Loader 3D assente", detail: "GLTFLoader non disponibile.", until: 0 });
      return null;
    }
    const loader = new T.GLTFLoader();
    const online = Boolean(options.online);
    const lineup = options.lineup || { giant: "lilli", sizes: { lello: 1.44, lilli: 5 } };
    const heroKind = lineup.giant === "lello" ? "lilli" : "lello";
    const heroModel = MODELS[heroKind];
    const giantModel = MODELS[lineup.giant];
    const status = { label: "Caricamento personaggi…", detail: `Importo ${heroModel.name} e ${giantModel.name}.`, until: 0 };
    const player = createActor(scene, actorSpec(heroModel, lineup.sizes[heroKind],
      online ? -5 : 3.55, online ? 3 : 7.85, online ? Math.PI / 2 : 3.01), loader, reportLoading);
    const boss = createActor(scene, actorSpec(giantModel, lineup.sizes[lineup.giant],
      online ? 5 : 4.75, online ? 3 : -1.3, online ? -Math.PI / 2 : -.28), loader, reportLoading);
    const up = new T.Vector3(0, 1, 0);
    const zAxis = new T.Vector3(0, 0, 1);
    const direction = new T.Vector3();
    const midpoint = new T.Vector3();
    const impactPoint = new T.Vector3();
    const beamFront = new T.Vector3();
    const beamTail = new T.Vector3();
    const pivot = new T.Vector3();
    const gripPoint = new T.Vector3();
    const probe = new T.Vector3();
    const still = new T.Vector3();
    const poseRotation = new T.Quaternion();
    const poseEuler = new T.Euler();
    const flashColor = new T.Color("#ffb0dc");
    const starMap = rushTexture();
    const fighters = [];
    const rings = createRings(scene, 20);
    const puffs = createPuffs(scene, 60);
    const danger = createDanger(scene);
    const hazards = [];
    let ringIndex = 0;
    let puffIndex = 0;
    let dangerFX = 0;
    let clock = 0;
    let celebrateAt = 0;
    let reducedMotion = false;
    let matchOver = false;
    const hero = makeFighter(player, heroModel.name, lineup.sizes[heroKind], heroModel);
    const giant = makeFighter(boss, giantModel.name, lineup.sizes[lineup.giant], giantModel);
    hero.foe = giant;
    giant.foe = hero;
    giant.brain = !online;
    const heroIsHost = heroKind === "lello";
    const local = online && options.guest === heroIsHost ? giant : hero;
    const opponent = local.foe;
    for (const f of fighters) f.reach = f.radius + f.foe.radius + 2.2 * Math.sqrt(f.k);
    giant.beam.inner.material.color.set("#ffc2dc");
    const brain = { wait: 2.8 };
    const gap = () => Math.hypot(player.x - boss.x, player.z - boss.z);

    function actorSpec(model, size, x, z, rotationY) {
      const height = UNIT * size;
      return {
        url: model.url, x, z, height, rotationY,
        shadowWidth: model.shadow[0] * height, shadowDepth: model.shadow[1] * height
      };
    }

    function makeFighter(actor, name, size, model) {
      const k = actor.height / 3.35;
      const f = {
        actor, name, size, k, brain: false, foe: null, reach: 4,
        spawn: { x: actor.x, z: actor.z, facing: actor.visual.rotation.y },
        radius: model.radius * actor.height,
        // Bigger means slower, stronger and tougher: the same rule for both fighters.
        tempo: clamp(Math.pow(k, -.55), .5, 1.1),
        speed: clamp(6.9 * Math.pow(k, -.8), 2.2, 7.6),
        power: Math.pow(k, .35),
        maxHealth: Math.round(100 * Math.pow(size, .6)),
        limit: (12.6 - k) * ARENA_SCALE,
        minZ: (-8.6 + .9 * k) * ARENA_SCALE,
        fxScale: Math.pow(k, .6),
        facing: actor.visual.rotation.y,
        action: {
          name: "idle", time: 0, duration: 1, hit: false,
          direction: new T.Vector3(0, 0, 1), aim: new T.Vector3(), launchPoint: new T.Vector3()
        },
        gait: 0, walkPhase: 0, stepIndex: 0, jumpLead: -1, lean: 0,
        combo: 0, comboTime: 0, swing: 0, chain: 0, queuedPunch: false,
        safe: 0, hurtTime: 9, hurtForce: 0, knock: new T.Vector3(), flashing: false, ended: false,
        weapon: createWeapon(actor.visual, actor.height), beam: createBeam(scene),
        impactTime: 1, impactForce: 0, launchWaveTime: 1, trailIndex: 0, hammerFX: 0
      };
      f.health = f.maxHealth;
      f.weapon.scale.setScalar(.83 * k);
      actor.aura.scale.setScalar(5.2 * f.fxScale);
      f.stars = Array.from({ length: 4 }, () => {
        const star = new T.Sprite(new T.SpriteMaterial({
          map: starMap, color: "#ffe7a6", transparent: true, depthWrite: false,
          blending: T.AdditiveBlending, toneMapped: false
        }));
        star.visible = false;
        scene.add(star);
        return star;
      });
      fighters.push(f);
      return f;
    }

    function publish(label, detail, ttl = .8) {
      status.label = label;
      status.detail = detail;
      status.until = performance.now() / 1000 + ttl;
      options.onStatus?.(status);
    }
    options.onStatus?.(status);

    function reportLoading() {
      if (player.error || boss.error) {
        const missing = [player.error && hero.name, boss.error && giant.name].filter(Boolean).join(" e ");
        publish("Caricamento non riuscito", "Modelli mancanti o non leggibili: " + missing, Infinity);
        options.onLoadError?.();
      } else if (player.ready && boss.ready) {
        if (online) options.onReady?.();
        else publish("Si combatte!", `${giant.name} è il gigante e lo guida l'avversario. Clic sul gioco per usare il mouse.`, 3.5);
      }
    }

    function placeBeam(f, from, to) {
      direction.subVectors(to, from);
      const length = Math.max(.001, direction.length());
      direction.normalize();
      midpoint.copy(from).add(to).multiplyScalar(.5);
      for (const mesh of [f.beam.outer, f.beam.inner]) {
        mesh.position.copy(midpoint);
        mesh.scale.set(f.fxScale, length, f.fxScale);
        mesh.quaternion.setFromUnitVectors(up, direction);
      }
    }

    function resetBones(actor) {
      for (const [name, bone] of Object.entries(actor.bones)) bone.quaternion.copy(actor.restPose[name]);
    }

    function pose(actor, name, x = 0, y = 0, z = 0) {
      const bone = actor.bones[name];
      if (bone) bone.quaternion.copy(actor.restPose[name]).multiply(poseRotation.setFromEuler(poseEuler.set(x, y, z)));
    }

    function addPose(actor, name, x = 0, y = 0, z = 0) {
      const bone = actor.bones[name];
      if (bone) bone.quaternion.multiply(poseRotation.setFromEuler(poseEuler.set(x, y, z)));
    }

    function turnTo(f, x, z) {
      if (x * x + z * z > 1e-6) f.facing = Math.atan2(x, z);
    }

    function trackFoe(f, dt, rate) {
      const foe = f.foe.actor;
      const err = wrap(Math.atan2(foe.x - f.actor.x, foe.z - f.actor.z) - f.facing);
      f.facing += clamp(err, -rate * dt, rate * dt);
    }

    function inFront(f, cone) {
      const foe = f.foe.actor;
      return Math.abs(wrap(Math.atan2(foe.x - f.actor.x, foe.z - f.actor.z) - f.facing)) < cone;
    }

    function translate(f, x, z) {
      const a = f.actor;
      const other = f.foe.actor;
      let nextX = a.x + x;
      let nextZ = Math.max(f.minZ, a.z + z);
      const radius = Math.hypot(nextX, nextZ);
      if (radius > f.limit) {
        nextX *= f.limit / radius;
        nextZ *= f.limit / radius;
      }
      const dx = nextX - other.x;
      const dz = nextZ - other.z;
      const distance = Math.hypot(dx, dz);
      const keep = f.radius + f.foe.radius + .78;
      if (distance < keep) {
        if (distance < .001) return;
        nextX = other.x + dx * keep / distance;
        nextZ = other.z + dz * keep / distance;
      }
      a.x = a.root.position.x = nextX;
      a.z = a.root.position.z = nextZ;
    }

    function rotateAroundBody(f, x, y, z) {
      const a = f.actor;
      a.action.rotation.set(x, y, z, "ZYX");
      const center = a.height * .43;
      pivot.set(0, center * a.action.scale.y, 0).applyQuaternion(a.action.quaternion);
      a.action.position.set(-pivot.x, center - pivot.y, -pivot.z);
    }

    function surfacePoint(victim, fromX, fromZ, y, out = impactPoint) {
      const v = victim.actor;
      direction.set(fromX - v.x, 0, fromZ - v.z);
      if (direction.lengthSq() < 1e-6) direction.set(0, 0, 1);
      direction.normalize();
      return out.set(v.x + direction.x * victim.radius, v.floor + y, v.z + direction.z * victim.radius);
    }

    // ---- Effects shared by both fighters ----
    function shake(force) {
      if (!reducedMotion && force > .01) options.onShake?.(force);
    }

    function spawnRing(x, z, from, to, life, color, opacity = .7, delay = 0, linear = false) {
      const ring = rings[ringIndex = (ringIndex + 1) % rings.length];
      Object.assign(ring, { from, to, life, opacity, age: -delay, linear });
      ring.mesh.position.set(x, .3, z);
      ring.mesh.material.color.set(color);
    }

    function puff(x, y, z, size, vx, vy, vz, life = .8, color = "#f3c1ca") {
      const p = puffs[puffIndex = (puffIndex + 1) % puffs.length];
      p.sprite.visible = true;
      p.sprite.position.set(x, y, z);
      p.sprite.material.color.set(color);
      p.velocity.set(vx, vy, vz);
      p.age = 0;
      p.life = life;
      p.size = size;
    }

    function dustBurst(x, z, spread, count, color) {
      for (let i = 0; i < count; i++) {
        const angle = (i + Math.random() * .7) / count * TAU;
        const speed = (1.2 + Math.random() * 1.8) * Math.sqrt(spread);
        puff(x + Math.cos(angle) * spread * .4, .42, z + Math.sin(angle) * spread * .4,
          (.45 + Math.random() * .45) * spread, Math.cos(angle) * speed, .3 + Math.random() * .7,
          Math.sin(angle) * speed, .7 + Math.random() * .5, color);
      }
    }

    function showDanger(x, z, radius, strength) {
      danger.visible = true;
      danger.position.set(x, .27, z);
      danger.scale.set(radius, radius, 1);
      danger.material.opacity = clamp(strength, 0, 1) * (.6 + .3 * Math.sin(clock * 15));
    }

    function blast(f, point, force) {
      const fx = f.beam;
      f.impactTime = 0;
      f.impactForce = force;
      fx.hit.position.copy(point);
      fx.hit.scale.setScalar(f.fxScale);
      if (force > 1) {
        for (const wave of fx.shockwaves) wave.position.set(point.x, .38, point.z);
        options.onHammerPulse?.([44, 28, 78]);
      }
      fx.ring.material.color.set(force > 1 ? "#ffc9f6" : "#ffdc9d");
      fx.ring.quaternion.setFromUnitVectors(zAxis, direction);
      fx.light.position.copy(point);
      const grow = Math.sqrt(f.fxScale);
      for (let i = 0; i < fx.sparks.length; i++) {
        const { mesh, velocity } = fx.sparks[i];
        const angle = i * 2.39996;
        const speed = (2.2 + (i % 6) * .63) * force * grow;
        mesh.visible = i < (force > 1 ? 34 : 14);
        mesh.position.copy(point);
        mesh.material.color.set(i % 4 === 0 ? "#fff3da" : fx.ring.material.color);
        velocity.set(Math.cos(angle) * speed + direction.x, 1.6 + i % 7, Math.sin(angle) * speed + direction.z);
        mesh.scale.set(force > 1 ? .54 : .8, force > 1 ? 2.8 : 1.3, .62).multiplyScalar(grow);
        mesh.quaternion.setFromUnitVectors(up, pivot.copy(velocity).normalize());
      }
    }

    function report(victim, force) {
      const data = { health: victim.health, max: victim.maxHealth, combo: victim.foe.combo, force };
      if (victim === opponent) options.onHit?.(data);
      else options.onPlayerHit?.(data);
    }

    function impact(attacker, victim, force, damage, y) {
      if (matchOver) return false;
      if (victim.safe > 0) {
        if (victim === local && (!online || victim.action.name === "dodge")) {
          publish("Schivata perfetta!", "Durante la capriola sei intoccabile.", .9);
        }
        return false;
      }
      surfacePoint(victim, attacker.actor.x, attacker.actor.z, y);
      blast(attacker, impactPoint, force);
      victim.hurtTime = 0;
      victim.hurtForce = force;
      attacker.combo++;
      attacker.comboTime = 3;
      victim.health = Math.max(0, victim.health - Math.round(damage * attacker.power));
      victim.knock.set(victim.actor.x - attacker.actor.x, 0, victim.actor.z - attacker.actor.z).normalize()
        .multiplyScalar((3 + force * 6) * Math.sqrt(attacker.k / victim.k));
      shake(victim === local ? .45 + force * .5 : force * .9);
      report(victim, force);
      if (victim.health === 0) knockOut(victim);
      else if (force >= 1.3 || (victim.k < 2 * attacker.k && force >= .6 && victim.action.name !== "jump")) startHurt(victim);
      if (victim === hero || online) victim.safe = Math.max(victim.safe, .55);
      return true;
    }

    function knockOut(f) {
      matchOver = true;
      hazards.length = 0;
      startDown(f);
      celebrateAt = clock + 1.4;
      if (f === opponent) publish("Vittoria!", `${f.name} crolla a terra.`, Infinity);
      else publish("KO", `${f.name} non riesce più a rialzarsi.`, Infinity);
    }

    // ---- Actions: the same moves for both, scaled by size and speed ----
    function resetRig(f) {
      const a = f.actor;
      const fx = f.beam;
      a.action.rotation.set(0, 0, 0);
      a.action.position.set(0, 0, 0);
      a.action.scale.set(1, 1, 1);
      resetBones(a);
      f.weapon.rotation.z = .36;
      f.weapon.visible = false;
      a.aura.visible = false;
      a.root.position.y = a.floor;
      fx.group.visible = false;
      fx.charge.visible = false;
      fx.arcs.visible = false;
      fx.launch.visible = false;
    }

    function finishAction(f) {
      f.action.name = "idle";
      f.action.time = 0;
      resetRig(f);
    }

    function startPunch(f) {
      if (!f.brain && gap() > f.reach) {
        if (f === local) publish("Troppo lontano", `Avvicinati a ${f.foe.name} per i pugni.`, .9);
        return false;
      }
      const act = f.action;
      // Much bigger fighters punch downward like a hammer fist.
      Object.assign(act, { name: "punch", time: 0, hit: false, heavy: f.k > f.foe.k * 1.5 });
      act.windup = f.brain ? .46 : .1;
      act.duration = (f.brain ? .78 : .43) / f.tempo;
      act.side = f.swing % 2 === 0 ? 1 : -1;
      act.finisher = f.swing % 3 === 2;
      f.swing++;
      if (f.brain) publish(`${f.name} carica un pugno`, "Rotola con Shift quando il braccio scende.", 1.3);
      else {
        turnTo(f, f.foe.actor.x - f.actor.x, f.foe.actor.z - f.actor.z);
        if (f === local) publish("Pugni", "Premi di nuovo per concatenare i colpi.", .55);
      }
      return true;
    }

    function startDodge(f, move) {
      const act = f.action;
      Object.assign(act, { name: "dodge", time: 0, duration: .68 / f.tempo, hit: false, dust: 0 });
      if (move.lengthSq() > .01) act.direction.set(move.x, 0, move.z).normalize();
      else act.direction.set(Math.sin(f.facing), 0, Math.cos(f.facing));
      if (f.brain) publish(`${f.name} rotola!`, "Salta o spostati di lato per non farti travolgere.", 1.3);
      else if (f === local) publish("Schivata", "Durante la capriola sei intoccabile.", .65);
      return true;
    }

    function startJump(f, move, target) {
      const act = f.action;
      const a = f.actor;
      Object.assign(act, {
        name: "jump", time: 0, duration: .92 / f.tempo, hit: false,
        landed: false, lastFlight: 0, travel: 0, targeted: !!target
      });
      act.height = 2.25 * Math.pow(f.k, .62);
      if (target) {
        act.direction.set(target.x - a.x, 0, target.z - a.z);
        const span = act.direction.length();
        if (span > .001) {
          act.direction.multiplyScalar(1 / span);
          turnTo(f, act.direction.x, act.direction.z);
        } else act.direction.set(Math.sin(f.facing), 0, Math.cos(f.facing));
        act.travel = clamp(span - (f.radius + f.foe.radius + .9), 0, 9);
        act.aim.set(a.x + act.direction.x * act.travel, 0, a.z + act.direction.z * act.travel);
        const radius = Math.hypot(act.aim.x, act.aim.z);
        if (radius > f.limit) act.aim.multiplyScalar(f.limit / radius);
        act.aim.z = Math.max(f.minZ, act.aim.z);
      } else act.direction.copy(move);
      a.action.position.y = 0;
      f.jumpLead = -f.jumpLead;
      if (f.brain && target) publish(`${f.name} salta!`, "Quando atterra salta anche tu: l'onda corre sul terreno.", 1.6);
      else if (f === local && !matchOver) publish("Salto", "Usa i comandi di movimento per cambiare direzione in aria.", .9);
      return true;
    }

    function startHammer(f) {
      if (!f.brain && gap() <= f.reach) {
        if (f === local) publish("Martello a distanza", "Allontanati per scagliare il fascio di luce.", .9);
        return false;
      }
      const act = f.action;
      Object.assign(act, { name: "hammer", time: 0, duration: 1.72 / f.tempo, hit: false, launched: false });
      turnTo(f, f.foe.actor.x - f.actor.x, f.foe.actor.z - f.actor.z);
      f.weapon.visible = true;
      f.actor.aura.visible = true;
      if (f === local) publish("Martello delle Rose", "La rotazione carica il fascio di luce.", 1.72);
      else publish(`${f.name} carica il martello`, "Quando parte il fascio spostati di lato.", 2);
      return true;
    }

    function startHurt(f) {
      finishAction(f);
      Object.assign(f.action, { name: "hurt", time: 0, duration: .46 / f.tempo, hit: false });
      f.chain = 0;
      f.queuedPunch = false;
    }

    function startDown(f) {
      finishAction(f);
      Object.assign(f.action, { name: "down", time: 0, duration: 3 / f.tempo, hit: false });
      f.chain = 0;
      f.queuedPunch = false;
    }

    function updatePunch(f, progress, dt) {
      const a = f.actor;
      const act = f.action;
      const k = f.k;
      const heavy = act.heavy;
      const q = clamp((progress - act.windup) / (1 - act.windup), 0, 1);
      const load = smoothstep(progress, 0, act.windup) * (1 - smoothstep(q, 0, .32));
      const wave = Math.sin(q ** .77 * Math.PI) ** 2;
      const side = act.side;
      const arm = side > 0 ? "L" : "R";
      const off = side > 0 ? "R" : "L";
      const lift = act.finisher && !heavy ? wave * .35 : 0;
      const fistX = a.x + Math.sin(f.facing) * f.reach * .7;
      const fistZ = a.z + Math.cos(f.facing) * f.reach * .7;
      if (f.brain && progress < act.windup) {
        trackFoe(f, dt, .8);
        dangerFX = Math.max(dangerFX, .25 * load);
        showDanger(fistX, fistZ, 1.2 + .6 * k, .35 + .65 * load);
      }
      a.visual.rotation.x = .08 * wave - .07 * load + (heavy ? .30 * wave + .06 * load : 0);
      a.action.scale.set(1 + .04 * load, 1 - .05 * load + .03 * wave, 1 + .04 * load);
      pose(a, "pelvis", 0, -side * .16 * wave + side * .10 * load);
      pose(a, "chest", .12 * wave - .06 * load - lift + (heavy ? .28 * wave : 0), -side * .38 * wave + side * .32 * load);
      pose(a, "head", -.10 * wave + .05 * load);
      const raise = heavy ? 1.35 * load - .25 * wave : .30 * wave + .25 * load + lift * 2.6;
      pose(a, "upper_arm." + arm, raise, 0, side * (.70 * load - 1.35 * wave));
      pose(a, "forearm." + arm, heavy ? .5 * load : 0, 0, -side * (.75 * load + .10 * wave));
      pose(a, "upper_arm." + off, -.10 * wave, 0, side * .45 * (load + wave));
      pose(a, "forearm." + off, 0, 0, side * .50 * (load + wave));
      pose(a, "thigh." + arm, -.42 * wave + .15 * load);
      pose(a, "thigh." + off, .28 * wave - .10 * load);
      pose(a, "calf." + arm, .30 * wave);
      pose(a, "calf." + off, .20 * load + .15 * wave);
      a.action.position.set(Math.sin(f.facing) * wave * .52 * k, lift * k, Math.cos(f.facing) * wave * .52 * k);
      if (!act.hit && q >= .39) {
        act.hit = true;
        if (heavy) {
          dustBurst(fistX, fistZ, .35 * k, act.finisher ? 12 : 7);
          spawnRing(fistX, fistZ, .2 * k, (act.finisher ? 2 : 1.3) * k, .7, "#ffe1c9", .7);
          shake(act.finisher ? .8 : .5);
        }
        if (gap() <= f.reach + .6 && (!f.brain || inFront(f, .85))) {
          impact(f, f.foe, act.finisher ? .95 : .68, act.finisher ? 14 : 10,
            heavy ? f.foe.actor.height * .5 : a.height * .51 + lift * k);
        }
      }
      if (progress >= 1) {
        finishAction(f);
        if (!f.brain) {
          if (f.queuedPunch && !matchOver) startPunch(f);
          f.queuedPunch = false;
        } else if (--f.chain > 0 && !matchOver && gap() < f.reach + 1.5) startPunch(f);
      }
    }

    function updateDodge(f, progress, dt) {
      const a = f.actor;
      const act = f.action;
      const k = f.k;
      const spin = smoothstep(progress, .10, .80);
      const tuck = smoothstep(progress, 0, .13) * (1 - smoothstep(progress, .80, .98));
      const brace = Math.sin(Math.PI * clamp((progress - .78) / .22, 0, 1));
      const speed = (2.5 + Math.sin(progress * Math.PI) ** 1.4 * 7.8) * dt * Math.pow(k, .15);
      translate(f, act.direction.x * speed, act.direction.z * speed);
      a.root.position.y = a.floor + (.15 * tuck + .32 * Math.sin(Math.PI * spin) - .10 * brace) * k;
      a.action.scale.set(1 + .07 * tuck, 1 - .34 * tuck - .08 * brace, 1 + .09 * tuck);
      const axis = pivot.set(act.direction.z, 0, -act.direction.x);
      a.action.quaternion.setFromAxisAngle(axis, spin * TAU);
      const center = a.height * .49;
      pivot.set(0, center * a.action.scale.y, 0).applyQuaternion(a.action.quaternion);
      a.action.position.set(-pivot.x, center - .30 * tuck * k - pivot.y, -pivot.z);
      pose(a, "pelvis", .28 * tuck);
      pose(a, "chest", .40 * tuck + .18 * brace, .14 * Math.sin(spin * TAU) * tuck);
      pose(a, "head", .52 * tuck - .16 * brace);
      pose(a, "thigh.L", -.88 * tuck - .27 * brace);
      pose(a, "thigh.R", -1.08 * tuck - .32 * brace);
      pose(a, "calf.L", 1.12 * tuck + .30 * brace);
      pose(a, "calf.R", 1.24 * tuck + .35 * brace);
      pose(a, "foot.L", -.32 * tuck);
      pose(a, "foot.R", -.37 * tuck);
      pose(a, "upper_arm.L", -.30 * tuck, 0, -.98 * tuck);
      pose(a, "upper_arm.R", -.30 * tuck, 0, .98 * tuck);
      pose(a, "forearm.L", .20 * tuck, 0, -.62 * tuck);
      pose(a, "forearm.R", .20 * tuck, 0, .62 * tuck);
      act.dust -= dt;
      if (tuck > .4 && act.dust <= 0) {
        act.dust = .05;
        puff(a.x - act.direction.x * .4 * k, .4, a.z - act.direction.z * .4 * k, .55 * k,
          -act.direction.x * 1.5, .5, -act.direction.z * 1.5, .5);
      }
      // Rolling makes the roller untouchable for a moment, for both fighters.
      if (progress > .04 && progress < .72) f.safe = Math.max(f.safe, .04);
      if (f.brain && !act.hit && progress > .15 && progress < .85 && gap() < f.radius + f.foe.radius + 1.1) {
        act.hit = true;
        impact(f, f.foe, .9, 13, f.foe.actor.height * .45);
      }
      if (progress >= 1) finishAction(f);
    }

    function updateJump(f, progress, dt, move) {
      const a = f.actor;
      const act = f.action;
      const k = f.k;
      const flight = clamp((progress - .17) / .64, 0, 1);
      const arc = 4 * flight * (1 - flight);
      const crouch = smoothstep(progress, 0, .12) * (1 - smoothstep(progress, .13, .20));
      const push = smoothstep(progress, .12, .19) * (1 - smoothstep(progress, .22, .40));
      const tuck = smoothstep(flight, .12, .42) * (1 - smoothstep(flight, .58, .86));
      const reach = smoothstep(flight, .60, .90) * (1 - smoothstep(progress, .84, .90));
      const landing = smoothstep(progress, .80, .86) * (1 - smoothstep(progress, .88, 1));
      const bounce = Math.sin(Math.PI * clamp((progress - .90) / .10, 0, 1));
      const bend = crouch + landing;
      if (act.targeted) {
        const step = act.travel * (flight - act.lastFlight);
        act.lastFlight = flight;
        translate(f, act.direction.x * step, act.direction.z * step);
        if (f.brain && progress < .84) {
          showDanger(act.aim.x, act.aim.z, f.radius + 2.4, .3 + .5 * smoothstep(progress, .15, .8));
          dangerFX = Math.max(dangerFX, .2);
        }
      } else {
        act.direction.lerp(move, 1 - Math.exp(-(move.lengthSq() > .01 ? 9 : 2.6) * dt));
        const speed = (2.4 + arc * 4.4 - bend * 1.3) * dt * Math.sqrt(k);
        translate(f, act.direction.x * speed, act.direction.z * speed);
      }

      // Anticipation squash, launch stretch, tuck at the top, reach down, landing squash.
      a.root.position.y = a.floor + Math.pow(arc, .8) * act.height - bend * .12 * k;
      const stretch = push * .17 + reach * .07 - tuck * .04;
      const wide = 1 + bend * .11 - stretch * .45 + bounce * .03;
      a.action.scale.set(wide, 1 - bend * .22 + stretch - bounce * .05, wide);
      a.visual.rotation.x = .30 * crouch - .14 * push + .22 * tuck - .06 * reach + .16 * landing;
      a.visual.rotation.z = f.jumpLead * (.10 * tuck - .05 * reach) - f.lean * .12 * arc;
      pose(a, "pelvis", .16 * bend + .22 * tuck);
      pose(a, "spine", .14 * bend - .12 * push + .10 * tuck);
      pose(a, "chest", .18 * bend - .16 * push + .20 * tuck, f.jumpLead * .14 * tuck);
      pose(a, "head", .16 * crouch - .30 * push - .08 * tuck - .14 * reach + .10 * landing, 0, -f.jumpLead * .12 * tuck);
      for (const [side, sign] of [["L", 1], ["R", -1]]) {
        const lead = sign === f.jumpLead;
        pose(a, "thigh." + side, -.62 * bend + .22 * push - (lead ? 1.25 : .85) * tuck - .18 * reach, 0, sign * .12 * arc);
        pose(a, "calf." + side, .95 * bend + (lead ? .70 : 1.15) * tuck + .12 * reach);
        pose(a, "foot." + side, -.30 * bend + .55 * push - .30 * tuck + .20 * reach);
        pose(a, "upper_arm." + side, -.32 * crouch + 1.55 * push + (lead ? 1.25 : 1.0) * tuck + 1.35 * reach - .20 * landing,
          0, sign * (.80 * crouch - .30 * push + (lead ? -.25 : .20) * tuck));
        pose(a, "forearm." + side, .45 * tuck + .30 * reach, 0, -sign * (.35 * crouch + .25 * landing));
      }
      if (!act.landed && progress >= .81) {
        act.landed = true;
        land(f);
      }
      if (progress >= 1) finishAction(f);
    }

    function land(f) {
      const a = f.actor;
      const k = f.k;
      dustBurst(a.x, a.z, .55 * k, k > 2 ? 18 : 7);
      spawnRing(a.x, a.z, .3 * k, 1.6 * k, .45, "#ffe9dc", .5);
      // A much heavier fighter shakes the ground: the wave runs on the floor and only a jump clears it.
      if (!matchOver && f.k > f.foe.k * 1.5) {
        const start = f.radius + .2;
        const speed = 12;
        const life = 1.05;
        for (let i = 0; i < 3; i++) {
          spawnRing(a.x, a.z, start, start + speed * life, life, i === 1 ? "#ff4f8a" : "#ffe1b0", .9, i * .06, true);
        }
        hazards.push({ x: a.x, z: a.z, age: 0, start, speed, life, width: 1.15, damage: 16, force: 1.05, hit: false, from: f });
        shake(1.25);
        options.onHammerPulse?.([60, 30, 90]);
      } else shake(.06 * k * k);
    }

    function updateHammer(f, progress, dt) {
      const a = f.actor;
      const act = f.action;
      const fx = f.beam;
      const weapon = f.weapon;
      const k = f.k;
      const foe = f.foe;
      const aimed = online || f.brain;
      const release = .57;
      const arrival = .77;
      const windup = Math.sin(clamp(progress / .18, 0, 1) * Math.PI);
      const turn = clamp((progress - .09) / (release - .09), 0, 1);
      const spin = turn * turn * (3 - 2 * turn);
      const tuck = Math.sin(turn * Math.PI) ** .76;
      const recoil = Math.sin(clamp((progress - release) / (1 - release), 0, 1) * Math.PI) ** 1.8;

      a.action.scale.set(1 + .06 * tuck, 1 - .11 * tuck - .09 * windup, 1 + .04 * tuck);
      rotateAroundBody(f, Math.sin(spin * TAU) * Math.PI / 6, .12 * windup, -spin * TAU + .12 * windup);
      a.root.position.y = a.floor + (.96 * tuck - .14 * windup) * Math.pow(k, .75);
      pose(a, "pelvis", .23 * tuck + .11 * windup);
      pose(a, "chest", .24 * tuck + .27 * windup - .20 * recoil, .33 * tuck - .25 * recoil);
      pose(a, "head", .26 * tuck + .14 * windup - .16 * recoil, -.14 * tuck);
      pose(a, "thigh.L", -.83 * tuck - .33 * windup);
      pose(a, "thigh.R", -.98 * tuck - .38 * windup);
      pose(a, "calf.L", .97 * tuck + .35 * windup);
      pose(a, "calf.R", 1.1 * tuck + .4 * windup);
      pose(a, "foot.L", .24 * tuck - .10 * recoil);
      pose(a, "foot.R", .30 * tuck - .12 * recoil);
      pose(a, "upper_arm.L", .32 * tuck, 0, -.63 * tuck);
      pose(a, "forearm.L", .28 * tuck, 0, -.43 * tuck);
      pose(a, "upper_arm.R", .19 * tuck + .29 * recoil, 0, .36 * tuck + .26 * recoil);
      pose(a, "forearm.R", .26 * tuck, 0, .34 * tuck);

      const hand = a.bones["hand.R"];
      if (hand) {
        hand.localToWorld(gripPoint.set(0, .036, 0));
        weapon.position.copy(a.visual.worldToLocal(gripPoint));
        weapon.position.z += .10 * k;
      }
      weapon.rotation.set(.16 * tuck - .45 * recoil, .22 * windup, .46 - .44 * tuck + .37 * recoil);
      a.aura.material.opacity = (1 - spin) * .22;
      if (progress < release) {
        if (f.brain) {
          trackFoe(f, dt, .9);
          dangerFX = Math.max(dangerFX, .2 + spin * .5);
        }
        fx.charge.visible = true;
        weapon.localToWorld(fx.charge.position.set(0, 1.94, 0));
        fx.charge.scale.setScalar((1.4 + spin * 3.3) * f.fxScale);
        fx.charge.material.opacity = .34 + spin * .59;
        const trace = fx.trail[f.trailIndex];
        trace.age = 0;
        trace.sprite.position.copy(fx.charge.position);
        f.trailIndex = (f.trailIndex + 1) % fx.trail.length;
        fx.arcs.visible = true;
        fx.arcs.position.set(a.x, a.root.position.y + a.height * .56, a.z);
        fx.arcs.scale.setScalar((.62 + spin * .62) * f.fxScale);
        fx.arcs.rotation.set(spin * 2, spin * TAU, -spin * 2.8);
        for (const arc of fx.arcs.children) arc.material.opacity = .22 + spin * .58;
        f.hammerFX = .11 + spin * .38;
      } else {
        fx.charge.visible = false;
        fx.arcs.visible = false;
        if (!act.launched) {
          act.launched = true;
          weapon.localToWorld(act.launchPoint.set(0, 1.94, 0));
          fx.launchWave.position.set(a.x, .36, a.z);
          f.launchWaveTime = 0;
          options.onHammerPulse?.(30);
          // Taking a step after the beam fires lets you dodge its original target.
          if (aimed) {
            act.aim.set(foe.actor.x, foe.actor.floor + foe.actor.height * .45, foe.actor.z);
            shake(.35);
          }
        }
        const travel = clamp((progress - release) / (arrival - release), 0, 1);
        if (!aimed) surfacePoint(foe, a.x, a.z, foe.actor.height * .40, act.aim);
        beamFront.lerpVectors(act.launchPoint, act.aim, travel);
        beamTail.lerpVectors(act.launchPoint, act.aim, clamp((progress - .86) / .14, 0, 1));
        const energy = 1 - clamp((progress - .83) / .17, 0, 1);
        fx.group.visible = progress < 1;
        placeBeam(f, beamTail, beamFront);
        fx.outer.material.uniforms.time.value = reducedMotion ? 0 : act.time;
        fx.outer.material.uniforms.strength.value = energy;
        fx.inner.material.opacity = energy * .94;
        fx.launch.visible = travel < .58;
        fx.launch.position.copy(act.launchPoint);
        fx.launch.scale.setScalar((2.2 + travel * 3) * f.fxScale);
        fx.launch.material.opacity = (1 - travel) ** 2 * (reducedMotion ? .35 : .92);
        f.hammerFX = energy * .82;
        if (!act.hit && travel >= 1) {
          act.hit = true;
          if (!aimed) impact(f, foe, 1.35, 26, foe.actor.height * .40);
          else {
            const v = foe.actor;
            const dodged = Math.hypot(v.x - act.aim.x, v.z - act.aim.z) > 1.4 + foe.radius
              || v.root.position.y - v.floor > .35 * v.height;
            if (dodged || !impact(f, foe, 1.35, 26, v.height * .45)) {
              direction.set(0, 1, 0);
              blast(f, probe.set(act.aim.x, .5, act.aim.z), 1.2);
              spawnRing(act.aim.x, act.aim.z, .5, 5, .8, "#ffd3ec", .8);
              dustBurst(act.aim.x, act.aim.z, 1.1, 10);
              shake(.5);
              if (dodged && (f.brain || foe === local)) publish("Fascio evitato", "Spostati di lato quando parte il fascio.", 1);
            }
          }
        }
      }
      if (progress >= 1) finishAction(f);
    }

    function updateHurt(f, progress) {
      const a = f.actor;
      const jolt = Math.sin(Math.PI * Math.min(1, progress * 1.6)) * (1 - progress * .4);
      a.visual.rotation.x = -.42 * jolt;
      a.action.scale.set(1 + .05 * jolt, 1 - .10 * jolt, 1 + .05 * jolt);
      pose(a, "head", -.35 * jolt);
      pose(a, "chest", -.25 * jolt);
      for (const [side, sign] of [["L", 1], ["R", -1]]) {
        pose(a, "upper_arm." + side, .75 * jolt, 0, sign * .45 * jolt);
        pose(a, "forearm." + side, .35 * jolt);
        pose(a, "thigh." + side, -.25 * jolt * (sign > 0 ? 1 : -.4));
      }
      if (progress >= 1) finishAction(f);
    }

    function updateDown(f, progress) {
      const a = f.actor;
      const act = f.action;
      const k = f.k;
      const p = Math.min(progress, .5);
      const down = smoothstep(p, 0, .16);
      const thud = Math.sin(clamp((p - .12) / .14, 0, 1) * Math.PI);
      if (!act.hit && p > .13) {
        act.hit = true;
        dustBurst(a.x, a.z, .6 * k, k > 2 ? 18 : 9);
        spawnRing(a.x, a.z, .4 * k, 2.4 * k, .8, "#ffe2cf", .6);
        shake(.15 * k);
      }
      a.visual.rotation.x = -1.22 * down;
      a.root.position.y = a.floor + .16 * k * down;
      a.action.scale.set(1 + .06 * thud, 1 - .12 * thud, 1 + .06 * thud);
      pose(a, "head", -.3 * down + .08 * Math.sin(clock * 2.4) * down);
      for (const [side, sign] of [["L", 1], ["R", -1]]) {
        pose(a, "upper_arm." + side, .9 * down, 0, sign * .3 * down);
        pose(a, "forearm." + side, .3 * down);
        pose(a, "thigh." + side, -.55 * down, 0, sign * .25 * down);
        pose(a, "calf." + side, .35 * down);
      }
      const head = a.bones.head;
      if (head) head.getWorldPosition(probe);
      else probe.set(a.x, a.floor + a.height * .5, a.z);
      const show = p > .14;
      for (let i = 0; i < f.stars.length; i++) {
        const star = f.stars[i];
        star.visible = show;
        if (!show) continue;
        const angle = clock * 3.4 + i * TAU / f.stars.length;
        star.position.set(probe.x + Math.cos(angle) * .55 * k, probe.y + .45 * k + Math.sin(angle * 2) * .08 * k,
          probe.z + Math.sin(angle) * .55 * k);
        star.scale.setScalar(.42 * k * (.8 + .2 * Math.sin(clock * 9 + i)));
      }
      if (progress >= .5 && !f.ended) {
        f.ended = true;
        options.onEnd?.({ won: f === opponent, loser: f.name, winner: f.foe.name });
      }
    }

    function updateIdle(f, dt, speed, stepSign, lateral) {
      const a = f.actor;
      const k = f.k;
      a.action.rotation.set(0, 0, 0);
      f.gait += (speed - f.gait) * (1 - Math.exp(-12 * f.tempo * dt));
      f.walkPhase += dt * (f.gait > .08 ? 14 * stepSign * Math.pow(f.tempo, 1.6) : 2.6 * f.tempo);
      const stride = Math.sin(f.walkPhase) * f.gait;
      const bob = Math.abs(Math.sin(f.walkPhase));
      const breathe = Math.sin(f.walkPhase) * (1 - f.gait);
      a.action.position.y = bob * f.gait * .21 * Math.sqrt(k);
      a.action.scale.set(1 + .025 * breathe, 1 - .025 * breathe + .03 * f.gait * (bob - .5), 1 + .025 * breathe);
      // Waddle over the standing leg, lean into the walk and into side steps.
      a.visual.rotation.z = stride * .085 + lateral * .1 * f.gait;
      a.visual.rotation.x = f.gait * .09 * stepSign * (1 - Math.abs(lateral) * .6);
      pose(a, "pelvis", 0, stride * .16);
      pose(a, "thigh.L", -stride * .82);
      pose(a, "thigh.R", stride * .82);
      pose(a, "calf.L", Math.max(0, stride) * .78);
      pose(a, "calf.R", Math.max(0, -stride) * .78);
      pose(a, "foot.L", -Math.max(0, stride) * .28);
      pose(a, "foot.R", -Math.max(0, -stride) * .28);
      pose(a, "upper_arm.L", -.15 * f.gait - .06 * breathe, 0, stride * .62);
      pose(a, "upper_arm.R", -.15 * f.gait - .06 * breathe, 0, stride * .62);
      pose(a, "forearm.L", 0, 0, -.18 * f.gait);
      pose(a, "forearm.R", 0, 0, .18 * f.gait);
      pose(a, "chest", f.gait * .12 + .03 * breathe, -stride * .16, -stride * .05);
      pose(a, "head", -f.gait * .06 + .02 * breathe, stride * .07, stride * .05);
      const step = Math.floor(f.walkPhase / Math.PI);
      if (step !== f.stepIndex) {
        if (f.gait > .3) footstep(f, step);
        f.stepIndex = step;
      }
      if (f === local && !matchOver && status.until < performance.now() / 1000) {
        const near = gap() <= f.reach;
        const label = near ? "Pugni pronti" : "Martello pronto";
        if (status.label !== label) publish(label, near ? "Clic sinistro o J da vicino." : "Clic destro o F da lontano.", 0);
      }
    }

    function footstep(f, step) {
      const a = f.actor;
      const bone = a.bones[(step & 1) ? "foot.L" : "foot.R"];
      if (bone) bone.getWorldPosition(probe);
      else probe.set(a.x, 0, a.z);
      if (f.k > 2) {
        dustBurst(probe.x, probe.z, .5 * f.k, 5);
        spawnRing(probe.x, probe.z, .3 * f.k, f.k, .6, "#ffd9c4", .4);
        shake(.06 * f.k * (1 - clamp(gap() / 24, 0, 1)));
      } else puff(probe.x, .4, probe.z, .4 * f.k, 0, .5, 0, .45);
    }

    // ---- The opponent's giant: slow, heavy, telegraphed (Dark Souls style) ----
    function think(dt) {
      const f = giant;
      const dx = player.x - boss.x;
      const dz = player.z - boss.z;
      const d = Math.hypot(dx, dz);
      const err = wrap(Math.atan2(dx, dz) - f.facing);
      f.facing += clamp(err, -2.1 * f.tempo * dt, 2.1 * f.tempo * dt);
      brain.wait -= dt;
      const walk = d > f.reach - .3 && Math.abs(err) < 1.1 ? 1 : 0;
      if (brain.wait > 0 || hero.action.name === "down") return walk;
      const roll = Math.random();
      let started = false;
      if (d <= f.reach + .3) {
        if (Math.abs(err) < .6) {
          f.chain = roll < .35 ? 3 : 2;
          started = startPunch(f);
        } else started = startJump(f, still, player);
      } else if (d < 11) {
        if (roll < .5) started = startJump(f, still, player);
        else if (roll < .8 && Math.abs(err) < .5) started = startDodge(f, probe.set(dx, 0, dz));
      } else started = roll < .7 ? startHammer(f) : startJump(f, still, player);
      if (started) brain.wait = (1.2 + Math.random() * 1.6) / (f.tempo * 2);
      return started ? 0 : walk;
    }

    function advance(f, dt, move) {
      const act = f.action;
      act.time += dt;
      const progress = clamp(act.time / act.duration, 0, 1);
      if (act.name === "punch") updatePunch(f, progress, dt);
      else if (act.name === "dodge") updateDodge(f, progress, dt);
      else if (act.name === "jump") updateJump(f, progress, dt, move);
      else if (act.name === "hammer") updateHammer(f, progress, dt);
      else if (act.name === "hurt") updateHurt(f, progress);
      else if (act.name === "down") updateDown(f, progress);
    }

    function animateFx(f, dt) {
      const fx = f.beam;
      f.impactTime = Math.min(1, f.impactTime + dt);
      const fade = Math.max(0, 1 - f.impactTime / .52);
      const heavy = f.impactForce > 1;
      fx.ring.scale.setScalar(.49 + f.impactTime * 6 * f.impactForce);
      fx.ring.material.opacity = fade ** 2;
      fx.flare.scale.setScalar(3.5 + f.impactTime * 5);
      fx.flare.material.opacity = fade ** 3 * .85;
      fx.burst.scale.setScalar(5.6 + f.impactTime * 9);
      fx.burst.material.opacity = heavy ? fade ** 3 * (reducedMotion ? .42 : 1) : 0;
      f.launchWaveTime = Math.min(1, f.launchWaveTime + dt);
      const launchFade = Math.max(0, 1 - f.launchWaveTime / .47);
      fx.launchWave.visible = launchFade > 0;
      fx.launchWave.scale.setScalar((.65 + f.launchWaveTime * 13) * f.fxScale);
      fx.launchWave.material.opacity = launchFade ** 1.5 * .84;
      for (let i = 0; i < fx.shockwaves.length; i++) {
        const wave = fx.shockwaves[i];
        const age = f.impactTime - i * .092;
        const power = 1 - age / .68;
        wave.visible = heavy && age >= 0 && power > 0;
        if (!wave.visible) continue;
        wave.scale.setScalar((.85 + age * (15 - i * 1.25)) * f.fxScale);
        wave.material.opacity = power ** 1.65 * (reducedMotion ? .56 : .94);
      }
      if (fx.charge.visible) {
        fx.light.position.copy(fx.charge.position);
        fx.light.intensity = f.hammerFX * 58 * f.fxScale;
      } else {
        fx.light.position.copy(fx.hit.position);
        fx.light.intensity = fade ** 2 * f.impactForce * (heavy ? 75 : 32);
      }
      for (const trace of fx.trail) {
        trace.age += dt;
        const glow = 1 - trace.age / .23;
        trace.sprite.visible = glow > 0;
        if (glow <= 0) continue;
        trace.sprite.scale.setScalar((1.35 + (1 - glow) * 1.3) * f.fxScale);
        trace.sprite.material.opacity = glow ** 2 * .7;
      }
      for (const { mesh, velocity } of fx.sparks) {
        if (!mesh.visible) continue;
        mesh.visible = fade > 0;
        mesh.material.opacity = fade;
        mesh.position.addScaledVector(velocity, dt);
        velocity.y -= dt * 13;
        mesh.rotation.z += dt * 9;
      }
    }

    function settle(f, dt) {
      const a = f.actor;
      if (f.knock.lengthSq() > .01) {
        translate(f, f.knock.x * dt, f.knock.z * dt);
        f.knock.multiplyScalar(Math.exp(-6 * dt));
      }
      a.visual.rotation.y += wrap(f.facing - a.visual.rotation.y) * (1 - Math.exp(-18 * f.tempo * dt));
      const fade = Math.max(0, 1 - f.hurtTime / .52);
      if (fade > 0) {
        const wobble = Math.sin(f.hurtTime * 18) * fade * f.hurtForce * (f.k < f.foe.k ? 2 : 1);
        addPose(a, "chest", -.13 * wobble);
        addPose(a, "head", -.14 * wobble);
      }
      const flash = Math.max(0, 1 - f.hurtTime / .18) * Math.min(1, f.hurtForce * 1.3);
      if (flash > 0 || f.flashing) {
        for (const material of a.materials) material.emissive.copy(material.userData.baseEmissive).lerp(flashColor, flash * .7);
        f.flashing = flash > 0;
      }
      a.shadow.position.x = a.x;
      a.shadow.position.z = a.z;
      a.shadow.material.opacity = .67 / (1 + (a.root.position.y - a.floor) / f.k);
      if (f.comboTime > 0) {
        f.comboTime -= dt;
        if (f.comboTime <= 0 && f.combo > 0) {
          f.combo = 0;
          if (f === local) report(f.foe, 0);
        }
      }
      animateFx(f, dt);
    }

    function updateRings(dt) {
      for (const ring of rings) {
        if (ring.age >= ring.life) {
          ring.mesh.visible = false;
          continue;
        }
        ring.age += dt;
        const t = ring.age / ring.life;
        ring.mesh.visible = t >= 0 && t < 1;
        if (!ring.mesh.visible) continue;
        const ease = ring.linear ? t : 1 - (1 - t) ** 3;
        const radius = ring.from + (ring.to - ring.from) * ease;
        ring.mesh.scale.set(radius, radius, 1);
        ring.mesh.material.opacity = ring.opacity * (1 - t) ** 1.4;
      }
    }

    function updatePuffs(dt) {
      for (const p of puffs) {
        if (!p.sprite.visible) continue;
        p.age += dt;
        const t = p.age / p.life;
        if (t >= 1) {
          p.sprite.visible = false;
          continue;
        }
        p.sprite.position.addScaledVector(p.velocity, dt);
        p.velocity.multiplyScalar(Math.exp(-2.6 * dt));
        p.velocity.y += dt * .5;
        p.sprite.scale.setScalar(p.size * (.55 + 1.5 * Math.sqrt(t)));
        p.sprite.material.opacity = .55 * (1 - t) ** 1.6;
      }
    }

    function updateHazards(dt) {
      for (let i = hazards.length - 1; i >= 0; i--) {
        const h = hazards[i];
        h.age += dt;
        if (h.age > h.life) {
          hazards.splice(i, 1);
          continue;
        }
        if (h.hit) continue;
        const victim = h.from.foe;
        const v = victim.actor;
        const radius = h.start + h.speed * h.age;
        const d = Math.hypot(v.x - h.x, v.z - h.z);
        const grounded = v.root.position.y - v.floor < .45 * victim.k;
        if (grounded && Math.abs(d - radius) < h.width * Math.sqrt(victim.k)) {
          h.hit = true;
          impact(h.from, victim, h.force, h.damage, v.height * .3);
        }
      }
    }

    function updateHuman(f, dt, input) {
      const move = input.move || still;
      f.lean = input.lateral || 0;
      const act = f.action;
      if (act.name === "idle") {
        if (input.facing !== undefined && online) f.facing = input.facing;
        if (input.dodge) startDodge(f, move);
        else if (input.jump) startJump(f, move);
        else if (input.hammer) startHammer(f);
        else if (input.punch) startPunch(f);
        if (act.name === "idle") {
          if (input.facing !== undefined) f.facing = input.facing;
          const amount = Math.min(1, move.length());
          if (amount > .001) {
            const pace = f.speed * (input.ahead < 0 ? .6 : input.ahead > 0 ? 1 : .85) * dt;
            translate(f, move.x * pace, move.z * pace);
          }
          updateIdle(f, dt, amount, input.ahead < 0 ? -1 : 1, f.lean);
        }
      } else {
        if (act.name === "punch" && input.punch) f.queuedPunch = true;
        if (act.name === "jump" && input.facing !== undefined) f.facing = input.facing;
        advance(f, dt, move);
      }
    }

    function restart() {
      matchOver = false;
      clock = celebrateAt = dangerFX = 0;
      danger.visible = false;
      hazards.length = 0;
      for (const ring of rings) {
        ring.age = ring.life;
        ring.mesh.visible = false;
      }
      for (const puff of puffs) puff.sprite.visible = false;
      for (const f of fighters) {
        finishAction(f);
        Object.assign(f, {
          health: f.maxHealth, facing: f.spawn.facing, gait: 0, walkPhase: 0, stepIndex: 0, lean: 0,
          jumpLead: -1, combo: 0, comboTime: 0, swing: 0, chain: 0, queuedPunch: false,
          safe: 0, hurtTime: 9, hurtForce: 0, ended: false,
          impactTime: 1, impactForce: 0, launchWaveTime: 1, trailIndex: 0, hammerFX: 0
        });
        f.knock.set(0, 0, 0);
        const a = f.actor;
        a.x = a.root.position.x = f.spawn.x;
        a.z = a.root.position.z = f.spawn.z;
        a.visual.rotation.set(0, f.facing, 0);
        for (const star of f.stars) star.visible = false;
        for (const trace of f.beam.trail) trace.age = 1;
        for (const spark of f.beam.sparks) spark.mesh.visible = false;
        settle(f, 0);
        report(f, 0);
      }
      publish("Si combatte!", `Tu controlli ${local.name}.`, 3.5);
    }

    function update(dt, rawInput, challengerInput, reduceMotion = rawInput.reduceMotion) {
      if (!player.ready || !boss.ready) return;
      clock += dt;
      reducedMotion = reduceMotion;
      dangerFX = 0;
      danger.visible = false;
      for (const f of fighters) {
        resetBones(f.actor);
        f.actor.visual.rotation.x = f.actor.visual.rotation.z = 0;
        f.safe = Math.max(0, f.safe - dt);
        f.hurtTime += dt;
        f.hammerFX = 0;
      }
      const heroInput = online && !heroIsHost ? challengerInput : rawInput;
      const giantInput = heroIsHost ? challengerInput : rawInput;
      updateHuman(hero, dt, matchOver ? { facing: online ? undefined : heroInput.facing } : heroInput);
      if (online) updateHuman(giant, dt, matchOver ? {} : giantInput);
      else if (giant.action.name === "idle") {
        const walk = matchOver ? 0 : think(dt);
        if (giant.action.name === "idle") {
          if (walk) translate(giant, Math.sin(giant.facing) * giant.speed * dt, Math.cos(giant.facing) * giant.speed * dt);
          updateIdle(giant, dt, walk, 1, 0);
        }
      } else advance(giant, dt, still);
      if (matchOver && clock > celebrateAt) {
        const winner = hero.health > 0 ? hero : giant;
        if (winner.action.name === "idle") startJump(winner, still);
        celebrateAt = clock + 1.6 / winner.tempo;
      }
      for (const f of fighters) settle(f, dt);
      updateHazards(dt);
      updateRings(dt);
      updatePuffs(dt);
    }

    return {
      update, restart,
      roster: {
        player: { name: local.name, health: local.maxHealth },
        opponent: { name: opponent.name, health: opponent.maxHealth }
      },
      viewScale: local.k,
      opponentRadius: opponent.radius,
      getCameraPositions(follow, target) {
        const a = local.actor;
        const b = opponent.actor;
        follow.set(a.x, a.root.position.y - a.floor, a.z);
        target.set(b.x, b.floor + b.height * .48, b.z);
        return a.visual.rotation.y;
      },
      getHammerFX() { return local.hammerFX; },
      getDangerFX() { return dangerFX; },
      getDistance: gap
    };
  }

  globalThis.LelliniCombat = { createCombatants };
})();
