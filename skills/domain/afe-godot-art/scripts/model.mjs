#!/usr/bin/env node
// A 3D model from a JSON spec to a .glb (three.js primitives, GLTFExporter, then @gltf-transform dedup/weld/prune).
// Usage: node model.mjs <spec.json> <out.glb> [--check]
//   --check writes nothing: exit 1 when <out.glb> is missing or is not what the spec renders to.
// Spec (JSON); lengths in metres, angles in degrees, colours "#rrggbb":
//   {
//     "budget": {"maxTriangles": 10000, "maxBytes": 500000},            optional, these are the defaults
//     "materials": {"wood": {"color": "#8b5a2b", "roughness": 0.8, "metalness": 0, "emissive": "#000000"}},
//     "parts": [                                                          a tree: "children" nest parts
//       {"name": "Body", "shape": "box", "size": [1, 1, 1], "material": "wood", "position": [0, 0.5, 0],
//        "rotation": [0, 0, 0], "scale": [1, 1, 1], "children": [...]}   no "shape" = an empty group
//     ],
//     "clips": {"spin": {"loop": true, "tracks": [
//       {"part": "Body", "property": "rotation", "times": [0, 1], "values": [[0, 0, 0], [0, 360, 0]]}]}}
//   }
// Shapes: box {size [x,y,z]}, sphere {radius}, cylinder {radius, height}, cone {radius, height}, plane {size [x,z]}
// (flat, facing up), torus {radius, tube}; all take "segments" (default 16). Part names are unique, letters, digits, _ -.
// A clip that loops is exported as "<name>-loop", which Godot imports as the animation "<name>" set to loop.
// The same spec gives the same bytes. Rigged (skinned) models and textures are not supported.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
// MODEL_NODE_MODULES, the current folder's node_modules, or `.cache/model` of the folder that holds `.agents/`.
export const modules = [process.env.MODEL_NODE_MODULES, resolve('node_modules'), resolve(here, '../../../../.cache/model/node_modules')].find((d) => d && existsSync(`${d}/three/package.json`) && existsSync(`${d}/@gltf-transform/functions/package.json`));

export class SpecError extends Error {}
const fail = (where, message) => {
	throw new SpecError(`${where}: ${message}`);
};

const SHAPES = ['box', 'sphere', 'cylinder', 'cone', 'plane', 'torus'];
const PART_KEYS = ['name', 'shape', 'size', 'radius', 'height', 'tube', 'segments', 'material', 'position', 'rotation', 'scale', 'children'];
const MATERIAL_KEYS = ['color', 'roughness', 'metalness', 'emissive'];
const BUDGET = { maxTriangles: 10000, maxBytes: 500000 };

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const num = (where, v) => (typeof v === 'number' && Number.isFinite(v) ? v : fail(where, `${JSON.stringify(v)} is not a number`));
const vec = (where, v, n, fallback) => {
	if (v === undefined) return fallback;
	if (!Array.isArray(v) || v.length !== n) fail(where, `needs ${n} numbers, like [${fallback.join(', ')}]`);
	return v.map((x, i) => num(`${where}[${i}]`, x));
};
const positive = (where, v, fallback) => {
	const n = v === undefined ? fallback : num(where, v);
	return n > 0 ? n : fail(where, `must be above 0, got ${n}`);
};
const colour = (where, v) => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v : fail(where, `${JSON.stringify(v)} is not #rrggbb`));
const known = (where, object, keys) => {
	for (const key of Object.keys(object)) if (!keys.includes(key)) fail(where, `unknown field '${key}' (allowed: ${keys.join(', ')})`);
};

function loadDeps() {
	if (!modules) {
		console.error('model: three.js and @gltf-transform are not installed: run your setup recipe (or `npm install three @gltf-transform/core @gltf-transform/functions`, or set MODEL_NODE_MODULES)'); // guard-ok: an error message, runs nothing
		process.exit(1);
	}
	// GLTFExporter reads blobs with FileReader, which node does not have.
	globalThis.FileReader ??= class {
		readAsArrayBuffer(blob) {
			blob.arrayBuffer().then((r) => {
				this.result = r;
				this.onloadend?.();
			});
		}
		readAsDataURL(blob) {
			blob.arrayBuffer().then((r) => {
				this.result = `data:${blob.type || 'application/octet-stream'};base64,${Buffer.from(r).toString('base64')}`;
				this.onloadend?.();
			});
		}
	};
	const load = (path) => import(pathToFileURL(`${modules}/${path}`).href);
	return Promise.all([load('three/build/three.module.js'), load('three/examples/jsm/exporters/GLTFExporter.js'), load('@gltf-transform/core/dist/index.js'), load('@gltf-transform/functions/dist/index.js')]);
}

