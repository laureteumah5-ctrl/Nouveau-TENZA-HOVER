// Lighter shading for weak devices (MOBILE and LIGHT, chosen when the game
// starts): the same materials, colours and light, computed with a fraction of
// the work per pixel. Three.js' physical shading looks up the reflections up to
// four times and a table four more times per pixel; here one look-up for the
// sky's light, one for the reflection (glossy and metal parts only) and a
// simple highlight. The shader chunks are patched once, before anything is
// drawn, so the game's own shader additions (snow, dirt, people…) still apply.
import * as THREE from 'three';

type Chunks = Record<string, string>;

/** Replaces the body of `void name( … ) { … }` / `vec3 name( … ) { … }`; null when it is not there. */
export function replaceBody(src: string, name: string, body: string): string | null {
  const at = new RegExp(`\\b(?:void|vec3)\\s+${name}\\s*\\(`).exec(src);
  if (!at) return null;
  const open = src.indexOf('{', at.index);
  if (open < 0) return null;
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) return `${src.slice(0, open)}{\n${body}\n}${src.slice(i + 1)}`;
  }
  return null;
}

const DIRECT = /* glsl */ `
	// (a lamp that is off costs nothing)
	if ( directLight.color.r + directLight.color.g + directLight.color.b < 0.0001 ) return;
	float dotNL = saturate( dot( geometryNormal, directLight.direction ) );
	vec3 irradiance = dotNL * directLight.color;
	reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseContribution );
	float dotNV = saturate( dot( geometryNormal, geometryViewDir ) );
	// (rough things: a soft sheen, stronger seen from low; it is what lights a dark road)
	vec3 spec = material.specularColorBlended * ( 0.16 / ( dotNL + dotNV + 0.05 ) );
	if ( material.roughness < 0.6 ) {
		vec3 halfDir = normalize( directLight.direction + geometryViewDir );
		float dotNH = saturate( dot( geometryNormal, halfDir ) );
		float a = max( material.roughness * material.roughness, 0.02 );
		float shine = min( 2.0 / ( a * a ), 400.0 );
		spec = material.specularColorBlended * ( ( shine + 2.0 ) * 0.04 * pow( dotNH, shine ) );
	}
	reflectedLight.directSpecular += irradiance * spec;`;

const INDIRECT_SPECULAR = /* glsl */ `
	float dotNV = saturate( dot( geometryNormal, geometryViewDir ) );
	float gloss = 1.0 - material.roughness;
	vec3 f = material.specularColorBlended + ( max( vec3( gloss ), material.specularColorBlended ) - material.specularColorBlended ) * pow( 1.0 - dotNV, 5.0 );
	reflectedLight.indirectSpecular += radiance * f;
	reflectedLight.indirectDiffuse += irradiance * RECIPROCAL_PI * material.diffuseContribution * 0.96;`;

const IBL_IRRADIANCE = /* glsl */ `
		#ifdef ENVMAP_TYPE_CUBE_UV
			vec3 worldNormal = transformNormalByInverseViewMatrix( normal, viewMatrix );
			tzSkyLight = envMapIntensity * bilinearCubeUV( envMap, envMapRotation * worldNormal, cubeUV_m0 );
			return PI * tzSkyLight;
		#else
			return vec3( 0.0 );
		#endif`;

const IBL_RADIANCE = /* glsl */ `
		#ifdef ENVMAP_TYPE_CUBE_UV
			// (rough: the reflection is the sky's light just looked up)
			if ( roughness > 0.55 ) return mix( vec3( dot( tzSkyLight, vec3( 0.3, 0.5, 0.2 ) ) ), tzSkyLight, 0.35 );
			vec3 reflectVec = normalize( mix( reflect( - viewDir, normal ), normal, pow4( roughness ) ) );
			reflectVec = transformDirectionByInverseViewMatrix( reflectVec, viewMatrix );
			float mip = clamp( roughnessToMip( roughness ), cubeUV_m0, CUBEUV_MAX_MIP );
			return envMapIntensity * bilinearCubeUV( envMap, envMapRotation * reflectVec, floor( mip + 0.5 ) );
		#else
			return vec3( 0.0 );
		#endif`;

/** The patched chunks (null: this Three.js is not the one this was written for, nothing is changed). */
export function liteChunks(c: Chunks): Chunks | null {
  let light: string | null = c.lights_physical_pars_fragment;
  light = light && replaceBody(light, 'RE_Direct_Physical', DIRECT);
  light = light && replaceBody(light, 'RE_IndirectSpecular_Physical', INDIRECT_SPECULAR);
  let env: string | null = c.envmap_physical_pars_fragment;
  env = env && replaceBody(env, 'getIBLIrradiance', IBL_IRRADIANCE);
  env = env && replaceBody(env, 'getIBLRadiance', IBL_RADIANCE);
  const cube = c.cube_uv_reflection_fragment ?? '';
  if (!light || !env || !/vec3 bilinearCubeUV\(/.test(cube) || !/float roughnessToMip\(/.test(cube) || !/specularColorBlended/.test(c.lights_physical_fragment ?? '')) return null;
  return { lights_physical_pars_fragment: light, envmap_physical_pars_fragment: `vec3 tzSkyLight = vec3( 0.0 );\n${env}` };
}

let on = false;
/** Turns the lighter shading on for the rest of the session (before the first frame). */
export function useLiteShading(): boolean {
  if (on) return true;
  const p = liteChunks(THREE.ShaderChunk as unknown as Chunks);
  if (!p) return false;
  Object.assign(THREE.ShaderChunk, p);
  on = true;
  return true;
}
export const liteShadingOn = () => on;
