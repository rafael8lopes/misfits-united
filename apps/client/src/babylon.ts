// Register only the features needed by the renderer. The package root brings in
// many unrelated asset loaders, materials and shaders.
import '@babylonjs/core/Meshes/thinInstanceMesh';
import '@babylonjs/core/Rendering/outlineRenderer';
import '@babylonjs/core/Particles/particleSystemComponent';
// Include the WebGL pitch shaders here to avoid a second wave of requests at kickoff.
import '@babylonjs/core/Shaders/default.vertex';
import '@babylonjs/core/Shaders/default.fragment';
import '@babylonjs/core/Shaders/color.vertex';
import '@babylonjs/core/Shaders/color.fragment';
import '@babylonjs/core/Shaders/outline.vertex';
import '@babylonjs/core/Shaders/outline.fragment';
import '@babylonjs/core/Shaders/particles.vertex';
import '@babylonjs/core/Shaders/particles.fragment';

export { Scene } from '@babylonjs/core/scene';
export { Engine } from '@babylonjs/core/Engines/engine';
export type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
export { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
export { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
export { Matrix, Vector3, Vector4, Quaternion } from '@babylonjs/core/Maths/math.vector';
export { Space } from '@babylonjs/core/Maths/math.axis';
export { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
export { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
export { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
export { Mesh } from '@babylonjs/core/Meshes/mesh';
export { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
export { TransformNode } from '@babylonjs/core/Meshes/transformNode';
export { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
export { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
export { FresnelParameters } from '@babylonjs/core/Materials/fresnelParameters';
export { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
export { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
export { ParticleSystem } from '@babylonjs/core/Particles/particleSystem';
