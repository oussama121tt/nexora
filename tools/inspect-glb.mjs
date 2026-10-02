#!/usr/bin/env node
/**
 * GLB Inspector for realistic model evaluation
 * Outputs: meshes, triangles, materials, textures, skeleton, morph targets, bbox
 */

import fs from 'fs';

const ARKIT_MORPHS = [
  'browDownLeft', 'browDownRight', 'browInnerUp', 'browOuterUpLeft', 'browOuterUpRight',
  'cheekPuff', 'cheekSquintLeft', 'cheekSquintRight',
  'eyeBlinkLeft', 'eyeBlinkRight',
  'eyeLookDownLeft', 'eyeLookDownRight', 'eyeLookInLeft', 'eyeLookInRight',
  'eyeLookOutLeft', 'eyeLookOutRight', 'eyeLookUpLeft', 'eyeLookUpRight',
  'eyeSquintLeft', 'eyeSquintRight', 'eyeWideLeft', 'eyeWideRight',
  'jawForward', 'jawLeft', 'jawOpen', 'jawRight',
  'mouthClose', 'mouthDimpleLeft', 'mouthDimpleRight',
  'mouthFrownLeft', 'mouthFrownRight', 'mouthFunnel', 'mouthLeft',
  'mouthLowerDownLeft', 'mouthLowerDownRight', 'mouthPressLeft', 'mouthPressRight',
  'mouthPucker', 'mouthRight', 'mouthRollLower', 'mouthRollUpper',
  'mouthShrugLower', 'mouthShrugUpper', 'mouthSmileLeft', 'mouthSmileRight',
  'mouthStretchLeft', 'mouthStretchRight', 'mouthUpperUpLeft', 'mouthUpperUpRight',
  'noseSneerLeft', 'noseSneerRight', 'tongueOut'
];

const VISEMES = [
  'viseme_sil', 'viseme_PP', 'viseme_FF', 'viseme_TH', 'viseme_DD',
  'viseme_kk', 'viseme_CH', 'viseme_SS', 'viseme_nn', 'viseme_RR',
  'viseme_aa', 'viseme_E', 'viseme_I', 'viseme_O', 'viseme_U'
];

const MIXAMO_BONES = [
  'mixamorig:Hips', 'mixamorig:Spine', 'mixamorig:Spine1', 'mixamorig:Spine2',
  'mixamorig:Neck', 'mixamorig:Head',
  'mixamorig:LeftShoulder', 'mixamorig:RightShoulder',
  'mixamorig:LeftArm', 'mixamorig:RightArm',
  'mixamorig:LeftForeArm', 'mixamorig:RightForeArm',
  'mixamorig:LeftHand', 'mixamorig:RightHand',
  'mixamorig:LeftUpLeg', 'mixamorig:RightUpLeg',
  'mixamorig:LeftLeg', 'mixamorig:RightLeg',
  'mixamorig:LeftFoot', 'mixamorig:RightFoot',
];

function readGLB(filepath) {
  const buf = fs.readFileSync(filepath);
  const magic = buf.subarray(0, 4).toString();
  if (magic !== 'gltf' && magic !== 'glTF') throw new Error(`Not a GLB: ${magic}`);
  const version = buf.readUInt32LE(4);
  const length = buf.readUInt32LE(8);
  const chunkLength = buf.readUInt32LE(12);
  const chunkType = buf.subarray(16, 20).toString();
  if (chunkType !== 'JSON') throw new Error('First chunk not JSON');
  const json = JSON.parse(buf.subarray(20, 20 + chunkLength).toString('utf-8'));
  let binData = null;
  if (20 + chunkLength < buf.length) {
    const binChunkLength = buf.readUInt32LE(20 + chunkLength);
    const binChunkType = buf.subarray(20 + chunkLength + 4, 20 + chunkLength + 8).toString();
    if (binChunkType === 'BIN') {
      binData = buf.subarray(20 + chunkLength + 8, 20 + chunkLength + 8 + binChunkLength);
    }
  }
  return { json, binData, buf };
}

