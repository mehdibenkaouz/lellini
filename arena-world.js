(() => {
  "use strict";

  const T = globalThis.THREE;
  const TAU = Math.PI * 2;
  const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

  function rng(seed) {
    return () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let n = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      n ^= n + Math.imul(n ^ (n >>> 7), 61 | n);
      return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
    };
  }

  function canvasTexture(size, paint) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    paint(canvas.getContext("2d"), size);
    const texture = new T.CanvasTexture(canvas);
    texture.colorSpace = T.SRGBColorSpace;
    return texture;
  }

  function marbleTexture() {
    const random = rng(1444);
    const texture = canvasTexture(256, (ctx, size) => {
      ctx.fillStyle = "#eae6e7";
      ctx.fillRect(0, 0, size, size);
      for (let i = 0; i < 65; i++) {
        const x = random() * size, y = random() * size, r = 4 + random() * 59;
        const fog = ctx.createRadialGradient(x, y, 0, x, y, r);
        fog.addColorStop(0, i % 3 === 0 ? "#77707a2c" : "#ffffff43");
        fog.addColorStop(1, "#b9adb200");
        ctx.fillStyle = fog;
        ctx.fillRect(x - r, y - r, r * 2, r * 2);
      }
      for (let i = 0; i < 3500; i++) {
        const radius = .24 + random() * .9;
        ctx.fillStyle = i % 3 === 0 ? "#76606735" : "#fffaf730";
        ctx.fillRect(random() * size, random() * size, radius, radius);
      }
      for (let i = 0; i < 10; i++) {
        const a = random() * size, shift = 13 + random() * 24;
        ctx.beginPath();
        for (let j = 0; j <= size; j += 3) {
          const x = a + j * .51 + Math.sin(j * .027 + i) * shift + Math.sin(j * .10) * 3;
          if (j) ctx.lineTo(x, j);
          else ctx.moveTo(x, j);
        }
        ctx.lineWidth = i % 4 === 0 ? 1.4 : .55;
        ctx.strokeStyle = i % 4 === 0 ? "#62526020" : "#ffffff42";
        ctx.stroke();
      }
    });
    texture.wrapS = texture.wrapT = T.RepeatWrapping;
    return texture;
  }

  function glowTexture() {
    return canvasTexture(96, (ctx, size) => {
      const mid = size / 2;
      const light = ctx.createRadialGradient(mid, mid, 0, mid, mid, mid);
      light.addColorStop(0, "rgba(255,255,255,.95)");
      light.addColorStop(.18, "rgba(255,224,245,.55)");
      light.addColorStop(.47, "rgba(255,159,213,.19)");
      light.addColorStop(1, "rgba(255,110,197,0)");
      ctx.fillStyle = light;
      ctx.fillRect(0, 0, size, size);
    });
  }

  function heartPath(scale = 1) {
    const shape = new T.Shape();
    shape.moveTo(0, -.80 * scale);
    shape.bezierCurveTo(-.18 * scale, -.63 * scale, -1.07 * scale, -.06 * scale, -.99 * scale, .40 * scale);
    shape.bezierCurveTo(-.95 * scale, .89 * scale, -.36 * scale, 1.05 * scale, 0, .59 * scale);
    shape.bezierCurveTo(.36 * scale, 1.05 * scale, .95 * scale, .89 * scale, .99 * scale, .40 * scale);
    shape.bezierCurveTo(1.07 * scale, -.06 * scale, .18 * scale, -.63 * scale, 0, -.80 * scale);
    return shape;
  }

  function tileGeometry(width, height, bevel) {
    const w = width * .5 - bevel;
    const shape = new T.Shape();
    shape.moveTo(-w * .97, -w * .96);
    shape.lineTo(w * .90, -w);
    shape.lineTo(w, -w * .89);
    shape.lineTo(w * .94, w * .94);
    shape.lineTo(-w * .92, w);
    shape.lineTo(-w, w * .83);
    shape.closePath();
    const geometry = new T.ExtrudeGeometry(shape, {
      depth: height - bevel * 2, bevelEnabled: true, bevelThickness: bevel,
      bevelSize: bevel, bevelSegments: 1, steps: 1, curveSegments: 1
    });
    geometry.rotateX(-Math.PI / 2);
    geometry.translate(0, bevel - height * .5, 0);
    return geometry;
  }

  function terrainHeight(x, z) {
    const r = Math.hypot(x, z);
    const detail = Math.sin(x * .187 + z * .103) * .70 + Math.cos(z * .252 - x * .11) * .42
      + Math.sin(x * .46 - z * .36) * .23;
    const outskirts = clamp((r - 17) / 13, 0, 1);
    const hills = Math.sin(x * .056 + z * .028) * 2.7 + Math.cos(z * .07) * 1.8;
    return -.88 - outskirts * .6 + outskirts * (detail + hills * clamp((r - 25) / 24, 0, 1))
      + detail * .21 * (1 - outskirts);
  }

  function createSky(scene) {
    const sky = new T.Mesh(new T.SphereGeometry(440, 30, 18), new T.ShaderMaterial({
      side: T.BackSide, depthWrite: false, fog: false,
      uniforms: {
        low: { value: new T.Color("#ffc0a7") }, mid: { value: new T.Color("#e4629d") },
        high: { value: new T.Color("#783363") }, cloud: { value: new T.Color("#ff8fb8") },
        sunlight: { value: new T.Color("#fff5cb") },
        sun: { value: new T.Vector3(-.37, .265, -.89).normalize() }
      },
      vertexShader: `
        varying vec3 vWorld;
        void main() {
          vec4 world = modelMatrix * vec4(position, 1.0);
          vWorld = world.xyz;
          gl_Position = projectionMatrix * viewMatrix * world;
        }
      `,
      fragmentShader: `
        varying vec3 vWorld;
        uniform vec3 low, mid, high, cloud, sunlight, sun;
        float hash(vec2 p) { return fract(sin(dot(p,vec2(12.9898,78.233))) * 43758.5453); }
        float noise(vec2 p) {
          vec2 f = fract(p); vec2 i = floor(p);
          vec2 s = f*f*(3.0-2.0*f);
          return mix(mix(hash(i),hash(i+vec2(1.0,0.0)),s.x),
            mix(hash(i+vec2(0.0,1.0)),hash(i+1.0),s.x),s.y);
        }
        void main() {
          vec3 dir = normalize(vWorld - cameraPosition);
          float h = max(dir.y, 0.0);
          vec3 base = mix(low, mid, smoothstep(-.08,.27,dir.y));
          base = mix(base, high, smoothstep(.18,.84,h));
          vec2 p = vec2(dir.x * 15.0 + dir.z * 4.0, dir.y * 29.0 - dir.z * 5.5);
          float n = noise(p) * .58 + noise(p*2.1) * .27 + noise(p*4.3) * .15;
          float wisps = smoothstep(.48,.77,n) * smoothstep(.025,.13,h) * (1.0 - smoothstep(.41,.65,h));
          base = mix(base,cloud,wisps*.68);
          float distanceToSun = length(dir - sun);
          base += sunlight * (.74*exp(-6.8*distanceToSun) + .15*exp(-24.0*distanceToSun));
          base = mix(base, sunlight * 2.1, 1.0 - smoothstep(.039,.042,distanceToSun));
          gl_FragColor = vec4(base,1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `
    }));
    sky.renderOrder = -20;
    scene.add(sky);
  }

  function createWorld(scene, compact) {
    const random = rng(30481);
    const between = (a, b) => a + (b - a) * random();
    const pick = list => list[Math.floor(random() * list.length)];
    const marble = marbleTexture();
    const glow = glowTexture();
    const batches = new Map();
    const dummy = new T.Object3D();
    const white = new T.Color(0xffffff);
    const box = new T.BoxGeometry(1, 1, 1);
    const paver = tileGeometry(1.23, .14, .029);
    const stoneBlock = tileGeometry(1, .96, .065);
    const cylinder = new T.CylinderGeometry(1, 1, 1, 9);
    const carvingGeometry = new T.ExtrudeGeometry(heartPath(), {
      depth: .25, bevelEnabled: true, bevelThickness: .09, bevelSize: .085, bevelSegments: 2, curveSegments: 16
    });
    carvingGeometry.translate(0, 0, -.125);

    const sandstone = new T.MeshStandardMaterial({ color: 0xffffff, map: marble, roughness: .91 });
    const satin = new T.MeshStandardMaterial({ color: "#88475e", roughness: .78, map: marble });
    const metal = new T.MeshStandardMaterial({ color: "#ffbd89", metalness: .39, roughness: .36 });
    const bronze = new T.MeshStandardMaterial({ color: "#ab6074", metalness: .30, roughness: .52 });
    const marbleDark = new T.MeshStandardMaterial({ color: "#8f5069", roughness: .91, map: marble });
    const grass = new T.MeshStandardMaterial({ color: 0xffffff, roughness: .99, vertexColors: true });
    const ceramic = new T.MeshStandardMaterial({ color: 0xffffff, roughness: .75 });
    const pinkLight = new T.MeshBasicMaterial({ color: "#ffc2dc", toneMapped: false });
    const warmLight = new T.MeshBasicMaterial({ color: "#ffeedc", toneMapped: false });
    const stoneColors = ["#bd7087", "#d18c99", "#e2a5ac", "#f1c5c6", "#a65973", "#cb7c92", "#c789a1"];
    const paverColors = ["#b16e87", "#b8778c", "#c5899a", "#b47a90", "#d19aa5", "#af7189", "#bc7c91", "#c48498"];

    function mesh(geometry, material, x, y, z, parent = scene, cast = true) {
      const result = new T.Mesh(geometry, material);
      result.position.set(x, y, z);
      result.castShadow = cast;
      result.receiveShadow = true;
      parent.add(result);
      return result;
    }

    function instance(geometry, material, x, y, z, sx, sy, sz, yaw = 0, tint, pitch = 0, roll = 0, cast = false) {
      const key = geometry.id + ":" + material.id + ":" + cast;
      if (!batches.has(key)) batches.set(key, { geometry, material, cast, transforms: [], colors: [] });
      const batch = batches.get(key);
      dummy.position.set(x, y, z);
      dummy.scale.set(sx, sy, sz);
      dummy.rotation.set(pitch, yaw, roll);
      dummy.updateMatrix();
      batch.transforms.push(dummy.matrix.clone());
      batch.colors.push(tint ? new T.Color(tint) : white);
    }

    function stone(x, y, z, sx, sy, sz, tint, yaw = 0, lean = 0, cast = true) {
      instance(stoneBlock, sandstone, x, y, z, sx, sy, sz, yaw, tint || pick(stoneColors), 0, lean, cast);
    }

    function pole(x, y, z, radius, height, tint, cast = true) {
      instance(cylinder, ceramic, x, y, z, radius, height, radius, Math.PI / 18, tint, 0, 0, cast);
    }

    function tube(points, radius, material, parent = scene, smooth = false) {
      const curve = new T.CatmullRomCurve3(points);
      const geometry = new T.TubeGeometry(curve, Math.max(6, points.length * (smooth ? 6 : 2)), radius, 5, false);
      return mesh(geometry, material, 0, 0, 0, parent, false);
    }

    function sprite(x, y, z, size, tint, opacity, parent = scene) {
      const halo = new T.Sprite(new T.SpriteMaterial({
        map: glow, color: tint, transparent: true, opacity, depthWrite: false,
        blending: T.AdditiveBlending, toneMapped: false
      }));
      halo.position.set(x, y, z);
      halo.scale.set(size, size, 1);
      parent.add(halo);
      return halo;
    }

    function ground() {
      const terrain = new T.PlaneGeometry(390, 390, 135, 135);
      terrain.rotateX(-Math.PI / 2);
      const positions = terrain.attributes.position;
      const colors = [];
      const rose = new T.Color("#91647e");
      const sage = new T.Color("#8b728a");
      const mauve = new T.Color("#6e465e");
      for (let i = 0; i < positions.count; i++) {
        const x = positions.getX(i), z = positions.getZ(i);
        const y = terrainHeight(x, z);
        positions.setY(i, y);
        const blend = clamp((Math.sin(x * .11) + Math.cos(z * .17) + 2) * .23, 0, 1);
        const color = rose.clone().lerp(sage, blend).lerp(mauve, clamp((.8 - y) * .08, .08, .45));
        color.multiplyScalar(between(.86, 1.12));
        colors.push(color.r, color.g, color.b);
      }
      terrain.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
      terrain.computeVertexNormals();
      mesh(terrain, grass, 0, 0, 0, scene, false);

      // Layered ridgelines beyond the garden keep the ruin readable through haze.
      for (let layer = 0; layer < 3; layer++) {
        const coords = [];
        const indices = [];
        const radius = 74 + layer * 30;
        for (let segment = 0; segment <= 104; segment++) {
          const a = segment / 104 * TAU;
          const crest = Math.max(1, 4.8 + layer * 3.9 + Math.sin(a * 5 + layer) * 5.2 +
              Math.cos(a * 9 - layer * 2) * 3.0 + Math.sin(a * 23) * 1.4 + between(-1.8, 1.8));
          coords.push(Math.cos(a) * radius, crest, Math.sin(a) * radius,
            Math.cos(a) * (radius + 6), -11, Math.sin(a) * (radius + 6));
          if (segment) {
            const v = segment * 2;
            indices.push(v - 2, v, v - 1, v, v + 1, v - 1);
          }
        }
        const mountain = new T.BufferGeometry();
        mountain.setAttribute("position", new T.Float32BufferAttribute(coords, 3));
        mountain.setIndex(indices);
        mesh(mountain, new T.MeshBasicMaterial({
          side: T.DoubleSide, color: ["#a16a8a", "#b37d9a", "#c990a8"][layer]
        }), 0, 0, -14, scene, false);
      }
    }

    function pavedCourt() {
      mesh(new T.CylinderGeometry(17.3, 17.6, 1.12, 92), satin, 0, -.56, 0, scene, false);
      mesh(new T.CylinderGeometry(17.0, 17.0, .057, 92), marbleDark, 0, .015, 0, scene, false);
      for (let row = -14; row <= 14; row++) {
        for (let column = -14; column <= 14; column++) {
          const x = (column + (row & 1) * .5) * 1.20;
          const z = row * 1.20;
          const r = Math.hypot(x, z);
          if (r > 16.67) continue;
          const tint = new T.Color(pick(paverColors)).lerp(new T.Color("#d89eaa"), Math.max(0, 1 - r / 14) * .51);
          instance(paver, sandstone, x, between(.105, .14), z, between(.957, .986), between(.75, 1.10),
            between(.957, .987), between(-.034, .034), tint, between(-.009, .009), between(-.009, .009));
        }
      }
      for (let i = 0; i < 105; i++) {
        const a = i / 105 * TAU;
        const r = 17.31;
        stone(Math.cos(a) * r, -.03, Math.sin(a) * r, .96, .48, .64,
          i % 5 === 0 ? "#e8adba" : "#a96783", Math.PI * .5 - a, 0, false);
        if (i % 13 !== 0) continue;
        stone(Math.cos(a) * (r - .02), -.32, Math.sin(a) * (r - .02), 1.3, .73, .76,
          "#c08295", Math.PI * .5 - a, 0, false);
      }
      for (let i = 0; i < 66; i++) {
        const a = i / 66 * TAU;
        const r = 11.12;
        stone(Math.cos(a) * r, .142, Math.sin(a) * r, 1.04, .15, .28,
          i % 3 ? "#d8a399" : "#e8b5a3", Math.PI * .5 - a, 0, false);
      }
      for (const radius of [6, 6.24, 8.81, 10.68]) {
        const ring = mesh(new T.TorusGeometry(radius, radius > 8 ? .017 : .031, 5, 112),
          radius === 6.24 ? bronze : metal, 0, .218, 0, scene, false);
        ring.rotation.x = -Math.PI / 2;
      }
      const inlay = mesh(new T.ShapeGeometry(heartPath(2.76), 42), satin, 0, .221, 0, scene, false);
      inlay.rotation.x = -Math.PI / 2;
      const heartBorder = heartPath(2.76).getSpacedPoints(64).map(point => new T.Vector3(point.x, .242, -point.y));
      tube(heartBorder, .07, metal);
      for (let i = 0; i < 8; i++) {
        const a = TAU * i / 8;
        const symbol = mesh(new T.ShapeGeometry(heartPath(.47), 12), metal, Math.sin(a) * 7.45, .226, Math.cos(a) * 7.45, scene, false);
        symbol.rotation.set(-Math.PI / 2, 0, -a);
        const dot = mesh(new T.CircleGeometry(.095, 7), warmLight, Math.sin(a) * 5.56, .226, Math.cos(a) * 5.56, scene, false);
        dot.rotation.x = -Math.PI / 2;
      }
      for (let i = 0; i < 9; i++) {
        for (let j = -1; j <= 1; j++) {
          const x = j * 1.34 + between(-.13, .13);
          const z = 17.7 + i * 1.39 + between(-.17, .17);
          instance(paver, sandstone, x, terrainHeight(x, z) + .15, z, 1.03, 1.2, 1.05, between(-.13, .13), pick(stoneColors));
        }
      }
    }

    const banners = [];
    const flames = [];
    const portalUniforms = { time: { value: 0 } };

    function archPoint(part, u, half, spring, rise, edge) {
      const t = 1 - u;
      const width = half + edge;
      const top = rise + edge * 1.02;
      const x = -width * (t * t * t + 2.97 * t * t * u + 1.58 * t * u * u);
      const y = spring + top * (1.40 * t * t * u + 2.06 * t * u * u + u * u * u);
      return new T.Vector2(x * part, y);
    }

    function voussoirs(parent, half, spring, rise, thickness, depth, gap) {
      for (const side of [-1, 1]) {
        for (let i = 0; i < 9; i++) {
          if (gap?.(side, i)) continue;
          const a = (i + .037) / 9, b = (i + .963) / 9;
          const inner = [a, (a + b) / 2, b].map(u => archPoint(side, u, half, spring, rise, 0));
          const outer = [b, (a + b) / 2, a].map(u => archPoint(side, u, half, spring, rise, thickness));
          const segment = new T.Shape([...inner, ...outer]);
          segment.closePath();
          const bevel = Math.min(.061, thickness * .11);
          const geometry = new T.ExtrudeGeometry(segment, {
            depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, curveSegments: 1
          });
          const color = pick(stoneColors.slice(0, 4));
          const material = new T.MeshStandardMaterial({ map: marble, color, roughness: .88 });
          mesh(geometry, material, 0, 0, -depth / 2, parent);
        }
      }
    }

    function trimArch(parent, half, spring, rise, outside, z, radius, material, steps) {
      const points = [];
      for (let i = 0; i <= steps; i++) {
        const side = i / steps <= .5 ? 1 : -1;
        const u = 1 - Math.abs(2 * i / steps - 1);
        const point = archPoint(side, u, half, spring, rise, outside);
        points.push(new T.Vector3(point.x, point.y, z));
      }
      tube(points, radius, material, parent);
    }

    function plazaColumn(x, z, y, height, width, ruin = false, yaw = 0) {
      stone(x, y + .19, z, width * 1.58, .35, width * 1.55, "#955569", yaw);
      stone(x, y + .46, z, width * 1.40, .22, width * 1.36, "#d8a0ad", yaw);
      stone(x, y + .68, z, width * 1.16, .26, width * 1.18, "#bf758a", yaw);
      const h = height - .88;
      const layers = Math.max(2, Math.round(h / .68));
      for (let i = 0; i < layers; i++) {
        const lean = ruin && i > layers * .67 ? between(-.11, .11) : between(-.012, .012);
        const lx = ruin ? between(-.07, .07) : 0;
        const lz = ruin ? between(-.055, .055) : 0;
        stone(x + lx, y + .81 + (i + .5) * (h / layers), z + lz, width * between(.97, 1.025),
          h / layers * .98, width * between(.91, .99), pick(stoneColors), yaw + between(-.022, .022), lean);
      }
      if (!ruin) {
        const bandY = y + height;
        stone(x, bandY - .02, z, width * 1.20, .23, width * 1.20, "#bd738a", yaw);
        stone(x, bandY + .21, z, width * 1.33, .24, width * 1.36, "#e4a7ac", yaw);
      }
    }

    function gateway() {
      const half = 3.37, spring = 4.62, rise = 5.16;
      const x = 0, y = .87, z = -11.95;
      const gate = new T.Group();
      gate.position.set(x, y, z);
      scene.add(gate);
      const gateColor = new T.MeshStandardMaterial({ color: "#e2a9ad", roughness: .61, map: marble });
      const lead = new T.MeshStandardMaterial({ color: "#b57b86", roughness: .65, metalness: .34 });
      const perimeter = new T.Shape();
      perimeter.moveTo(-half, -.02);
      for (let i = 0; i <= 32; i++) {
        const point = archPoint(i <= 16 ? 1 : -1, 1 - Math.abs(i / 16 - 1), half, spring, rise, 0);
        perimeter.lineTo(point.x, point.y);
      }
      perimeter.lineTo(half, -.02);
      perimeter.closePath();
      const portal = new T.ShaderMaterial({
        side: T.DoubleSide,
        uniforms: portalUniforms,
        vertexShader: `
          varying vec2 vLocal;
          void main() {
            vLocal=position.xy;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0);
          }
        `,
        fragmentShader: `
          uniform float time;
          varying vec2 vLocal;
          void main() {
            vec2 uv = vec2(vLocal.x / 3.4, vLocal.y / 9.7);
            vec2 p = vec2(uv.x, (uv.y - .42) * 1.45);
            float r = length(p);
            float a = atan(p.y, p.x);
            float mist = .5 + .5 * sin(a * 5.0 + r * 22.0 - time * 1.36 + sin(uv.y * 19.0 + time * .6) * 1.6);
            float spiral = pow(max(0.0, mist), 2.3) * (.72 + .28 * cos(uv.y * 28.0 + uv.x * 4.0));
            vec3 color = mix(vec3(.16,.021,.090), vec3(.61,.126,.33), .65 * exp(-r * 1.6) + spiral * .34);
            color += vec3(.93,.24,.60) * exp(-4.7*r) * (.77 + .19 * sin(time*1.7));
            vec2 h = vec2(p.x * 3.63, (p.y + .04) * 3.36);
            float q = dot(h,h)-.27;
            float val = q*q*q - h.x*h.x*h.y*h.y*h.y;
            float icon = 1.0-smoothstep(-.002,.006,val);
            float edge = .21 * exp(-abs(val) * 34.0) * exp(-r * 4.4);
            float center = .58 + .42 * cos(p.y * 9.0);
            color = mix(color, vec3(1.70,.72,1.07) * center, icon * .80);
            color += vec3(.98,.22,.52) * edge;
            float mistBottom = .15 * exp(-uv.y * 8.0) * (.9 + .1 * sin(uv.x * 21.0 + time));
            color += mistBottom * vec3(1.0,.29,.57);
            gl_FragColor=vec4(color,1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }
        `
      });
      mesh(new T.ShapeGeometry(perimeter, 5), portal, 0, 0, -.66, gate, false);
      voussoirs(gate, half, spring, rise, 1.03, 1.45);
      trimArch(gate, half, spring, rise, .04, .83, .076, lead, 60);
      trimArch(gate, half, spring, rise, .27, .82, .045, metal, 60);
      trimArch(gate, half, spring, rise, .95, .79, .083, gateColor, 60);
      for (const side of [-1, 1]) {
        const pillar = x + side * (half + .57);
        plazaColumn(pillar, z, y, spring - .14, 1.18);
        stone(pillar, y + spring - .11, z + .65, 1.29, .21, .22, "#efb7b6");
        for (const offset of [-.37, .37]) {
          pole(pillar + offset, y + 2.64, z + .72, .082, 3.85, "#eeb9b7");
          pole(pillar + offset, y + 1.06, z + .72, .124, .15, "#a36576");
        }
        const tower = x + side * 5.77;
        plazaColumn(tower, z - .96, .67, 7.89, 1.78);
        pole(tower, 8.97, z - .96, .88, .30, "#e9abb6");
        const spire = mesh(new T.ConeGeometry(.88, 2.26, 8), marbleDark, tower, 10.11, z - .96);
        spire.rotation.y = Math.PI / 8;
        mesh(new T.SphereGeometry(.17, 10, 8), metal, tower, 11.38, z - .96);
        stone(x + side * 4.71, .71, z, 2.67, .47, 3.1, "#d498a7");
        for (let i = 0; i < 4; i++) {
          stone(x + side * (5.29 + i * .52), 3.55 + i * .21, z - .18,
            .94, .51, 1.54, pick(stoneColors));
        }
        addBanner(tower, 7.2, z + .03, 1.52, 3.61, side);
      }
      for (let i = 0; i < 4; i++) {
        const stairZ = z + 2.47 - i * .55;
        stone(0, .29 + i * .17, stairZ, 9.25 - i * .14, .26 + i * .31, .76,
          ["#c0808d", "#e5adb1", "#be778e", "#e0a2a9"][i]);
      }
      stone(0, .55, z, 8.87, .64, 3.14, "#c5899b");
      const medal = mesh(carvingGeometry, metal, 0, y + spring + rise + .76, z + .94);
      medal.scale.set(.58, .58, .36);
      sprite(0, y + 4.55, z - .17, 7.5, "#ff8ac7", .46);
    }

    function bannerTexture() {
      return canvasTexture(256, (ctx, size) => {
        ctx.scale(size / 128, size / 128);
        ctx.beginPath();
        ctx.moveTo(4, 0);
        ctx.lineTo(124, 0);
        ctx.lineTo(124, 112);
        ctx.lineTo(64, 125);
        ctx.lineTo(4, 112);
        ctx.closePath();
        const velvet = ctx.createLinearGradient(5, 6, 113, 110);
        velvet.addColorStop(0, "#e190a3");
        velvet.addColorStop(.50, "#a85072");
        velvet.addColorStop(1, "#7a304e");
        ctx.fillStyle = velvet;
        ctx.fill();
        ctx.save();
        ctx.clip();
        for (let x = 0; x < 128; x += 2) {
          ctx.strokeStyle = x % 6 === 0 ? "#ffe8df15" : "#60263d16";
          ctx.beginPath();
          ctx.moveTo(x, 0);
          ctx.bezierCurveTo(x - 7, 26, x + 9, 69, x + 1, 128);
          ctx.stroke();
        }
        ctx.strokeStyle = "#f2bb9a";
        ctx.lineWidth = 2;
        for (const inset of [9, 15]) {
          ctx.beginPath();
          ctx.moveTo(inset, 4);
          ctx.lineTo(inset, 108 - inset * .12);
          ctx.lineTo(64, 119 - inset * .23);
          ctx.lineTo(128 - inset, 108 - inset * .12);
          ctx.lineTo(128 - inset, 4);
          ctx.stroke();
        }
        ctx.translate(64, 53);
        ctx.scale(26, -26);
        ctx.beginPath();
        ctx.moveTo(0, -.80);
        ctx.bezierCurveTo(-.18, -.63, -1.07, -.06, -.99, .40);
        ctx.bezierCurveTo(-.95, .89, -.36, 1.05, 0, .59);
        ctx.bezierCurveTo(.36, 1.05, .95, .89, .99, .40);
        ctx.bezierCurveTo(1.07, -.06, .18, -.63, 0, -.80);
        ctx.fillStyle = "#ffc4ae";
        ctx.fill();
        ctx.restore();
      });
    }

    let bannerMaterial = null;
    function addBanner(x, y, z, width, height, phase) {
      bannerMaterial ??= new T.MeshStandardMaterial({
        map: bannerTexture(), side: T.DoubleSide, alphaTest: .37, roughness: .88
      });
      const geom = new T.PlaneGeometry(width, height, 10, 13);
      const banner = mesh(geom, bannerMaterial, x, y - height * .5, z, scene, false);
      banners.push({ banner, phase, height });
      instance(cylinder, metal, x, y + .014, z + .055, .052, width + .26, .052, 0, null, 0, Math.PI / 2);
      for (const end of [-1, 1]) {
        mesh(new T.SphereGeometry(.075, 8, 6), metal, x + end * (width * .5 + .15), y + .014, z + .055, scene, false);
      }
    }

    function ruin(x, z, yaw, width, spring, height, side) {
      const group = new T.Group();
      group.rotation.y = yaw;
      const floor = Math.hypot(x, z) < 16.7 ? .22 : terrainHeight(x, z) + .08;
      group.position.set(x, floor + .09, z);
      scene.add(group);
      const toWorld = (dx, dz) => [x + Math.cos(yaw) * dx + Math.sin(yaw) * dz, z - Math.sin(yaw) * dx + Math.cos(yaw) * dz];
      for (const d of [-1, 1]) {
        const [sx, sz] = toWorld((width + .31) * d, 0);
        plazaColumn(sx, sz, floor, spring + (d === side ? -.13 : -.37), .75, d !== side, yaw);
      }
      voussoirs(group, width, spring, height, .63, .83, (d, i) => d === side ? i > 6 : i > 1);
      for (let step = 0; step < 3; step++) {
        const [bx, bz] = toWorld(-width + step * width, .09);
        stone(bx, floor + .07 + step * .013, bz, width * 1.02, .22, 1.47, "#b6738d", yaw + between(-.06, .06));
      }
    }

    function brazier(x, z, height, base = .24, tint = "#ff9ac2") {
      stone(x, base + .13, z, .83, .24, .80, "#a46278");
      pole(x, base + height * .43, z, .14, height * .76, "#da9a9e");
      pole(x, base + height * .69, z, .21, .14, "#f0aa93");
      const bowl = mesh(new T.CylinderGeometry(.48, .25, .23, 14), metal, x, base + height * .83, z);
      bowl.rotation.y = Math.PI / 14;
      const flame = mesh(new T.SphereGeometry(1, 10, 10), pinkLight, x, base + height * .94 + .25, z, scene, false);
      const core = mesh(new T.SphereGeometry(1, 9, 7), warmLight, x, base + height * .94 + .17, z, scene, false);
      const halo = sprite(x, base + height * .94 + .37, z, 2.33, tint, .63);
      flames.push({ flame, core, halo, phase: random() * 27, y: flame.position.y });
    }

    function ruins() {
      gateway();
      ruin(-10.8, -10.35, .20, 2.33, 3.94, 2.7, 1);
      ruin(10.15, -11.3, -.23, 2.12, 3.73, 2.58, -1);
      ruin(-17.82, -15.83, .38, 2.10, 3.73, 2.73, -1);
      ruin(16.85, -17.37, -.33, 2.21, 3.2, 2.43, 1);
      for (const sign of [-1, 1]) {
        for (let i = 0; i < 7; i++) {
          const x = sign * (12.7 + Math.sin(i * .29) * 2.44);
          const z = -7.0 + i * 2.92;
          const wallY = .18;
          for (let layer = 0; layer < (i < 4 ? 2 : i % 2 + 1); layer++) {
            stone(x, wallY + .36 + layer * .58, z, .75, .56, 2.72,
              pick(stoneColors), sign * between(-.10, .15), between(-.035, .035));
          }
          if (i % 2 === 0) {
            plazaColumn(x, z + .4, .19, i > 3 ? 1.76 : 2.7, .66, i === 2);
            if (i === 0 || i === 6) {
              const marker = mesh(carvingGeometry, metal, x, i === 0 ? 3.3 : 2.4, z + .4);
              marker.scale.setScalar(i === 0 ? .39 : .29);
              marker.rotation.y = sign * -.20;
            }
          }
        }
        for (let block = 0; block < 17; block++) {
          const x = sign * between(9.8, 16.9), z = between(-7.8, 9.7);
          stone(x, Math.hypot(x, z) > 17.05 ? terrainHeight(x, z) + .47 : between(.19, .49), z,
            between(.27, 1.24), between(.19, .87), between(.29, 1.16), pick(stoneColors), between(0, TAU), between(-.28, .28));
        }
        for (const [dx, z, h] of [[3.6, -7.75, 2.12], [8.9, -8.5, 1.59], [15.1, 6.9, 1.85], [9.4, 12.1, 1.40], [5.7, 16.05, 1.51]]) {
          brazier(sign * dx, z, h);
        }
      }
    }

    const canopy = new T.IcosahedronGeometry(1, 2);
    const rock = new T.IcosahedronGeometry(1, 0);
    const petalShape = new T.Shape();
    petalShape.moveTo(0, -.52);
    petalShape.bezierCurveTo(-.34, -.23, -.56, .29, -.20, .55);
    petalShape.quadraticCurveTo(0, .65, .12, .47);
    petalShape.quadraticCurveTo(.36, .61, .43, .32);
    petalShape.quadraticCurveTo(.45, -.16, 0, -.52);
    const petal = new T.ShapeGeometry(petalShape, 4);
    const petalMaterial = new T.MeshStandardMaterial({ side: T.DoubleSide, roughness: .78, emissive: "#c94880", emissiveIntensity: .16 });
    const petalColors = ["#fc7ca5", "#ffc7cf", "#f389b1", "#ffb0cb", "#ffdef2", "#db5494"];
    const foliage = ["#8d2852", "#b43666", "#cf5080", "#f17ca6", "#f6a0b2", "#db5d8a", "#ffc0bd"];
    const up = new T.Vector3(0, 1, 0);

    function twig(start, end, radius, tint) {
      const middle = start.clone().lerp(end, .5);
      const direction = end.clone().sub(start).normalize();
      const rotation = new T.Euler().setFromQuaternion(new T.Quaternion().setFromUnitVectors(up, direction));
      instance(cylinder, ceramic, middle.x, middle.y, middle.z, radius, start.distanceTo(end), radius,
        rotation.y, tint, rotation.x, rotation.z, true);
    }

    function blossomTree(x, z, s) {
      const floor = Math.hypot(x, z) < 16.8 ? .20 : terrainHeight(x, z);
      const base = new T.Vector3(x, floor, z);
      const trunk = base.clone().add(new T.Vector3(-.21 * s, 2.54 * s, .29 * s));
      const top = trunk.clone().add(new T.Vector3(.75 * s, 2.53 * s, -.26 * s));
      twig(base, trunk, .40 * s, "#6c3b5b");
      twig(trunk, top, .29 * s, "#79465f");
      for (let i = 0; i < 7; i++) {
        const a = TAU * i / 7 + between(-.25, .25);
        const tip = top.clone().add(new T.Vector3(Math.cos(a) * s * between(1.8, 3.2),
          between(-.16, 1.92) * s, Math.sin(a) * s * between(1.8, 3.30)));
        const start = trunk.clone().lerp(top, between(.05, .83));
        twig(start, tip, s * .155, "#814661");
        const r = between(.93, 1.48) * s;
        instance(canopy, ceramic, tip.x, tip.y + r * .25, tip.z, r * 1.39, r * .81, r * 1.33, a, pick(foliage.slice(1, 5)), 0, 0, true);
        for (let c = 0; c < 13; c++) {
          const azimuth = random() * TAU;
          const d = Math.sqrt(random()) * r * 1.55;
          const k = r * between(.19, .63);
          instance(canopy, ceramic, tip.x + Math.cos(azimuth) * d, tip.y + r * between(-.35, .72),
            tip.z + Math.sin(azimuth) * d, k * 1.26, k * .87, k, azimuth, pick(foliage), 0, 0, false);
        }
      }
    }

    function garden() {
      for (const [x, z, size] of [[-14.6, -4.75, 1.29], [15.4, -4.0, 1.40], [-20, -16, 1.02], [19, -15.5, 1.18],
        [-13.4, -22.8, .96], [13.0, -27.7, 1.12], [-22.7, 6, 1.24], [22.3, 6.3, 1.08], [-5, -31.0, .94]]) {
        blossomTree(x, z, size);
      }
      for (let i = 0; i < (compact ? 235 : 410); i++) {
        const a = random() * TAU;
        const radius = between(12.85, 23.80);
        const x = Math.cos(a) * radius, z = Math.sin(a) * radius;
        if (Math.abs(x) < 3.1 && Math.abs(z) > 9.7) continue;
        const y = radius < 16.67 ? .21 : terrainHeight(x, z);
        const size = between(.05, .26);
        if (i % 2 === 0) {
          const h = between(.10, .39);
          pole(x, y + h * .51, z, .018, h, "#81526b", false);
          const petalSize = size * between(.44, .86);
          for (let pet = 0; pet < 5; pet++) {
            const angle = pet / 5 * TAU;
            instance(petal, petalMaterial, x + Math.cos(angle) * size * .34, y + h, z + Math.sin(angle) * size * .34,
              petalSize, petalSize, petalSize, angle, pick(petalColors), -Math.PI * .34);
          }
        } else {
          instance(rock, ceramic, x, y + size * .16, z, size * 1.8, size * .55, size, a, pick(stoneColors));
        }
      }
      for (let i = 0; i < (compact ? 150 : 260); i++) {
        const a = random() * TAU;
        const r = Math.sqrt(random()) * 16.58;
        const x = Math.sin(a) * r, z = Math.cos(a) * r;
        if (r < 3 || z < -9 && Math.abs(x) < 5) continue;
        const s = between(.065, .17);
        instance(petal, petalMaterial, x, .231, z, s, s, s, random() * TAU, pick(petalColors), -Math.PI / 2);
      }
    }

    function bloomDust() {
      const count = compact ? 182 : 365;
      const drifters = [];
      const petals = new T.InstancedMesh(petal, petalMaterial, count);
      petals.instanceMatrix.setUsage(T.DynamicDrawUsage);
      petals.frustumCulled = false;
      const orbs = new T.BufferGeometry();
      const coords = [];
      const sizes = [];
      for (let i = 0; i < count; i++) {
        const spec = {
          x: between(-29, 29), y: between(.30, 17), z: between(-28, 26),
          angle: random() * TAU, speed: between(.35, 1.2), size: between(.11, .36)
        };
        drifters.push(spec);
        petals.setColorAt(i, new T.Color(pick(petalColors)));
        if (i % 2 === 0) {
          coords.push(spec.x, spec.y, spec.z);
          sizes.push(between(.6, 2.04));
        }
      }
      orbs.setAttribute("position", new T.Float32BufferAttribute(coords, 3));
      orbs.setAttribute("size", new T.Float32BufferAttribute(sizes, 1));
      const orbMaterial = new T.ShaderMaterial({
        uniforms: { time: { value: 0 }, density: { value: Math.min(window.devicePixelRatio || 1, 1.6) } },
        transparent: true, depthWrite: false, blending: T.AdditiveBlending,
        vertexShader: `
          uniform float time, density; attribute float size;
          varying float shimmer;
          void main() {
            vec3 p=position;
            p.x += sin(time*.57 + p.z) * 1.28;
            p.y += cos(time*.46 + p.x) * .52;
            p.z += cos(time*.36 + p.y) * .92;
            vec4 mv=modelViewMatrix*vec4(p,1.);
            gl_Position=projectionMatrix*mv;
            gl_PointSize=clamp(size*181./max(4.,-mv.z),1.,19.)*density;
            shimmer=(.5+.5*sin(time*2.+p.x*.7+p.z))*(1.-smoothstep(15.,75.,-mv.z));
          }
        `,
        fragmentShader: `
          varying float shimmer;
          void main() {
            float r=length(gl_PointCoord-.5);
            float a=(exp(-17.*r*r)-.016)*shimmer*.91;
            gl_FragColor=vec4(1.,.48,.77,a);
          }
        `
      });
      const motes = new T.Points(orbs, orbMaterial);
      motes.frustumCulled = false;
      scene.add(petals, motes);
      return time => {
        orbMaterial.uniforms.time.value = time;
        for (let i = 0; i < count; i++) {
          const p = drifters[i];
          const y = ((p.y - time * p.speed * .64) % 17 + 17) % 17 + .23;
          const x = ((p.x + 29 + time * .54 * p.speed) % 58) - 29;
          dummy.position.set(x + Math.sin(time * 1.35 + p.angle) * .83,
            y, p.z + Math.cos(time * .95 + p.angle) * 1.14);
          dummy.scale.set(p.size, p.size, p.size);
          dummy.rotation.set(p.angle + time * p.speed, p.angle - time * .61, p.angle + time * .53);
          dummy.updateMatrix();
          petals.setMatrixAt(i, dummy.matrix);
        }
        petals.instanceMatrix.needsUpdate = true;
      };
    }

    createSky(scene);
    ground();
    pavedCourt();
    ruins();
    garden();
    for (const batch of batches.values()) {
      const instanced = new T.InstancedMesh(batch.geometry, batch.material, batch.transforms.length);
      batch.transforms.forEach((matrix, i) => {
        instanced.setMatrixAt(i, matrix);
        instanced.setColorAt(i, batch.colors[i]);
      });
      instanced.castShadow = batch.cast;
      instanced.receiveShadow = true;
      scene.add(instanced);
    }
    const dust = bloomDust();

    return {
      update(time) {
        portalUniforms.time.value = time;
        dust(time);
        for (const { banner, height, phase } of banners) {
          const geom = banner.geometry;
          const pos = geom.attributes.position;
          for (let i = 0; i < pos.count; i++) {
            const v = .5 - pos.getY(i) / height;
            const ripple = Math.sin(time * 2.4 + pos.getX(i) * 3 - v * 5 + phase);
            pos.setZ(i, .045 + ripple * .21 * v * v);
          }
          pos.needsUpdate = true;
          geom.computeVertexNormals();
        }
        for (const { flame, core, halo, phase, y } of flames) {
          const flicker = Math.sin(time * 6.4 + phase) * .063 + Math.sin(time * 11 + phase) * .041;
          flame.scale.set(.132 + flicker * .29, .32 + flicker, .13 + flicker * .27);
          flame.rotation.z = Math.sin(phase + time * 2.8) * .17;
          flame.position.y = y + flicker * .89;
          core.scale.set(.069, .16 + flicker * .5, .067);
          halo.material.opacity = .62 + flicker * 1.30;
        }
      }
    };
  }

  globalThis.LelliniArenaWorld = { createWorld };
})();
