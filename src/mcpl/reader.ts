import { gunzipSync } from 'zlib';

export type McplParticle = {
  pdgcode: number;
  x: number;
  y: number;
  z: number;
  ux: number;
  uy: number;
  uz: number;
  time: number;
  ekin: number;
  weight: number;
  polarisation?: [number, number, number];
  userFlags?: number;
};

export type McplFile = {
  version: 3;
  particleCount: number;
  recovered: boolean;
  sourceName: string;
  comments: string[];
  hasPolarisation: boolean;
  hasUserFlags: boolean;
  particles: McplParticle[];
};

export function readMcpl(data: Uint8Array): McplFile {
  const compressed = data[0] === 0x1f && data[1] === 0x8b;
  if (compressed) {
    data = gunzipSync(data);
  }
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let offset = 0;
  const need = (size: number) => {
    if (offset + size > view.byteLength) {
      throw new Error('MCPL file is truncated');
    }
  };
  const readU32 = () => {
    need(4);
    const value = view.getUint32(offset, littleEndian);
    offset += 4;
    return value;
  };
  if (view.byteLength < 48 || new TextDecoder().decode(data.subarray(0, 4)) !== 'MCPL') {
    throw new Error('Not an MCPL file');
  }
  if (new TextDecoder().decode(data.subarray(4, 7)) !== '003') {
    throw new Error('Only MCPL format version 3 is supported');
  }
  const endian = data[7];
  if (endian !== 0x4c && endian !== 0x42) {
    throw new Error('Invalid MCPL byte order');
  }
  const littleEndian = endian === 0x4c;
  offset = 8;
  need(40);
  const low = view.getUint32(offset + (littleEndian ? 0 : 4), littleEndian);
  const high = view.getUint32(offset + (littleEndian ? 4 : 0), littleEndian);
  const particleCount = high * 0x100000000 + low;
  offset += 8;
  const commentCount = readU32();
  const blobCount = readU32();
  const hasUserFlags = readU32() !== 0;
  const hasPolarisation = readU32() !== 0;
  const singlePrecision = readU32() !== 0;
  const universalPdg = view.getInt32(offset, littleEndian);
  offset += 4;
  const particleSize = readU32();
  const hasUniversalWeight = readU32() !== 0;
  const readFloat = () => {
    need(singlePrecision ? 4 : 8);
    const value = singlePrecision ? view.getFloat32(offset, littleEndian) : view.getFloat64(offset, littleEndian);
    offset += singlePrecision ? 4 : 8;
    return value;
  };
  const readDouble = () => {
    need(8);
    const value = view.getFloat64(offset, littleEndian);
    offset += 8;
    return value;
  };
  const readData = () => {
    const length = readU32();
    need(length);
    const value = data.subarray(offset, offset + length);
    offset += length;
    return value;
  };

  const universalWeight = hasUniversalWeight ? readDouble() : undefined;
  const sourceName = new TextDecoder().decode(readData());
  const comments = Array.from({ length: commentCount }, () => new TextDecoder().decode(readData()));
  const statSumKeys = new Set<string>();
  for (const comment of comments) {
    const match = /^stat:sum:([^:]+):/.exec(comment);
    if (match && statSumKeys.has(match[1])) {
      throw new Error(`Duplicate stat:sum key: ${match[1]}`);
    }
    if (match) {
      statSumKeys.add(match[1]);
    }
  }
  const blobKeys = Array.from({ length: blobCount }, () => readData());
  for (let i = 0; i < blobCount; i += 1) {
    readData();
  }

  const floatSize = singlePrecision ? 4 : 8;
  const expectedParticleSize = (hasPolarisation ? 3 * floatSize : 0) + 7 * floatSize +
    (hasUniversalWeight ? 0 : floatSize) + (universalPdg ? 0 : 4) + (hasUserFlags ? 4 : 0);
  if (particleSize !== expectedParticleSize || blobKeys.length !== blobCount) {
    throw new Error('Invalid MCPL particle layout');
  }
  if (!Number.isSafeInteger(particleCount)) {
    throw new Error('Invalid MCPL particle count');
  }
  const availableBytes = view.byteLength - offset;
  const availableParticles = Math.floor(availableBytes / particleSize);
  if (availableParticles < particleCount) {
    throw new Error('MCPL particle data size does not match its header');
  }
  const recoveredCount = particleCount === 0 && availableParticles > 0 ? availableParticles : particleCount;
  const recovered = recoveredCount > particleCount || (recoveredCount > 0 && availableBytes > particleCount * particleSize);
  if (compressed && recovered) {
    throw new Error('Incomplete gzip-compressed MCPL files cannot be recovered');
  }

  const particles: McplParticle[] = [];
  for (let i = 0; i < recoveredCount; i += 1) {
    let polarisation: [number, number, number] | undefined;
    if (hasPolarisation) {
      polarisation = [readFloat(), readFloat(), readFloat()];
    }
    const x = readFloat();
    const y = readFloat();
    const z = readFloat();
    const packedX = readFloat();
    const packedY = readFloat();
    const packedEnergy = readFloat();
    const time = readFloat();
    const weight = hasUniversalWeight ? universalWeight! : readFloat();
    const pdgcode = universalPdg || view.getInt32(offset, littleEndian);
    if (!universalPdg) { offset += 4; }
    const userFlags = hasUserFlags ? readU32() : undefined;

    let ux = packedX;
    let uy = packedY;
    let uz: number;
    if (Math.abs(packedX) > 1) {
      uz = 1 / packedX;
      ux = Math.sign(packedEnergy) * Math.sqrt(Math.max(0, 1 - uy * uy - uz * uz));
    } else if (Math.abs(packedY) > 1) {
      uz = 1 / packedY;
      uy = Math.sign(packedEnergy) * Math.sqrt(Math.max(0, 1 - ux * ux - uz * uz));
    } else {
      uz = Math.sign(packedEnergy) * Math.sqrt(Math.max(0, 1 - ux * ux - uy * uy));
    }

    particles.push({ pdgcode, x, y, z, ux, uy, uz, time, ekin: Math.abs(packedEnergy), weight, polarisation, userFlags });
  }

  return { version: 3, particleCount: recoveredCount, recovered, sourceName, comments, hasPolarisation, hasUserFlags, particles };
}
