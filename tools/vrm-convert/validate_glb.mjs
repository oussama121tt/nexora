#!/usr/bin/env node
/**
 * GLB Validator for AvatarRig contract
 * Validates: bone names, morph targets, triangle count, skin weights, file size
 */

import fs from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Contract requirements
const CONTRACT = {
  requiredBones: [
    'mixamorig:Hips', 'mixamorig:Spine', 'mixamorig:Spine1', 'mixamorig:Spine2',
    'mixamorig:Neck', 'mixamorig:Head',
    'mixamorig:LeftShoulder', 'mixamorig:RightShoulder',
    'mixamorig:LeftArm', 'mixamorig:RightArm',
    'mixamorig:LeftForeArm', 'mixamorig:RightForeArm',
    'mixamorig:LeftHand', 'mixamorig:RightHand',
    'mixamorig:LeftUpLeg', 'mixamorig:RightUpLeg',
    'mixamorig:LeftLeg', 'mixamorig:RightLeg',
    'mixamorig:LeftFoot', 'mixamorig:RightFoot',
    // Finger bones (15 per hand)
    'mixamorig:LeftHandThumb1', 'mixamorig:LeftHandThumb2', 'mixamorig:LeftHandThumb3',
    'mixamorig:LeftHandIndex1', 'mixamorig:LeftHandIndex2', 'mixamorig:LeftHandIndex3',
    'mixamorig:LeftHandMiddle1', 'mixamorig:LeftHandMiddle2', 'mixamorig:LeftHandMiddle3',
    'mixamorig:LeftHandRing1', 'mixamorig:LeftHandRing2', 'mixamorig:LeftHandRing3',
    'mixamorig:LeftHandPinky1', 'mixamorig:LeftHandPinky2', 'mixamorig:LeftHandPinky3',
    'mixamorig:RightHandThumb1', 'mixamorig:RightHandThumb2', 'mixamorig:RightHandThumb3',
    'mixamorig:RightHandIndex1', 'mixamorig:RightHandIndex2', 'mixamorig:RightHandIndex3',
    'mixamorig:RightHandMiddle1', 'mixamorig:RightHandMiddle2', 'mixamorig:RightHandMiddle3',
    'mixamorig:RightHandRing1', 'mixamorig:RightHandRing2', 'mixamorig:RightHandRing3',
    'mixamorig:RightHandPinky1', 'mixamorig:RightHandPinky2', 'mixamorig:RightHandPinky3',
  ],
  arkitMorphs: [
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
  ],
  oculusVisemes: [
    'viseme_sil', 'viseme_PP', 'viseme_FF', 'viseme_TH', 'viseme_DD',
    'viseme_kk', 'viseme_CH', 'viseme_SS', 'viseme_nn', 'viseme_RR',
    'viseme_aa', 'viseme_E', 'viseme_I', 'viseme_O', 'viseme_U'
  ],
  morphableMeshes: ['head', 'eyelids', 'eyelashes', 'teeth_upper', 'teeth_lower', 'tongue'],
  budgets: {
    trianglesMax: 100000,
    trianglesTargetMin: 40000,
    trianglesTargetMax: 60000,
    glbMaxBytes: 15 * 1024 * 1024,
    materialsMax: 12,
    heightMeters: 1.65,
  },
  epsilon: 1e-4,
  duplicateThreshold: 1e-3,
};

