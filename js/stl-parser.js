/**
 * Parser de arquivos STL (binário e ASCII), sem dependências.
 *
 * Retorna dados "crus" (Float32Array) para que o chamador monte a geometria
 * como quiser. Suporta a extensão de cor VisCAM/SolidView usada quando o
 * cabeçalho de 80 bytes contém a string "COLOR=".
 */

const HEADER_BYTES = 80;
const TRIANGLE_BYTES = 50;

/**
 * @param {ArrayBuffer} buffer conteúdo bruto do arquivo
 * @returns {{positions: Float32Array, normals: Float32Array, colors: Float32Array|null,
 *            triangles: number, format: 'binary'|'ascii', header: string}}
 */
export function parseSTL(buffer) {
  if (!(buffer instanceof ArrayBuffer)) {
    throw new TypeError('parseSTL espera um ArrayBuffer');
  }
  if (buffer.byteLength === 0) {
    throw new Error('Arquivo vazio.');
  }
  return isBinarySTL(buffer) ? parseBinary(buffer) : parseASCII(decodeText(buffer));
}

/**
 * Heurística de detecção. O tamanho exato é a pista confiável; o texto "solid"
 * no início não serve sozinho porque muitos exportadores gravam isso no
 * cabeçalho de arquivos binários.
 */
function isBinarySTL(buffer) {
  if (buffer.byteLength < HEADER_BYTES + 4) return false;

  const view = new DataView(buffer);
  const declared = view.getUint32(HEADER_BYTES, true);
  if (HEADER_BYTES + 4 + declared * TRIANGLE_BYTES === buffer.byteLength) return true;

  // Sem casar o tamanho: só é ASCII se realmente parecer ASCII.
  const probe = decodeText(buffer.slice(0, Math.min(buffer.byteLength, 2048))).toLowerCase();
  return !(probe.trimStart().startsWith('solid') && probe.includes('facet'));
}

function decodeText(buffer) {
  return new TextDecoder('utf-8', { fatal: false }).decode(new Uint8Array(buffer));
}

function parseBinary(buffer) {
  const view = new DataView(buffer);
  const triangles = view.getUint32(HEADER_BYTES, true);

  const available = Math.floor((buffer.byteLength - HEADER_BYTES - 4) / TRIANGLE_BYTES);
  if (triangles > available) {
    throw new Error(
      `STL binário truncado: o cabeçalho declara ${triangles} triângulos, ` +
      `mas o arquivo comporta apenas ${available}.`
    );
  }
  if (triangles === 0) throw new Error('STL binário sem nenhum triângulo.');

  const headerBytes = new Uint8Array(buffer, 0, HEADER_BYTES);
  const header = new TextDecoder('utf-8', { fatal: false }).decode(headerBytes).replace(/\0+$/, '');
  const palette = readColorExtension(headerBytes);

  const positions = new Float32Array(triangles * 9);
  const normals = new Float32Array(triangles * 9);
  const colors = palette ? new Float32Array(triangles * 9) : null;

  for (let i = 0; i < triangles; i++) {
    const start = HEADER_BYTES + 4 + i * TRIANGLE_BYTES;

    const nx = view.getFloat32(start, true);
    const ny = view.getFloat32(start + 4, true);
    const nz = view.getFloat32(start + 8, true);

    let r = 0, g = 0, b = 0;
    if (palette) {
      const packed = view.getUint16(start + 48, true);
      if ((packed & 0x8000) === 0) {
        // Bit 15 zerado: a face carrega cor própria em 5-5-5.
        r = (packed & 0x1f) / 31;
        g = ((packed >> 5) & 0x1f) / 31;
        b = ((packed >> 10) & 0x1f) / 31;
      } else {
        r = palette.r; g = palette.g; b = palette.b;
      }
    }

    for (let v = 0; v < 3; v++) {
      const vertex = start + 12 + v * 12;
      const o = i * 9 + v * 3;

      positions[o] = view.getFloat32(vertex, true);
      positions[o + 1] = view.getFloat32(vertex + 4, true);
      positions[o + 2] = view.getFloat32(vertex + 8, true);

      normals[o] = nx;
      normals[o + 1] = ny;
      normals[o + 2] = nz;

      if (colors) {
        colors[o] = r;
        colors[o + 1] = g;
        colors[o + 2] = b;
      }
    }
  }

  return { positions, normals, colors, triangles, format: 'binary', header };
}

/** Procura "COLOR=rgba" no cabeçalho de 80 bytes (convenção VisCAM/SolidView). */
function readColorExtension(headerBytes) {
  const tag = 'COLOR=';
  for (let i = 0; i < headerBytes.length - (tag.length + 3); i++) {
    let match = true;
    for (let c = 0; c < tag.length; c++) {
      if (headerBytes[i + c] !== tag.charCodeAt(c)) { match = false; break; }
    }
    if (match) {
      const o = i + tag.length;
      return {
        r: headerBytes[o] / 255,
        g: headerBytes[o + 1] / 255,
        b: headerBytes[o + 2] / 255,
      };
    }
  }
  return null;
}

function parseASCII(text) {
  const float = /[\s]+([+-]?(?:\d*)(?:\.\d*)?(?:[eE][+-]?\d+)?)/.source;
  const facetRe = /facet([\s\S]*?)endfacet/g;
  const vertexRe = new RegExp('vertex' + float + float + float, 'g');
  const normalRe = new RegExp('normal' + float + float + float, 'g');

  const positions = [];
  const normals = [];
  let triangles = 0;
  let facet;

  while ((facet = facetRe.exec(text)) !== null) {
    const body = facet[0];

    let nx = 0, ny = 0, nz = 0;
    normalRe.lastIndex = 0;
    const normal = normalRe.exec(body);
    if (normal) {
      nx = parseFloat(normal[1]);
      ny = parseFloat(normal[2]);
      nz = parseFloat(normal[3]);
    }

    vertexRe.lastIndex = 0;
    let vertexCount = 0;
    let vertex;
    while ((vertex = vertexRe.exec(body)) !== null) {
      positions.push(parseFloat(vertex[1]), parseFloat(vertex[2]), parseFloat(vertex[3]));
      normals.push(nx, ny, nz);
      vertexCount++;
    }

    if (vertexCount !== 3) {
      throw new Error(`Face com ${vertexCount} vértices no triângulo ${triangles + 1}: STL inválido.`);
    }
    triangles++;
  }

  if (triangles === 0) {
    throw new Error('Nenhuma face encontrada. O arquivo não parece ser um STL válido.');
  }

  const name = /solid\s+([^\r\n]*)/.exec(text);
  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    colors: null,
    triangles,
    format: 'ascii',
    header: name ? name[1].trim() : '',
  };
}

/**
 * Volume (tetraedros com sinal) e área de superfície da malha.
 * O volume só é fisicamente significativo se a malha for fechada e orientada.
 */
export function computeStats(positions) {
  let volume = 0;
  let area = 0;

  for (let i = 0; i < positions.length; i += 9) {
    const ax = positions[i],     ay = positions[i + 1], az = positions[i + 2];
    const bx = positions[i + 3], by = positions[i + 4], bz = positions[i + 5];
    const cx = positions[i + 6], cy = positions[i + 7], cz = positions[i + 8];

    // cross(b - a, c - a)
    const ux = bx - ax, uy = by - ay, uz = bz - az;
    const vx = cx - ax, vy = cy - ay, vz = cz - az;
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;

    area += 0.5 * Math.hypot(nx, ny, nz);
    volume += (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6;
  }

  return { volume: Math.abs(volume), area };
}