function validate(spec) {
	if (!isObject(spec)) fail('spec', 'must be a JSON object');
	known('spec', spec, ['budget', 'materials', 'parts', 'clips']);
	const budget = { ...BUDGET };
	if (spec.budget !== undefined) {
		if (!isObject(spec.budget)) fail('budget', 'must be an object');
		known('budget', spec.budget, Object.keys(BUDGET));
		for (const [k, v] of Object.entries(spec.budget)) budget[k] = positive(`budget.${k}`, v);
	}
	const materials = { default: { color: '#cccccc', roughness: 0.8, metalness: 0 } };
	for (const [name, m] of Object.entries(spec.materials ?? {})) {
		const where = `materials.${name}`;
		if (!isObject(m)) fail(where, 'must be an object');
		known(where, m, MATERIAL_KEYS);
		for (const k of ['roughness', 'metalness']) if (m[k] !== undefined && !(num(`${where}.${k}`, m[k]) >= 0 && m[k] <= 1)) fail(`${where}.${k}`, 'must be between 0 and 1');
		if (m.color !== undefined) colour(`${where}.color`, m.color);
		if (m.emissive !== undefined) colour(`${where}.emissive`, m.emissive);
		materials[name] = { ...materials.default, ...m };
	}
	if (!Array.isArray(spec.parts) || spec.parts.length === 0) fail('parts', 'needs at least one part');
	const names = new Set();
	const walk = (parts, where) => {
		if (!Array.isArray(parts)) fail(where, 'must be a list of parts');
		parts.forEach((part, i) => {
			const at = `${where}[${i}]`;
			if (!isObject(part)) fail(at, 'must be an object');
			known(at, part, PART_KEYS);
			if (typeof part.name !== 'string' || !/^[A-Za-z0-9_-]+$/.test(part.name)) fail(`${at}.name`, 'is required: letters, digits, _ and - only');
			if (names.has(part.name)) fail(`${at}.name`, `'${part.name}' is used twice: part names are unique`);
			names.add(part.name);
			if (part.shape !== undefined && !SHAPES.includes(part.shape)) fail(`${at}.shape`, `'${part.shape}' is not one of ${SHAPES.join(', ')}`);
			if (part.material !== undefined && !(part.material in materials)) fail(`${at}.material`, `'${part.material}' is not in materials (${Object.keys(materials).join(', ')})`);
			vec(`${at}.position`, part.position, 3, [0, 0, 0]);
			vec(`${at}.rotation`, part.rotation, 3, [0, 0, 0]);
			vec(`${at}.scale`, part.scale, 3, [1, 1, 1]);
			if (part.children !== undefined) walk(part.children, `${at}.children`);
		});
	};
	walk(spec.parts, 'parts');
	for (const [name, clip] of Object.entries(spec.clips ?? {})) {
		const where = `clips.${name}`;
		if (!/^[A-Za-z0-9_]+$/.test(name)) fail(where, 'a clip name is letters, digits and _');
		if (!isObject(clip)) fail(where, 'must be an object');
		known(where, clip, ['loop', 'tracks']);
		if (!Array.isArray(clip.tracks) || clip.tracks.length === 0) fail(`${where}.tracks`, 'needs at least one track');
		clip.tracks.forEach((t, i) => {
			const at = `${where}.tracks[${i}]`;
			if (!isObject(t)) fail(at, 'must be an object');
			known(at, t, ['part', 'property', 'times', 'values']);
			if (!names.has(t.part)) fail(`${at}.part`, `'${t.part}' is not a part name`);
			if (!['position', 'rotation', 'scale'].includes(t.property)) fail(`${at}.property`, `'${t.property}' is not position, rotation or scale`);
			if (!Array.isArray(t.times) || t.times.length < 2) fail(`${at}.times`, 'needs at least 2 keyframe times');
			t.times.forEach((x, k) => {
				if (num(`${at}.times[${k}]`, x) < 0 || (k > 0 && x <= t.times[k - 1])) fail(`${at}.times[${k}]`, 'times start at 0 or more and increase');
			});
			if (!Array.isArray(t.values) || t.values.length !== t.times.length) fail(`${at}.values`, `needs one [x, y, z] per time (${t.times.length})`);
			t.values.forEach((v, k) => vec(`${at}.values[${k}]`, v, 3));
		});
	}
	return { budget, materials };
}

function geometry(THREE, part) {
	const seg = Math.round(positive('segments', part.segments, 16));
	const r = positive(`${part.name}.radius`, part.radius, 0.5);
	const h = positive(`${part.name}.height`, part.height, 1);
	const [sx, sy, sz] = vec(`${part.name}.size`, part.size, part.shape === 'plane' ? 2 : 3, part.shape === 'plane' ? [1, 1] : [1, 1, 1]).concat(0);
	switch (part.shape) {
		case 'box':
			return new THREE.BoxGeometry(sx, sy, sz);
		case 'sphere':
			return new THREE.SphereGeometry(r, seg, Math.max(2, seg >> 1));
		case 'cylinder':
			return new THREE.CylinderGeometry(r, r, h, seg);
		case 'cone':
			return new THREE.ConeGeometry(r, h, seg);
		case 'plane':
			return new THREE.PlaneGeometry(sx, sy).rotateX(-Math.PI / 2);
		default:
			return new THREE.TorusGeometry(r, positive(`${part.name}.tube`, part.tube, 0.2), Math.max(3, seg >> 1), seg);
	}
}