function computeBBox(json, binData) {
  let min = [Infinity, Infinity, Infinity];
  let max = [-Infinity, -Infinity, -Infinity];
  if (!json.meshes) return { min, max };
  for (const mesh of json.meshes) {
    if (!mesh.primitives) continue;
    for (const prim of mesh.primitives) {
      const posAttr = prim.attributes.POSITION;
      if (posAttr === undefined) continue;
      const accessor = json.accessors[posAttr];
      const bv = json.bufferViews[accessor.bufferView];
      const buffer = json.buffers[bv.buffer];
      const offset = (bv.byteOffset || 0) + (accessor.byteOffset || 0);
      const count = accessor.count;
      const stride = 12; // VEC3 = 3 floats = 12 bytes
      if (!binData) continue;
      const data = new Float32Array(binData.buffer, binData.byteOffset + (bv.byteOffset || 0) + (accessor.byteOffset || 0), count * 3);
      for (let i = 0; i < count * 3; i += 3) {
        const x = data[i], y = data[i+1], z = data[i+2];
        if (x < min[0]) min[0] = x; if (x > max[0]) max[0] = x;
        if (y < min[1]) min[1] = y; if (y > max[1]) max[1] = y;
        if (z < min[2]) min[2] = z; if (z > max[2]) max[2] = z;
      }
    }
  }
  const size = [max[0]-min[0], max[1]-min[1], max[2]-min[2]];
  return { min, max, size };
}

function computeTriangles(json) {
  let tris = 0;
  if (!json.meshes) return 0;
  for (const mesh of json.meshes) {
    if (!mesh.primitives) continue;
    for (const prim of mesh.primitives) {
      if (prim.indices !== undefined) {
        const acc = json.accessors[prim.indices];
        tris += acc.count / 3;
      } else {
        const acc = json.accessors[prim.attributes.POSITION];
        tris += acc.count / 3;
      }
    }
  }
  return tris;
}

function getTextureInfo(json, binData) {
  const textures = [];
  if (!json.textures) return textures;
  for (let i = 0; i < json.textures.length; i++) {
    const tex = json.textures[i];
    const imgIdx = tex.source;
    if (imgIdx === undefined) continue;
    const img = json.images[imgIdx];
    if (!img) continue;
    let uri = img.uri || '';
    let mime = img.mimeType || '';
    let w = 0, h = 0;
    // Try to get dimensions from bufferView if embedded
    if (img.bufferView !== undefined) {
      const bv = json.bufferViews[img.bufferView];
      // Can't easily get dimensions without decoding
    }
    textures.push({ index: i, name: img.name || `tex_${i}`, uri, mimeType: mime });
  }
  return textures;
}

function checkCoverage(foundNames, referenceList) {
  const found = new Set(foundNames);
  const covered = referenceList.filter(n => found.has(n));
  const missing = referenceList.filter(n => !found.has(n));
  return { covered: covered.length, total: referenceList.length, missing };
}

