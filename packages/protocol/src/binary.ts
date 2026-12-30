/** Raised when a message is malformed. The server drops the message; it never trusts what it cannot parse. */
export class ProtocolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ProtocolError';
  }
}

const clampInt = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, Math.round(value)));

/** Metres to hundredths of a metre in a signed 16-bit integer: a range of about 327 m at 1 cm. */
export const toFixed = (metres: number): number => clampInt(metres * 100, -32768, 32767);
export const fromFixed = (fixed: number): number => fixed / 100;

/** A value from 0 to 1 in one byte. */
export const toFraction = (value: number): number => clampInt(value * 255, 0, 255);
export const fromFraction = (byte: number): number => byte / 255;

/** Marks "none" in optional one-byte fields such as an id. */
export const NONE = 255;

export class ByteWriter {
  private readonly bytes: number[] = [];

  u8(value: number): this {
    if (!Number.isInteger(value) || value < 0 || value > 0xff) throw new ProtocolError(`u8 out of range: ${value}`);
    this.bytes.push(value);
    return this;
  }

  i8(value: number): this {
    if (!Number.isInteger(value) || value < -128 || value > 127) throw new ProtocolError(`i8 out of range: ${value}`);
    this.bytes.push(value & 0xff);
    return this;
  }

  u16(value: number): this {
    if (!Number.isInteger(value) || value < 0 || value > 0xffff) throw new ProtocolError(`u16 out of range: ${value}`);
    this.bytes.push(value >> 8, value & 0xff);
    return this;
  }

  i16(value: number): this {
    if (!Number.isInteger(value) || value < -32768 || value > 32767) throw new ProtocolError(`i16 out of range: ${value}`);
    return this.u16(value & 0xffff);
  }

  u32(value: number): this {
    if (!Number.isInteger(value) || value < 0 || value > 0xffffffff) throw new ProtocolError(`u32 out of range: ${value}`);
    this.bytes.push((value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff);
    return this;
  }

  f64(value: number): this {
    if (!Number.isFinite(value)) throw new ProtocolError('Invalid number');
    const data = new Uint8Array(8);
    new DataView(data.buffer).setFloat64(0, value);
    this.bytes.push(...data);
    return this;
  }

  toBytes(): Uint8Array {
    return Uint8Array.from(this.bytes);
  }
}

export class ByteReader {
  private offset = 0;

  constructor(private readonly bytes: Uint8Array) {}

  get remaining(): number {
    return this.bytes.length - this.offset;
  }

  u8(): number {
    const value = this.bytes[this.offset];
    if (value === undefined) throw new ProtocolError('Message ended early');
    this.offset++;
    return value;
  }

  i8(): number {
    const value = this.u8();
    return value > 127 ? value - 256 : value;
  }

  u16(): number {
    return (this.u8() << 8) | this.u8();
  }

  i16(): number {
    const value = this.u16();
    return value > 32767 ? value - 65536 : value;
  }

  u32(): number {
    return ((this.u8() << 24) | (this.u8() << 16) | (this.u8() << 8) | this.u8()) >>> 0;
  }

  f64(): number {
    if (this.remaining < 8) throw new ProtocolError('Message ended early');
    const value = new DataView(this.bytes.buffer, this.bytes.byteOffset + this.offset, 8).getFloat64(0);
    if (!Number.isFinite(value)) throw new ProtocolError('Invalid number');
    this.offset += 8;
    return value;
  }

  /** Throws unless the whole message has been read, so trailing garbage is not silently accepted. */
  finish(): void {
    if (this.remaining !== 0) throw new ProtocolError(`${this.remaining} unexpected bytes at the end of the message`);
  }
}