const trianglesOf = (document) => {
	let n = 0;
	for (const node of document.getRoot().listNodes()) {
		for (const prim of node.getMesh()?.listPrimitives() ?? []) n += (prim.getIndices()?.getCount() ?? prim.getAttribute('POSITION').getCount()) / 3;
	}
	return n;
};

/** The .glb bytes for a spec (a parsed JSON value); throws SpecError for a bad spec or a model over its budget. */
export async function render(spec) {
	const { budget, materials } = validate(spec);
	const [THREE, { GLTFExporter }, { NodeIO, Logger }, fn] = await loadDeps();
	const deg = (d) => THREE.MathUtils.degToRad(d);
	const made = {};
	const material = (name) =>
		(made[name] ??= (() => {
			const m = materials[name];
			const out = new THREE.MeshStandardMaterial({ color: m.color, roughness: m.roughness, metalness: m.metalness });
			if (m.emissive) out.emissive.set(m.emissive);
			out.name = name;
			return out;
		})());
	const objects = {};
	const build = (part) => {
		const object = part.shape ? new THREE.Mesh(geometry(THREE, part), material(part.material ?? 'default')) : new THREE.Group();
		object.name = part.name;
		object.position.set(...vec('', part.position, 3, [0, 0, 0]));
		object.rotation.set(...vec('', part.rotation, 3, [0, 0, 0]).map(deg), 'XYZ');
		object.scale.set(...vec('', part.scale, 3, [1, 1, 1]));
		for (const child of part.children ?? []) object.add(build(child));
		objects[part.name] = object;
		return object;
	};
	const scene = new THREE.Scene();
	for (const part of spec.parts) scene.add(build(part));

	const clips = Object.entries(spec.clips ?? {}).map(([name, clip]) => {
		const tracks = clip.tracks.map((t) => {
			if (t.property === 'rotation') {
				const q = new THREE.Quaternion();
				const values = t.values.flatMap((v) => q.setFromEuler(new THREE.Euler(deg(v[0]), deg(v[1]), deg(v[2]), 'XYZ')).toArray());
				return new THREE.QuaternionKeyframeTrack(`${t.part}.quaternion`, t.times, values);
			}
			return new THREE.VectorKeyframeTrack(`${t.part}.${t.property}`, t.times, t.values.flat());
		});
		return new THREE.AnimationClip(clip.loop ? `${name}-loop` : name, -1, tracks);
	});
	const glb = await new GLTFExporter().parseAsync(scene, { binary: true, trs: true, animations: clips });

	const io = new NodeIO().setLogger(new Logger(Logger.Verbosity.SILENT));
	const document = await io.readBinary(new Uint8Array(glb));
	await document.transform(fn.dedup(), fn.weld(), fn.prune());
	const triangles = trianglesOf(document);
	const bytes = await io.writeBinary(document);
	if (triangles === 0) fail('parts', 'the model has no mesh: give a part a "shape"');
	if (triangles > budget.maxTriangles) fail('budget', `${triangles} triangles is over maxTriangles ${budget.maxTriangles}: use fewer "segments" or fewer parts, or raise the budget`);
	if (bytes.length > budget.maxBytes) fail('budget', `${bytes.length} bytes is over maxBytes ${budget.maxBytes}`);
	if (document.getRoot().listAnimations().length !== clips.length) fail('clips', 'a clip was lost in the export');
	return { bytes, triangles, clips: clips.length };
}

async function main(argv) {
	const check = argv.includes('--check');
	const [specPath, out] = argv.filter((a) => a !== '--check');
	if (!specPath || !out) {
		console.error('usage: model.mjs <spec.json> <out.glb> [--check]');
		return 1;
	}
	try {
		const { bytes, triangles, clips } = await render(JSON.parse(readFileSync(specPath, 'utf8')));
		if (check) {
			if (!existsSync(out)) throw new SpecError(`${out} is missing`);
			if (!Buffer.from(bytes).equals(readFileSync(out))) throw new SpecError(`${out} is not what ${specPath} renders to`);
			return 0;
		}
		mkdirSync(dirname(out), { recursive: true });
		writeFileSync(out, bytes);
		console.log(`${out}: ${triangles} triangles, ${bytes.length} bytes, ${clips} clips`);
		return 0;
	} catch (error) {
		if (!(error instanceof SpecError) && !(error instanceof SyntaxError) && error.code !== 'ENOENT') throw error;
		console.error(`model: ${error.message}`);
		return 1;
	}
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(await main(process.argv.slice(2)));