function main() {
  if (process.argv.length < 3) {
    console.error('Usage: node inspect-glb.mjs <file.glb>');
    process.exit(1);
  }
  const filepath = process.argv[2];
  console.log(`Inspecting: ${filepath}`);
  const { json, binData, buf } = readGLB(filepath);
  
  console.log('\n=== FILE ===');
  console.log(`Size: ${(buf.length / 1024 / 1024).toFixed(2)} MB`);
  
  console.log('\n=== MESHES ===');
  let totalTris = 0;
  const meshNames = [];
  const morphableMeshes = [];
  const allMorphNames = [];
  if (json.meshes) {
    for (let i = 0; i < json.meshes.length; i++) {
      const mesh = json.meshes[i];
      const tris = (() => {
        let t = 0;
        if (mesh.primitives) {
          for (const prim of mesh.primitives) {
            if (prim.indices !== undefined) {
              t += json.accessors[prim.indices].count / 3;
            } else {
              t += json.accessors[prim.attributes.POSITION].count / 3;
            }
          }
        }
        return t;
      })();
      totalTris += tris;
      meshNames.push({ name: mesh.name || `mesh_${i}`, tris });
      if (mesh.weights && mesh.weights.length > 0) {
        morphableMeshes.push(mesh.name || `mesh_${i}`);
        for (const w of mesh.weights) allMorphNames.push(w);
      }
      console.log(`  ${mesh.name || `mesh_${i}`}: ${tris} tris, morphs: ${mesh.weights?.length || 0}`);
      if (mesh.weights) {
        console.log(`  Morphs: ${mesh.weights.join(', ')}`);
      }
    }
  }
  
  console.log('\n=== MATERIALS ===');
  console.log(`Count: ${json.materials?.length || 0}`);
  if (json.materials) {
    for (const [i, mat] of json.materials.entries()) {
      const hasBaseColor = mat.pbrMetallicRoughness?.baseColorTexture !== undefined;
      const hasNormal = mat.normalTexture !== undefined;
      const hasMetallicRoughness = mat.pbrMetallicRoughness?.metallicRoughnessTexture !== undefined;
      console.log(`  ${i}: ${mat.name || 'unnamed'} | baseColor: ${hasBaseColor} | normal: ${hasNormal} | mR: ${hasMetallicRoughness}`);
    }
  }
  
  console.log('\n=== TEXTURES ===');
  if (json.textures) {
    for (let i = 0; i < json.textures.length; i++) {
      const tex = json.textures[i];
      const img = json.images?.[tex.source];
      console.log(`  ${i}: ${img?.name || img?.uri || 'embedded'} (source: ${tex.source})`);
    }
  }
  
  console.log('\n=== SKELETON ===');
  const boneNames = [];
  if (json.nodes) {
    for (const node of json.nodes) {
      if (node.name) boneNames.push(node.name);
    }
  }
  console.log(`Total nodes: ${json.nodes?.length || 0}`);
  console.log(`Named bones: ${boneNames.length}`);
  
  // Check Mixamo coverage
  const mixamoCoverage = checkCoverage(boneNames, MIXAMO_BONES);
  console.log(`Mixamo bones: ${mixamoCoverage.covered}/${mixamoCoverage.total} present`);
  if (mixamoCoverage.missing.length > 0) {
    console.log(`  Missing Mixamo: ${mixamoCoverage.missing.slice(0, 10).join(', ')}${mixamoCoverage.missing.length > 10 ? '...' : ''}`);
  }
  
  // Print first 30 bone names for inspection
  console.log(`Bone names (first 30): ${boneNames.slice(0, 30).join(', ')}${boneNames.length > 30 ? '...' : ''}`);
  
  console.log('\n=== MORPH TARGETS ===');
  const allMorphs = [];
  if (json.meshes) {
    for (const mesh of json.meshes) {
      if (mesh.weights) {
        for (const w of mesh.weights) allMorphs.push(w);
      }
    }
  }
  console.log(`Total morph targets: ${allMorphs.length}`);
  if (allMorphs.length > 0) {
    console.log(`Names: ${allMorphs.slice(0, 50).join(', ')}${allMorphs.length > 50 ? '...' : ''}`);
  }
  
  const arkitCov = checkCoverage(allMorphs, ARKIT_MORPHS);
  const visemeCov = checkCoverage(allMorphs, VISEMES);
  console.log(`\nARKit coverage: ${arkitCov.covered}/${arkitCov.total}`);
  if (arkitCov.missing.length > 0) console.log(`  Missing: ${arkitCov.missing.join(', ')}`);
  console.log(`Viseme coverage: ${visemeCov.covered}/${visemeCov.total}`);
  if (visemeCov.missing.length > 0) console.log(`  Missing: ${visemeCov.missing.join(', ')}`);
  
  // Face-driven check
  console.log('\n=== FACE RIG TYPE ===');
  const hasFaceMorphs = allMorphs.some(m => {
    const s = String(m).toLowerCase();
    return s.includes('mouth') || s.includes('eye') || 
      s.includes('brow') || s.includes('jaw') ||
      s.includes('cheek') || s.includes('nose') ||
      s.includes('tongue') || s.includes('lip') ||
      s.includes('smile') || s.includes('frown') ||
      s.includes('blink') || s.includes('viseme');
  });
  console.log(`Has face morph targets: ${hasFaceMorphs ? 'YES' : 'NO'}`);
  
  // Check for jaw/eye bones (bone-driven)
  const hasJawBone = boneNames.some(b => b.toLowerCase().includes('jaw'));
  const hasEyeBones = boneNames.some(b => b.toLowerCase().includes('eye'));
  const hasFaceBones = boneNames.some(b => 
    b.toLowerCase().includes('face') || b.toLowerCase().includes('mouth') || 
    b.toLowerCase().includes('lip') || b.toLowerCase().includes('tongue') ||
    b.toLowerCase().includes('teeth')
  );
  console.log(`Has jaw bone: ${hasJawBone}`);
  console.log(`Has eye bones: ${hasEyeBones}`);
  console.log(`Has face/mouth/tongue bones: ${hasFaceBones}`);
  
  if (hasFaceMorphs && (hasJawBone || hasEyeBones || hasFaceBones)) {
    console.log('Face rig type: HYBRID (morphs + bones)');
  } else if (hasFaceMorphs) {
    console.log('Face rig type: MORPH-DRIVEN');
  } else if (hasJawBone || hasEyeBones || hasFaceBones) {
    console.log('Face rig type: BONE-DRIVEN');
  } else {
    console.log('Face rig type: NONE (not rigged for speech)');
  }
  
  // Eyes, teeth, tongue as separate meshes?
  console.log('\n=== SEPARATE FACE PARTS ===');
  const meshNamesLower = json.meshes?.map(m => (m.name || '').toLowerCase()) || [];
  const hasEyesMesh = meshNamesLower.some(n => n.includes('eye'));
  const hasTeethMesh = meshNamesLower.some(n => n.includes('teeth') || n.includes('tooth'));
  const hasTongueMesh = meshNamesLower.some(n => n.includes('tongue'));
  const hasMouthMesh = meshNamesLower.some(n => n.includes('mouth'));
  console.log(`Eyes mesh: ${hasEyesMesh}`);
  console.log(`Teeth mesh: ${hasTeethMesh}`);
  console.log(`Tongue mesh: ${hasTongueMesh}`);
  console.log(`Mouth mesh: ${hasMouthMesh}`);
  
  console.log('\n=== BOUNDING BOX ===');
  const bbox = computeBBox(json, binData);
  console.log(`Min: [${bbox.min.map(v => v.toFixed(3)).join(', ')}]`);
  console.log(`Max: [${bbox.max.map(v => v.toFixed(3)).join(', ')}]`);
  console.log(`Size: [${bbox.size.map(v => v.toFixed(3)).join(', ')}]`);
  console.log(`Height: ${bbox.size[1].toFixed(3)} units`);
  
  console.log('\n=== SUMMARY ===');
  console.log(`Total triangles: ${totalTris}`);
  console.log(`Mesh count: ${json.meshes?.length || 0}`);
  console.log(`Material count: ${json.materials?.length || 0}`);
  console.log(`Texture count: ${json.textures?.length || 0}`);
  console.log(`Morph targets: ${allMorphs.length}`);
  console.log(`ARKit missing: ${arkitCov.missing.length}`);
  
  // Decision
  console.log('\n=== DECISION TABLE ===');
  const hasArkit = allMorphs.length > 0 && ARKIT_MORPHS.some(m => allMorphs.includes(m));
  const hasVisemes = VISEMES.some(m => allMorphs.includes(m));
  const hasMixamo = mixamoCoverage.covered === MIXAMO_BONES.length;
  
  console.log(`A) ARKit+Visemes+Mixamo: ${hasArkit && hasVisemes && hasMixamo ? 'YES' : 'NO'}`);
  console.log(`B) Bone-driven/partial: ${!hasFaceMorphs && (hasJawBone || hasEyeBones || hasFaceBones) ? 'YES' : 'NO'}`);
  console.log(`C) No face rig: ${!hasFaceMorphs && !hasJawBone && !hasEyeBones && !hasFaceBones ? 'YES' : 'NO'}`);
  
  let recommendation = 'C';
  if (hasArkit && hasVisemes && hasMixamo) recommendation = 'A';
  else if (!hasFaceMorphs && (hasJawBone || hasEyeBones || hasFaceBones)) recommendation = 'B';
  else if (hasFaceMorphs) recommendation = 'B (partial morphs, no standard set)';
  console.log(`\nRECOMMENDATION: ${recommendation}`);
}

main();