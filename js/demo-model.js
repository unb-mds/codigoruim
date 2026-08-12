/**
 * Gera um STL binário em memória para que a página tenha algo na tela na
 * primeira visita, sem precisar versionar um arquivo de exemplo no repositório.
 *
 * O modelo passa pelo mesmo caminho de código de um arquivo aberto pelo
 * usuário (parser incluído), então também serve de teste de fumaça.
 */
import * as THREE from 'three';

/** @returns {ArrayBuffer} um STL binário de um nó toroidal com ~50 mm de raio. */
export function buildDemoSTL() {
  const geometry = new THREE.TorusKnotGeometry(30, 9, 180, 32).toNonIndexed();
  geometry.rotateX(Math.PI / 2); // deixa o modelo em Z-up, como um STL de CAD
  return geometryToBinarySTL(geometry);
}

/** Serializa uma BufferGeometry não indexada no formato STL binário. */
export function geometryToBinarySTL(geometry) {
  const position = geometry.getAttribute('position');
  const triangles = position.count / 3;

  const buffer = new ArrayBuffer(80 + 4 + triangles * 50);
  const view = new DataView(buffer);

  const header = 'Gerado por Visualizador STL WebGL';
  for (let i = 0; i < header.length; i++) view.setUint8(i, header.charCodeAt(i));
  view.setUint32(80, triangles, true);

  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();

  for (let t = 0; t < triangles; t++) {
    a.fromBufferAttribute(position, t * 3);
    b.fromBufferAttribute(position, t * 3 + 1);
    c.fromBufferAttribute(position, t * 3 + 2);

    normal.copy(ab.subVectors(b, a)).cross(ac.subVectors(c, a)).normalize();

    let offset = 84 + t * 50;
    view.setFloat32(offset, normal.x, true);
    view.setFloat32(offset + 4, normal.y, true);
    view.setFloat32(offset + 8, normal.z, true);
    offset += 12;

    for (const v of [a, b, c]) {
      view.setFloat32(offset, v.x, true);
      view.setFloat32(offset + 4, v.y, true);
      view.setFloat32(offset + 8, v.z, true);
      offset += 12;
    }

    view.setUint16(offset, 0, true); // attribute byte count
  }

  geometry.dispose();
  return buffer;
}
