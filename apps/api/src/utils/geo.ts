export function parseWkbPoint(hexString: unknown): { type: 'Point', coordinates: [number, number] } | null {
  if (!hexString || typeof hexString !== 'string') return null;
  try {
    const buf = Buffer.from(hexString, 'hex');
    if (buf.length < 21) return null; // minimum size for WKB Point

    const isLittleEndian = buf[0] === 1;
    const type = isLittleEndian ? buf.readUInt32LE(1) : buf.readUInt32BE(1);
    
    // 0x20000001 is EWKB Point (with SRID)
    // 1 is standard WKB Point
    let offset = 5;
    if (type === 0x20000001) {
       offset += 4; // skip SRID
    } else if (type !== 1) {
       return null; // Not a supported Point format
    }

    if (buf.length < offset + 16) return null;

    const lng = isLittleEndian ? buf.readDoubleLE(offset) : buf.readDoubleBE(offset);
    const lat = isLittleEndian ? buf.readDoubleLE(offset + 8) : buf.readDoubleBE(offset + 8);
    
    return { type: 'Point', coordinates: [lng, lat] };
  } catch (err) {
    return null;
  }
}
