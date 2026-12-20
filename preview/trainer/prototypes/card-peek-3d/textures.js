(() => {
  'use strict';

  // Draw in the card's physical 5:7 aspect ratio. Power-of-two storage keeps
  // the fine engraving mipmapped on WebGL 1 as well as WebGL 2.
  const width = 500;
  const height = 700;
  const paper = '#f4eddb';
  const ink = '#202426';
  const red = '#a42936';
  const wine = '#853b3b';
  const cream = '#f3dfb7';
  const redSuit = type => type === 'diamond' || type === 'heart';

  function canvas(w, h) {
    const image = document.createElement('canvas');
    image.width = w;
    image.height = h;
    return image;
  }

  function rng(seed) {
    return () => {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
  }

  function surface(pixelWidth, stock, paint, pixelHeight = 1024) {
    const image = canvas(pixelWidth, pixelHeight);
    const ctx = image.getContext('2d');
    ctx.scale(image.width / width, image.height / height);
    ctx.fillStyle = stock;
    ctx.fillRect(0, 0, width, height);
    paint(ctx);
    return image;
  }

  function path(ctx, data, fill, stroke, lineWidth = 2) {
    const shape = new Path2D(data);
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill(shape);
    }
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lineWidth;
      ctx.stroke(shape);
    }
  }

  function suit(ctx, type, x, y, size, inverted = false) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(size / 100, size / 100);
    if (inverted) ctx.rotate(Math.PI);
    if (type === 'diamond') {
      path(ctx, 'M0 -55 Q18 -21 44 0 Q18 22 0 55 Q-18 22 -44 0 Q-18 -21 0 -55Z', red);
    } else if (type === 'club') {
      path(ctx, 'M-5 12 C-23 40 -50 27 -50 5 C-50 -17 -24 -23 -11 -9 C-33 -33 -18 -53 0 -53 C20 -53 33 -33 11 -9 C25 -23 50 -17 50 5 C50 28 23 40 5 12 Q6 33 20 44 L20 49 L-20 49 L-20 44 Q-6 32 -5 12Z', ink);
    } else if (type === 'heart') {
      path(ctx, 'M0 51 C-10 38 -48 15 -48 -12 C-48 -45 -13 -56 0 -30 C13 -56 48 -45 48 -12 C48 15 10 38 0 51Z', red);
    } else if (type === 'spade') {
      path(ctx, 'M0 -53 C12 -30 50 -12 50 12 C50 35 23 44 5 24 Q8 38 20 45 L20 50 L-20 50 L-20 45 Q-8 38 -5 24 C-23 44 -50 35 -50 12 C-50 -12 -12 -30 0 -53Z', ink);
    } else throw new RangeError('基础皮肤缺少花色 ' + type);
    ctx.restore();
  }

  function indices(ctx, {rank, suit: type}, scale = 1) {
    ctx.save();
    for (let i = 0; i < 2; i++) {
      ctx.save();
      ctx.scale(scale, scale);
      ctx.fillStyle = redSuit(type) ? red : ink;
      ctx.textAlign = 'center';
      const x = rank.length > 1 ? 46 : 39;
      ctx.font = 'bold ' + (rank.length > 1 ? 66 : 78) + 'px Georgia, "Times New Roman", serif';
      ctx.fillText(rank, x, 72);
      suit(ctx, type, x, 111, 38);
      ctx.restore();
      ctx.translate(width, height);
      ctx.rotate(Math.PI);
    }
    ctx.restore();
  }

  const pips = {
    2: [[1,0],[1,6]],
    3: [[1,0],[1,3],[1,6]],
    4: [[0,0],[0,6],[2,0],[2,6]],
    5: [[0,0],[0,6],[2,0],[2,6],[1,3]],
    6: [[0,0],[0,3],[0,6],[2,0],[2,3],[2,6]],
    7: [[0,0],[0,3],[0,6],[2,0],[2,3],[2,6],[1,1.5]],
    8: [[0,0],[0,3],[0,6],[2,0],[2,3],[2,6],[1,1.5],[1,4.5]],
    9: [[0,0],[0,2],[0,4],[0,6],[2,0],[2,2],[2,4],[2,6],[1,3]],
    10: [[0,0],[0,2],[0,4],[0,6],[2,0],[2,2],[2,4],[2,6],[1,1],[1,5]]
  };

  function faceArtwork(ctx, face) {
    if (face.key === '9c') {
      for (const x of [156, 344]) {
        [121, 273, 427, 579].forEach((y, i) => suit(ctx, 'club', x, y, 69, i > 1));
      }
      suit(ctx, 'club', 250, 350, 69);
    } else if (face.rank === 'A') {
      suit(ctx, face.suit, width / 2, height / 2, 144);
    } else if (Object.hasOwn(pips, face.rank)) {
      for (const [col,row] of pips[face.rank]) {
        suit(ctx, face.suit, 156 + 94*col, 121 + 458*row/6, 69, row > 3);
      }
    } else {
      // Reversible typographic court cards belong to the same printed set.
      ctx.strokeStyle = redSuit(face.suit) ? red : ink;
      ctx.lineWidth = 3;
      ctx.strokeRect(105, 117, 290, 466);
      ctx.strokeRect(116, 128, 268, 444);
      ctx.fillStyle = ctx.strokeStyle;
      ctx.textAlign = 'center';
      ctx.font = 'bold 126px Georgia, "Times New Roman", serif';
      for (let end = 0; end < 2; end++) {
        ctx.fillText(face.rank, 250, 259);
        suit(ctx, face.suit, 250, 307, 56);
        ctx.translate(width, height);
        ctx.rotate(Math.PI);
      }
    }
  }

  function closeupIndices(ctx, {rank, suit: type}) {
    ctx.save();
    const x = width / 2;
    ctx.textAlign = 'center';
    ctx.font = 'bold 340px Georgia, "Times New Roman", serif';
    ctx.fillStyle = redSuit(type) ? red : ink;
    const {actualBoundingBoxAscent, actualBoundingBoxDescent} = ctx.measureText(rank);
    const baseline = height * .275 + (actualBoundingBoxAscent - actualBoundingBoxDescent) / 2;
    ctx.fillText(rank, x, baseline, width * .82);
    suit(ctx, type, x, height * .71, width * .55);
    ctx.restore();
  }

  function rosette(ctx, x, y, radius, petals, amplitude, phases, color) {
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.4;
    for (let wave = 0; wave < phases; wave++) {
      ctx.beginPath();
      const steps = 480;
      for (let j = 0; j <= steps; j++) {
        const a = j * Math.PI * 2 / steps;
        const r = radius + amplitude * Math.cos(petals * a + wave * Math.PI * 2 / phases);
        const px = x + Math.cos(a) * r;
        const py = y + Math.sin(a) * r;
        if (j === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
  }

  function back(ctx) {
    ctx.fillStyle = wine;
    ctx.fillRect(18, 18, width - 36, height - 36);
    ctx.save();
    ctx.beginPath();
    ctx.rect(32, 32, width - 64, height - 64);
    ctx.clip();
    const step = 36;
    ctx.strokeStyle = '#d2a58e';
    ctx.lineWidth = 1.15;
    for (let row = -20; row <= 20; row++) {
      for (let col = -8; col <= 8; col++) {
        const x = width / 2 + col * step + (row % 2) * step / 2;
        const y = height / 2 + row * step / 2;
        for (const direction of [-1, 1]) {
          ctx.beginPath();
          ctx.moveTo(x - step / 2, y);
          ctx.quadraticCurveTo(x, y + direction * step * .56, x + step / 2, y);
          ctx.stroke();
        }
      }
    }
    // Interlace the leaf shapes with a perpendicular strand.
    const pattern = canvas(72, 72);
    const tile = pattern.getContext('2d');
    tile.strokeStyle = '#c89983';
    tile.lineWidth = 1.4;
    for (let y = 0; y <= 72; y += 36) {
      for (let x = 0; x <= 72; x += 36) {
        tile.beginPath();
        tile.moveTo(x, y - 18);
        tile.quadraticCurveTo(x + 11, y, x, y + 18);
        tile.quadraticCurveTo(x - 11, y, x, y - 18);
        tile.stroke();
      }
    }
    ctx.fillStyle = ctx.createPattern(pattern, 'repeat');
    ctx.fillRect(32, 32, width - 64, height - 64);
    ctx.save();
    for (let end = 0; end < 2; end++) {
      ctx.fillStyle = wine;
      ctx.beginPath();
      ctx.arc(250, 139, 58, 0, 2 * Math.PI);
      ctx.fill();
      rosette(ctx, 250, 139, 48, 9, 9, 4, cream);
      rosette(ctx, 250, 139, 24, 5, 10, 3, cream);
      ctx.translate(width, height);
      ctx.rotate(Math.PI);
    }
    ctx.restore();
    ctx.fillStyle = wine;
    ctx.beginPath();
    ctx.arc(250, 350, 95, 0, 2 * Math.PI);
    ctx.fill();
    rosette(ctx, 250, 350, 77, 16, 15, 6, cream);
    rosette(ctx, 250, 350, 46, 8, 13, 4, cream);
    rosette(ctx, 250, 350, 20, 4, 9, 3, cream);
    ctx.restore();
    for (const [inset, thickness] of [[21, 1.5], [27, 2.5], [34, 1.4]]) {
      ctx.strokeStyle = cream;
      ctx.lineWidth = thickness;
      ctx.strokeRect(inset, inset, width - inset * 2, height - inset * 2);
    }
  }

  // Two inks and a gilded spade, shared with the trainer's SVG fallback.
  function clubBack(ctx) {
    ctx.fillStyle = '#bf3527';
    ctx.fillRect(20, 20, 460, 660);
    ctx.save();
    ctx.beginPath();
    ctx.rect(35, 35, 430, 630);
    ctx.clip();
    ctx.strokeStyle = '#faad74';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let x = -700; x < 1200; x += 54) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x + 700, 700);
      ctx.moveTo(x, 0);
      ctx.lineTo(x - 700, 700);
    }
    ctx.stroke();
    ctx.restore();
    ctx.strokeStyle = '#ffd59a';
    ctx.lineWidth = 5;
    ctx.strokeRect(35, 35, 430, 630);
    const foil = '#f2c37a';
    ctx.fillStyle = foil;
    ctx.beginPath();
    ctx.arc(250, 350, 150, 0, 2 * Math.PI);
    ctx.fill();
    ctx.stroke();
    path(ctx, 'M250 215C295 280 369 307 369 375C369 437 302 459 263 411Q264 448 296 475H204Q236 448 237 411C198 459 131 437 131 375C131 307 205 280 250 215Z', '#122422');
    path(ctx, 'M166 333Q215 338 234 368Q185 361 166 333M334 333Q285 338 266 368Q315 361 334 333M232 382H268L250 395Z', foil);
    for (let i = 0; i < 2; i++) {
      path(ctx, 'M250 58L266 113L300 128L266 143L250 198L234 143L200 128L234 113Z', foil);
      ctx.translate(width, height);
      ctx.rotate(Math.PI);
    }
  }

  function felt() {
    const image = canvas(256, 256);
    const ctx = image.getContext('2d');
    const texture = ctx.createImageData(image.width, image.height);
    const next = rng(37);
    for (let y = 0; y < image.height; y++) {
      for (let x = 0; x < image.width; x++) {
        const offset = (y * image.width + x) * 4;
        const weave = Math.sin((x + y * 2) * Math.PI / 4) * 2;
        const lint = (next() + next() + next() - 1.5) * 13 + weave;
        texture.data[offset] = 28 + lint * .62;
        texture.data[offset + 1] = 70 + lint;
        texture.data[offset + 2] = 57 + lint * .91;
        texture.data[offset + 3] = 255;
      }
    }
    ctx.putImageData(texture, 0, 0);
    return image;
  }

  const classic = Object.freeze({paper, drawBack: back, drawFace: faceArtwork, drawIndices: indices});
  const trainer = Object.freeze({
    ...classic, drawBack: clubBack,
    drawFace(ctx, face) {
      ctx.translate(width * .1, height * .1);
      ctx.scale(.8, .8);
      faceArtwork(ctx, face);
    },
    drawIndices: (ctx, face) => indices(ctx, face, 1.25)
  });
  const closeup = Object.freeze({drawBack: clubBack, drawFace() {}, drawIndices: closeupIndices});
  const backs = new Map();

  function createFaceImage(face, {width = 1024, height = 1024, skin = classic} = {}) {
    return surface(width, skin.paper, ctx => {
      // Isolate the illustration's transforms and clipping from the corner print.
      ctx.save();
      skin.drawFace(ctx, face);
      ctx.restore();
      skin.drawIndices(ctx, face);
    }, height);
  }

  function createArtwork(cards, overrides = classic) {
    const skin = {...classic, ...overrides};
    // Face-only skin changes can reuse the same source. Each renderer uploads its own texture.
    const cacheable = skin.paper === paper && [back, clubBack].includes(skin.drawBack);
    const backImage = cacheable && backs.get(skin.drawBack) || surface(512, skin.paper, skin.drawBack);
    if (cacheable) backs.set(skin.drawBack, backImage);
    const faces = new Map();
    for (const {face} of cards) {
      if (faces.has(face.key)) continue;
      faces.set(face.key, createFaceImage(face, {skin}));
    }
    return {back: backImage, faces};
  }

  window.PeekTextures = Object.freeze({classic, trainer, closeup, createArtwork, createFaceImage, felt});
})();