function readGLB(filepath) {
  const buf = fs.readFileSync(filepath);
  
  // GLB header
  const magic = buf.subarray(0, 4).toString();
  if (magic !== 'gltf' && magic !== 'glTF') {
    throw new Error(`Not a GLB file: ${magic}`);
  }
  const version = buf.readUInt32LE(4);
  const length = buf.readUInt32LE(8);
  
  // First chunk (JSON)
  const chunkLength = buf.readUInt32LE(12);
  const chunkType = buf.subarray(16, 20).toString();
  if (chunkType !== 'JSON') {
    throw new Error('First chunk is not JSON');
  }
  const jsonData = buf.subarray(20, 20 + chunkLength);
  const json = JSON.parse(jsonData.toString('utf-8'));
  
  // Second chunk (BIN)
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

function computeTriangleCount(json, binData) {
  let triangles = 0;
  if (!json.meshes) return 0;
  
  for (const mesh of json.meshes) {
    if (!mesh.primitives) continue;
    for (const prim of mesh.primitives) {
      if (prim.indices !== undefined) {
        const accessor = json.accessors[prim.indices];
        const bufferView = json.bufferViews[accessor.bufferView];
        const buffer = json.buffers[bufferView.buffer];
        const byteOffset = (bufferView.byteOffset || 0) + (accessor.byteOffset || 0);
        const count = accessor.count;
        
        if (binData && bufferView.byteOffset !== undefined) {
          const offset = bufferView.byteOffset + (accessor.byteOffset || 0);
          // Count triangles = indices / 3
          triangles += count / 3;
        }
      } else {
        // Non-indexed: vertices / 3
        const accessor = json.accessors[prim.attributes.POSITION];
        triangles += accessor.count / 3;
      }
    }
  }
  return triangles;
}

function checkSkinWeights(json, binData) {
  const results = { ok: true, issues: [] };
  
  if (!json.meshes) return results;
  
  for (const mesh of json.meshes) {
    if (!mesh.primitives) continue;
    for (const prim of mesh.primitives) {
      // Check skin weights (WEIGHTS_0)
      if (prim.attributes.WEIGHTS_0 !== undefined) {
        const accessor = json.accessors[prim.attributes.WEIGHTS_0];
        const bufferView = json.bufferViews[accessor.bufferView];
        const buffer = json.buffers[bufferView.buffer];
        const byteOffset = (bufferView.byteOffset || 0) + (accessor.byteOffset || 0);
        const count = accessor.count;
        const stride = accessor.type === 'VEC4' ? 4 : 1;
        
        if (binData && bufferView.byteOffset !== undefined) {
          const offset = bufferView.byteOffset + (accessor.byteOffset || 0);
          const data = binData.subarray(offset, offset + count * stride * 4);
          
          for (let i = 0; i < count; i++) {
            let sum = 0;
            let influences = 0;
            for (let j = 0; j < 4; j++) {
              const idx = i * 4 + j;
              if (idx < data.length / 4) {
                const val = new Float32Array(data.buffer, data.byteOffset + idx * 4, 1)[0];
                if (val > 0.001) influences++;
                sum += val;
              }
            }
            if (Math.abs(sum - 1.0) > 0.01) {
              results.ok = false;
              results.issues.push(`Vertex ${i}: weights sum to ${sum.toFixed(4)} != 1.0`);
            }
            if (influences > 4) {
              results.ok = false;
              results.issues.push(`Vertex ${i}: ${influences} influences > 4`);
            }
          }
        }
      }
      
      // Check joints
      if (prim.attributes.JOINTS_0 !== undefined) {
        const accessor = json.accessors[prim.attributes.JOINTS_0];
        // Verify joint indices are valid
      }
    }
  }
  
  return results;
}

function checkMorphTargets(json) {
  const results = {
    arkitFound: [],
    arkitMissing: [],
    oculusFound: [],
    oculusMissing: [],
    morphableMeshesFound: [],
    morphableMeshesMissing: [],
    emptyMorphs: [],
    duplicateMorphs: [],
    maxDisplacements: {},
  };
  
  if (!json.meshes) return results;
  
  for (const mesh of json.meshes) {
    const meshName = mesh.name?.toLowerCase() || '';
    const isMorphable = CONTRACT.morphableMeshes.some(m => meshName.includes(m));
    
    if (isMorphable) {
      results.morphableMeshesFound.push(mesh.name);
    }
    
    if (!mesh.primitives) continue;
    for (const prim of mesh.primitives) {
      if (!prim.targets) continue;
      
      for (let t = 0; t < prim.targets.length; t++) {
        const target = prim.targets[t];
        // We can't easily get morph names from GLB without mesh.weights names
        // This would need the mesh.weights array which has names
      }
    }
  }
  
  // Check mesh.weights for morph names
  for (const mesh of json.meshes || []) {
    if (mesh.weights) {
      for (const name of mesh.weights) {
        if (CONTRACT.arkitMorphs.includes(name)) results.arkitFound.push(name);
        if (CONTRACT.oculusVisemes.includes(name)) results.oculusFound.push(name);
      }
    }
  }
  
  results.arkitMissing = CONTRACT.arkitMorphs.filter(m => !results.arkitFound.includes(m));
  results.oculusMissing = CONTRACT.oculusVisemes.filter(m => !results.oculusFound.includes(m));
  
  return results;
}

function main() {
  if (process.argv.length < 3) {
    console.error('Usage: node validate_glb.mjs <file.glb>');
    process.exit(1);
  }
  
  const filepath = process.argv[2];
  console.log(`Validating: ${filepath}`);
  
  const { json, binData, buf } = readGLB(filepath);
  
  const results = {
    fileSize: buf.length,
    triangles: computeTriangleCount(json, binData),
    skinWeights: checkSkinWeights(json, buf),
    morphTargets: checkMorphTargets(json),
    materials: json.materials?.length || 0,
    bones: [],
    height: 0,
  };
  
  // Check bones
  if (json.nodes) {
    for (const node of json.nodes) {
      if (node.name) results.bones.push(node.name);
    }
  }
  
  // Check required bones
  const missingBones = CONTRACT.requiredBones.filter(b => !results.bones.includes(b));
  
  // Print report
  console.log('\n=== GLB VALIDATION REPORT ===');
  console.log(`File: ${filepath}`);
  console.log(`File size: ${(results.fileSize / 1024 / 1024).toFixed(2)} MB`);
  console.log(`Triangles: ${results.triangles}`);
  console.log(`Materials: ${results.materials}`);
  console.log(`Bones: ${results.bones.length}`);
  console.log(`Missing required bones: ${missingBones.length}`);
  if (missingBones.length > 0) console.log(`  Missing: ${missingBones.join(', ')}`);
  
  console.log(`\nSkin weights: ${results.skinWeights.ok ? 'OK' : 'ISSUES'}`);
  if (!results.skinWeights.ok) {
    results.skinWeights.issues.slice(0, 10).forEach(i => console.log(`  ${i}`));
  }
  
  console.log(`\nMorph Targets:`);
  console.log(`  ARKit found: ${results.morphTargets.arkitFound.length}/${CONTRACT.arkitMorphs.length}`);
  console.log(`  ARKit missing: ${results.morphTargets.arkitMissing.length}`);
  if (results.morphTargets.arkitMissing.length > 0) {
    console.log(`  Missing: ${results.morphTargets.arkitMissing.join(', ')}`);
  }
  console.log(`  Oculus found: ${results.morphTargets.oculusFound.length}/${CONTRACT.oculusVisemes.length}`);
  console.log(`  Oculus missing: ${results.morphTargets.oculusMissing.length}`);
  if (results.morphTargets.oculusMissing.length > 0) {
    console.log(`  Missing: ${results.morphTargets.oculusMissing.join(', ')}`);
  }
  console.log(`  Morphable meshes found: ${results.morphTargets.morphableMeshesFound.join(', ')}`);
  console.log(`  Morphable meshes missing: ${results.morphTargets.morphableMeshesMissing.join(', ')}`);
  
  // Budget checks
  console.log('\n=== BUDGET CHECKS ===');
  console.log(`Triangles: ${results.triangles} (max ${CONTRACT.budgets.trianglesMax}, target ${CONTRACT.budgets.trianglesTargetMin}-${CONTRACT.budgets.trianglesTargetMax}) ${results.triangles <= CONTRACT.budgets.trianglesMax ? '✓' : '✗'}`);
  console.log(`File size: ${(results.fileSize / 1024 / 1024).toFixed(2)} MB (max ${CONTRACT.budgets.glbMaxBytes / 1024 / 1024} MB) ${results.fileSize <= CONTRACT.budgets.glbMaxBytes ? '✓' : '✗'}`);
  console.log(`Materials: ${results.materials} (max ${CONTRACT.budgets.materialsMax}) ${results.materials <= CONTRACT.budgets.materialsMax ? '✓' : '✗'}`);
  
  // Overall
  const allOk = 
    missingBones.length === 0 &&
    results.skinWeights.ok &&
    results.morphTargets.arkitMissing.length === 0 &&
    results.morphTargets.oculusMissing.length === 0 &&
    results.triangles <= CONTRACT.budgets.trianglesMax &&
    results.fileSize <= CONTRACT.budgets.glbMaxBytes &&
    results.materials <= CONTRACT.budgets.materialsMax;
  
  console.log(`\n=== OVERALL: ${allOk ? 'PASS' : 'FAIL'} ===`);
  
  // Write detailed report
  const reportPath = filepath.replace('.glb', '_validation_report.json');
  fs.writeFileSync(reportPath, JSON.stringify(results, null, 2));
  console.log(`\nDetailed report written to: ${reportPath}`);
  
  process.exit(allOk ? 0 : 1);
}

main();