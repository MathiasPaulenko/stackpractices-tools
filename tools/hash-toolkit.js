/* Hash Toolkit — text, file and HMAC hashing entirely in the browser. */
(function () {
  'use strict';

  /* ---------- incremental hash primitives ---------- */

  function leftRotate32(x, n) {
    return ((x << n) | (x >>> (32 - n))) | 0;
  }

  function rightRotate32(x, n) {
    return ((x >>> n) | (x << (32 - n))) | 0;
  }

  function readBe32(bytes, offset) {
    return ((bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3]) | 0;
  }

  function writeBe32(out, offset, value) {
    out[offset] = (value >>> 24) & 255;
    out[offset + 1] = (value >>> 16) & 255;
    out[offset + 2] = (value >>> 8) & 255;
    out[offset + 3] = value & 255;
  }

  function writeLe32(out, offset, value) {
    out[offset] = value & 255;
    out[offset + 1] = (value >>> 8) & 255;
    out[offset + 2] = (value >>> 16) & 255;
    out[offset + 3] = (value >>> 24) & 255;
  }

  function bytesToHex(bytes) {
    var hex = '';
    for (var i = 0; i < bytes.length; i++) {
      hex += (bytes[i] >>> 4).toString(16) + (bytes[i] & 15).toString(16);
    }
    return hex;
  }

  function bitLengthParts(length) {
    return {
      high: Math.floor(length / 536870912) >>> 0,
      low: (length << 3) >>> 0,
    };
  }

  function MD5Hash() {
    this.h = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476];
    this.buffer = new Uint8Array(64);
    this.bufferLength = 0;
    this.length = 0;
  }

  var MD5_K = new Array(64);
  for (var md5i = 0; md5i < 64; md5i++) {
    MD5_K[md5i] = Math.floor(Math.abs(Math.sin(md5i + 1)) * 4294967296) | 0;
  }
  var MD5_S = [
    7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
    5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
    4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
    6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
  ];

  MD5Hash.prototype.processBlock = function (block, offset) {
    var x = new Array(16);
    for (var i = 0; i < 16; i++) {
      var o = offset + i * 4;
      x[i] = (block[o] | (block[o + 1] << 8) | (block[o + 2] << 16) | (block[o + 3] << 24)) | 0;
    }
    var a = this.h[0] | 0;
    var b = this.h[1] | 0;
    var c = this.h[2] | 0;
    var d = this.h[3] | 0;
    for (var j = 0; j < 64; j++) {
      var f;
      var g;
      if (j < 16) {
        f = (b & c) | (~b & d);
        g = j;
      } else if (j < 32) {
        f = (d & b) | (~d & c);
        g = (5 * j + 1) % 16;
      } else if (j < 48) {
        f = b ^ c ^ d;
        g = (3 * j + 5) % 16;
      } else {
        f = c ^ (b | ~d);
        g = (7 * j) % 16;
      }
      var tmp = d;
      d = c;
      c = b;
      b = (b + leftRotate32((a + f + MD5_K[j] + x[g]) | 0, MD5_S[j])) | 0;
      a = tmp;
    }
    this.h[0] = (this.h[0] + a) | 0;
    this.h[1] = (this.h[1] + b) | 0;
    this.h[2] = (this.h[2] + c) | 0;
    this.h[3] = (this.h[3] + d) | 0;
  };

  MD5Hash.prototype.update = function (bytes) {
    this.length += bytes.length;
    var offset = 0;
    if (this.bufferLength) {
      var needed = 64 - this.bufferLength;
      var copied = Math.min(needed, bytes.length);
      this.buffer.set(bytes.subarray(0, copied), this.bufferLength);
      this.bufferLength += copied;
      offset += copied;
      if (this.bufferLength === 64) {
        this.processBlock(this.buffer, 0);
        this.bufferLength = 0;
      }
    }
    while (offset + 64 <= bytes.length) {
      this.processBlock(bytes, offset);
      offset += 64;
    }
    if (offset < bytes.length) {
      this.buffer.set(bytes.subarray(offset), 0);
      this.bufferLength = bytes.length - offset;
    }
  };

  MD5Hash.prototype.digest = function () {
    var padding = new Uint8Array(64);
    padding[0] = 0x80;
    var padLength = this.bufferLength < 56 ? 56 - this.bufferLength : 120 - this.bufferLength;
    var length = bitLengthParts(this.length);
    this.update(padding.subarray(0, padLength));
    var lengthBytes = new Uint8Array(8);
    writeLe32(lengthBytes, 0, length.low);
    writeLe32(lengthBytes, 4, length.high);
    this.update(lengthBytes);
    var out = new Uint8Array(16);
    for (var i = 0; i < 4; i++) writeLe32(out, i * 4, this.h[i]);
    return bytesToHex(out);
  };

  function SHA1Hash() {
    this.h = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0];
    this.buffer = new Uint8Array(64);
    this.bufferLength = 0;
    this.length = 0;
  }

  SHA1Hash.prototype.processBlock = function (block, offset) {
    var w = new Array(80);
    for (var i = 0; i < 16; i++) w[i] = readBe32(block, offset + i * 4);
    for (var t = 16; t < 80; t++) w[t] = leftRotate32((w[t - 3] ^ w[t - 8] ^ w[t - 14] ^ w[t - 16]) | 0, 1);
    var a = this.h[0] | 0;
    var b = this.h[1] | 0;
    var c = this.h[2] | 0;
    var d = this.h[3] | 0;
    var e = this.h[4] | 0;
    for (var j = 0; j < 80; j++) {
      var f;
      var k;
      if (j < 20) {
        f = (b & c) | (~b & d);
        k = 0x5a827999;
      } else if (j < 40) {
        f = b ^ c ^ d;
        k = 0x6ed9eba1;
      } else if (j < 60) {
        f = (b & c) | (b & d) | (c & d);
        k = 0x8f1bbcdc;
      } else {
        f = b ^ c ^ d;
        k = 0xca62c1d6;
      }
      var temp = (leftRotate32(a, 5) + f + e + k + w[j]) | 0;
      e = d;
      d = c;
      c = leftRotate32(b, 30);
      b = a;
      a = temp;
    }
    this.h[0] = (this.h[0] + a) | 0;
    this.h[1] = (this.h[1] + b) | 0;
    this.h[2] = (this.h[2] + c) | 0;
    this.h[3] = (this.h[3] + d) | 0;
    this.h[4] = (this.h[4] + e) | 0;
  };

  SHA1Hash.prototype.update = MD5Hash.prototype.update;

  SHA1Hash.prototype.digest = function () {
    var padding = new Uint8Array(64);
    padding[0] = 0x80;
    var padLength = this.bufferLength < 56 ? 56 - this.bufferLength : 120 - this.bufferLength;
    var length = bitLengthParts(this.length);
    this.update(padding.subarray(0, padLength));
    var lengthBytes = new Uint8Array(8);
    writeBe32(lengthBytes, 0, length.high);
    writeBe32(lengthBytes, 4, length.low);
    this.update(lengthBytes);
    var out = new Uint8Array(20);
    for (var i = 0; i < 5; i++) writeBe32(out, i * 4, this.h[i]);
    return bytesToHex(out);
  };

  var SHA256_K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];

  function SHA256Hash() {
    this.h = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    this.buffer = new Uint8Array(64);
    this.bufferLength = 0;
    this.length = 0;
  }

  SHA256Hash.prototype.processBlock = function (block, offset) {
    var w = new Array(64);
    for (var i = 0; i < 16; i++) w[i] = readBe32(block, offset + i * 4);
    for (var t = 16; t < 64; t++) {
      var x0 = w[t - 15];
      var x1 = w[t - 2];
      var s0 = rightRotate32(x0, 7) ^ rightRotate32(x0, 18) ^ (x0 >>> 3);
      var s1 = rightRotate32(x1, 17) ^ rightRotate32(x1, 19) ^ (x1 >>> 10);
      w[t] = (w[t - 16] + s0 + w[t - 7] + s1) | 0;
    }
    var a = this.h[0] | 0;
    var b = this.h[1] | 0;
    var c = this.h[2] | 0;
    var d = this.h[3] | 0;
    var e = this.h[4] | 0;
    var f = this.h[5] | 0;
    var g = this.h[6] | 0;
    var h = this.h[7] | 0;
    for (var j = 0; j < 64; j++) {
      var bs1 = rightRotate32(e, 6) ^ rightRotate32(e, 11) ^ rightRotate32(e, 25);
      var ch = (e & f) ^ (~e & g);
      var temp1 = (h + bs1 + ch + SHA256_K[j] + w[j]) | 0;
      var bs0 = rightRotate32(a, 2) ^ rightRotate32(a, 13) ^ rightRotate32(a, 22);
      var maj = (a & b) ^ (a & c) ^ (b & c);
      var temp2 = (bs0 + maj) | 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) | 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) | 0;
    }
    this.h[0] = (this.h[0] + a) | 0;
    this.h[1] = (this.h[1] + b) | 0;
    this.h[2] = (this.h[2] + c) | 0;
    this.h[3] = (this.h[3] + d) | 0;
    this.h[4] = (this.h[4] + e) | 0;
    this.h[5] = (this.h[5] + f) | 0;
    this.h[6] = (this.h[6] + g) | 0;
    this.h[7] = (this.h[7] + h) | 0;
  };

  SHA256Hash.prototype.update = MD5Hash.prototype.update;
  SHA256Hash.prototype.digest = function () {
    var padding = new Uint8Array(64);
    padding[0] = 0x80;
    var padLength = this.bufferLength < 56 ? 56 - this.bufferLength : 120 - this.bufferLength;
    var length = bitLengthParts(this.length);
    this.update(padding.subarray(0, padLength));
    var lengthBytes = new Uint8Array(8);
    writeBe32(lengthBytes, 0, length.high);
    writeBe32(lengthBytes, 4, length.low);
    this.update(lengthBytes);
    var out = new Uint8Array(32);
    for (var i = 0; i < 8; i++) writeBe32(out, i * 4, this.h[i]);
    return bytesToHex(out);
  };

  function splitHex64(hex) {
    return [parseInt(hex.slice(0, 8), 16) | 0, parseInt(hex.slice(8), 16) | 0];
  }

  var SHA512_K_HEX = '428a2f98d728ae22 7137449123ef65cd b5c0fbcfec4d3b2f e9b5dba58189dbbc 3956c25bf348b538 59f111f1b605d019 923f82a4af194f9b ab1c5ed5da6d8118 d807aa98a3030242 12835b0145706fbe 243185be4ee4b28c 550c7dc3d5ffb4e2 72be5d74f27b896f 80deb1fe3b1696b1 9bdc06a725c71235 c19bf174cf692694 e49b69c19ef14ad2 efbe4786384f25e3 0fc19dc68b8cd5b5 240ca1cc77ac9c65 2de92c6f592b0275 4a7484aa6ea6e483 5cb0a9dcbd41fbd4 76f988da831153b5 983e5152ee66dfab a831c66d2db43210 b00327c898fb213f bf597fc7beef0ee4 c6e00bf33da88fc2 d5a79147930aa725 06ca6351e003826f 142929670a0e6e70 27b70a8546d22ffc 2e1b21385c26c926 4d2c6dfc5ac42aed 53380d139d95b3df 650a73548baf63de 766a0abb3c77b2a8 81c2c92e47edaee6 92722c851482353b a2bfe8a14cf10364 a81a664bbc423001 c24b8b70d0f89791 c76c51a30654be30 d192e819d6ef5218 d69906245565a910 f40e35855771202a 106aa07032bbd1b8 19a4c116b8d2d0c8 1e376c085141ab53 2748774cdf8eeb99 34b0bcb5e19b48a8 391c0cb3c5c95a63 4ed8aa4ae3418acb 5b9cca4f7763e373 682e6ff3d6b2b8a3 748f82ee5defb2fc 78a5636f43172f60 84c87814a1f0ab72 8cc702081a6439ec 90befffa23631e28 a4506cebde82bde9 bef9a3f7b2c67915 c67178f2e372532b ca273eceea26619c d186b8c721c0c207 eada7dd6cde0eb1e f57d4f7fee6ed178 06f067aa72176fba 0a637dc5a2c898a6 113f9804bef90dae 1b710b35131c471b 28db77f523047d84 32caab7b40c72493 3c9ebe0a15c9bebc 431d67c49c100d4c 4cc5d4becb3e42b6 597f299cfc657e2a 5fcb6fab3ad6faec 6c44198c4a475817';
  var SHA512_K = [];
  SHA512_K_HEX.split(' ').forEach(function (hex) {
    var pair = splitHex64(hex);
    SHA512_K.push(pair[0], pair[1]);
  });

  function rotr64(h, l, n) {
    if (n < 32) {
      return [((h >>> n) | (l << (32 - n))) | 0, ((l >>> n) | (h << (32 - n))) | 0];
    }
    n -= 32;
    return [((l >>> n) | (h << (32 - n))) | 0, ((h >>> n) | (l << (32 - n))) | 0];
  }

  function shr64(h, l, n) {
    if (n < 32) return [(h >>> n) | 0, ((l >>> n) | (h << (32 - n))) | 0];
    return [0, (h >>> (n - 32)) | 0];
  }

  function add64many() {
    var hi = 0;
    var lo = 0;
    for (var i = 0; i < arguments.length; i += 2) {
      var oldLo = lo;
      var addLo = arguments[i + 1] >>> 0;
      var addHi = arguments[i] >>> 0;
      lo = (lo + addLo) >>> 0;
      var carry = lo < oldLo ? 1 : 0;
      hi = (hi + addHi + carry) >>> 0;
    }
    return [hi | 0, lo | 0];
  }

  function SHA512Hash(is384) {
    var iv = is384
      ? 'cbbb9d5dc1059ed8 629a292a367cd507 9159015a3070dd17 152fecd8f70e5939 67332667ffc00b31 8eb44a8768581511 db0c2e0d64f98fa7 47b5481dbefa4fa4'
      : '6a09e667f3bcc908 bb67ae8584caa73b 3c6ef372fe94f82b a54ff53a5f1d36f1 510e527fade682d1 9b05688c2b3e6c1f 1f83d9abfb41bd6b 5be0cd19137e2179';
    this.h = [];
    iv.split(' ').forEach(function (hex) {
      var pair = splitHex64(hex);
      this.h.push(pair[0], pair[1]);
    }, this);
    this.is384 = is384;
    this.buffer = new Uint8Array(128);
    this.bufferLength = 0;
    this.length = 0;
  }

  SHA512Hash.prototype.processBlock = function (block, offset) {
    var w = new Array(160);
    for (var i = 0; i < 16; i++) {
      var o = offset + i * 8;
      w[i * 2] = readBe32(block, o);
      w[i * 2 + 1] = readBe32(block, o + 4);
    }
    for (var t = 16; t < 80; t++) {
      var x1h = w[(t - 2) * 2];
      var x1l = w[(t - 2) * 2 + 1];
      var r19 = rotr64(x1h, x1l, 19);
      var r61 = rotr64(x1h, x1l, 61);
      var s6 = shr64(x1h, x1l, 6);
      var ss1h = r19[0] ^ r61[0] ^ s6[0];
      var ss1l = r19[1] ^ r61[1] ^ s6[1];
      var x0h = w[(t - 15) * 2];
      var x0l = w[(t - 15) * 2 + 1];
      var r1 = rotr64(x0h, x0l, 1);
      var r8 = rotr64(x0h, x0l, 8);
      var s7 = shr64(x0h, x0l, 7);
      var ss0h = r1[0] ^ r8[0] ^ s7[0];
      var ss0l = r1[1] ^ r8[1] ^ s7[1];
      var sum = add64many(
        ss1h, ss1l,
        w[(t - 7) * 2], w[(t - 7) * 2 + 1],
        ss0h, ss0l,
        w[(t - 16) * 2], w[(t - 16) * 2 + 1]
      );
      w[t * 2] = sum[0];
      w[t * 2 + 1] = sum[1];
    }

    var ah = this.h[0], al = this.h[1];
    var bh = this.h[2], bl = this.h[3];
    var ch = this.h[4], cl = this.h[5];
    var dh = this.h[6], dl = this.h[7];
    var eh = this.h[8], el = this.h[9];
    var fh = this.h[10], fl = this.h[11];
    var gh = this.h[12], gl = this.h[13];
    var hh = this.h[14], hl = this.h[15];

    for (var j = 0; j < 80; j++) {
      var er14 = rotr64(eh, el, 14);
      var er18 = rotr64(eh, el, 18);
      var er41 = rotr64(eh, el, 41);
      var bs1h = er14[0] ^ er18[0] ^ er41[0];
      var bs1l = er14[1] ^ er18[1] ^ er41[1];
      var chh = (eh & fh) ^ (~eh & gh);
      var chl = (el & fl) ^ (~el & gl);
      var t1 = add64many(hh, hl, bs1h, bs1l, chh, chl, SHA512_K[j * 2], SHA512_K[j * 2 + 1], w[j * 2], w[j * 2 + 1]);

      var ar28 = rotr64(ah, al, 28);
      var ar34 = rotr64(ah, al, 34);
      var ar39 = rotr64(ah, al, 39);
      var bs0h = ar28[0] ^ ar34[0] ^ ar39[0];
      var bs0l = ar28[1] ^ ar34[1] ^ ar39[1];
      var majh = (ah & bh) ^ (ah & ch) ^ (bh & ch);
      var majl = (al & bl) ^ (al & cl) ^ (bl & cl);
      var t2 = add64many(bs0h, bs0l, majh, majl);

      hh = gh; hl = gl;
      gh = fh; gl = fl;
      fh = eh; fl = el;
      var nextE = add64many(dh, dl, t1[0], t1[1]);
      eh = nextE[0]; el = nextE[1];
      dh = ch; dl = cl;
      ch = bh; cl = bl;
      bh = ah; bl = al;
      var nextA = add64many(t1[0], t1[1], t2[0], t2[1]);
      ah = nextA[0]; al = nextA[1];
    }

    var words = [ah, al, bh, bl, ch, cl, dh, dl, eh, el, fh, fl, gh, gl, hh, hl];
    for (var wi = 0; wi < 16; wi += 2) {
      var total = add64many(this.h[wi], this.h[wi + 1], words[wi], words[wi + 1]);
      this.h[wi] = total[0];
      this.h[wi + 1] = total[1];
    }
  };

  SHA512Hash.prototype.update = function (bytes) {
    this.length += bytes.length;
    var offset = 0;
    if (this.bufferLength) {
      var needed = 128 - this.bufferLength;
      var copied = Math.min(needed, bytes.length);
      this.buffer.set(bytes.subarray(0, copied), this.bufferLength);
      this.bufferLength += copied;
      offset += copied;
      if (this.bufferLength === 128) {
        this.processBlock(this.buffer, 0);
        this.bufferLength = 0;
      }
    }
    while (offset + 128 <= bytes.length) {
      this.processBlock(bytes, offset);
      offset += 128;
    }
    if (offset < bytes.length) {
      this.buffer.set(bytes.subarray(offset), 0);
      this.bufferLength = bytes.length - offset;
    }
  };

  SHA512Hash.prototype.digest = function () {
    var padding = new Uint8Array(128);
    padding[0] = 0x80;
    var padLength = this.bufferLength < 112 ? 112 - this.bufferLength : 240 - this.bufferLength;
    var length = bitLengthParts(this.length);
    this.update(padding.subarray(0, padLength));
    var lengthBytes = new Uint8Array(16);
    writeBe32(lengthBytes, 8, length.high);
    writeBe32(lengthBytes, 12, length.low);
    this.update(lengthBytes);
    var wordCount = this.is384 ? 6 : 8;
    var out = new Uint8Array(wordCount * 8);
    for (var i = 0; i < wordCount; i++) {
      writeBe32(out, i * 8, this.h[i * 2]);
      writeBe32(out, i * 8 + 4, this.h[i * 2 + 1]);
    }
    return bytesToHex(out);
  };

  function createHasher(algorithm) {
    if (algorithm === 'md5') return new MD5Hash();
    if (algorithm === 'sha1') return new SHA1Hash();
    if (algorithm === 'sha256') return new SHA256Hash();
    if (algorithm === 'sha384') return new SHA512Hash(true);
    if (algorithm === 'sha512') return new SHA512Hash(false);
    throw new Error('Unsupported hash algorithm: ' + algorithm);
  }

  function hashBytes(algorithm, bytes) {
    var hasher = createHasher(algorithm);
    hasher.update(bytes);
    return hasher.digest();
  }

  var HashCore = {
    createHasher: createHasher,
    hashBytes: hashBytes,
  };
  if (typeof globalThis !== 'undefined') globalThis.HashToolkitCore = HashCore;

  /* ---------- UI ---------- */

  var root = typeof document !== 'undefined' ? document.getElementById('hg-root') : null;
  if (!root) return;

  var i18nEl = document.getElementById('hg-i18n');
  var t = {};
  try { t = JSON.parse(i18nEl.textContent); } catch (e) { return; }

  function tr(key, vars) {
    var s = t[key] || key;
    if (vars) Object.keys(vars).forEach(function (k) { s = s.replace('{' + k + '}', vars[k]); });
    return s;
  }

  var els = {
    textInput: document.getElementById('hg-text-input'),
    panelText: document.getElementById('hg-panel-text'),
    panelFile: document.getElementById('hg-panel-file'),
    panelHmac: document.getElementById('hg-panel-hmac'),
    modeText: document.getElementById('hg-mode-text'),
    modeFile: document.getElementById('hg-mode-file'),
    modeHmac: document.getElementById('hg-mode-hmac'),
    drop: document.getElementById('hg-drop'),
    fileInput: document.getElementById('hg-file-input'),
    fileMeta: document.getElementById('hg-file-meta'),
    progressWrap: document.getElementById('hg-progress-wrap'),
    progressBar: document.getElementById('hg-progress-bar'),
    progressText: document.getElementById('hg-progress-text'),
    cancelFile: document.getElementById('hg-cancel-file'),
    compare: document.getElementById('hg-compare'),
    comparePanel: document.getElementById('hg-compare-panel'),
    compareStatus: document.getElementById('hg-compare-status'),
    hmacMessage: document.getElementById('hg-hmac-message'),
    hmacSecret: document.getElementById('hg-hmac-secret'),
    hmacAlg: document.getElementById('hg-hmac-alg'),
    hmacExpected: document.getElementById('hg-hmac-expected'),
    hmacStatus: document.getElementById('hg-hmac-status'),
    status: document.getElementById('hg-status'),
    outputTitle: document.getElementById('hg-output-title'),
    results: document.getElementById('hg-results'),
    share: document.getElementById('hg-share'),
    byteInspector: document.getElementById('hg-byte-inspector'),
    normSelect: document.getElementById('hg-normalization'),
    hmacProvider: document.getElementById('hg-hmac-provider'),
  };

  var textEncoder = new TextEncoder();
  var algorithms = [
    { id: 'md5', label: 'MD5', webcrypto: null },
    { id: 'sha1', label: 'SHA-1', webcrypto: 'SHA-1' },
    { id: 'sha256', label: 'SHA-256', webcrypto: 'SHA-256' },
    { id: 'sha384', label: 'SHA-384', webcrypto: 'SHA-384' },
    { id: 'sha512', label: 'SHA-512', webcrypto: 'SHA-512' },
  ];

  var state = {
    mode: 'text',
    textHashes: [],
    fileHashes: [],
    fileName: '',
    hmacHex: '',
    hmacAlgorithm: 'sha256',
  };

  var textRun = 0;
  var fileRun = 0;
  var hmacRun = 0;

  function textNode(s) { return document.createTextNode(s); }

  function setBadge(container, kind, message) {
    container.textContent = '';
    if (!message) return;
    var badge = document.createElement('span');
    badge.className = kind === 'ok'
      ? 'inline-flex items-center rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-800'
      : kind === 'err'
        ? 'inline-flex items-center rounded-full bg-red-100 px-3 py-1 text-xs font-semibold text-red-800'
        : kind === 'warn'
          ? 'inline-flex items-center rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-800'
          : 'inline-flex items-center rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600';
    badge.textContent = message;
    container.appendChild(badge);
  }

  function bytesFormat(bytes) {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    if (bytes < 1024 * 1024 * 1024) return (bytes / 1024 / 1024).toFixed(1) + ' MB';
    return (bytes / 1024 / 1024 / 1024).toFixed(2) + ' GB';
  }

  function gitBlobPrefix(byteLength) {
    return textEncoder.encode('blob ' + byteLength + String.fromCharCode(0));
  }

  function gitBlobEntry(bytes) {
    var hasher = createHasher('sha1');
    hasher.update(gitBlobPrefix(bytes.length));
    hasher.update(bytes);
    return { id: 'gitblob', label: 'Git blob SHA-1', hex: hasher.digest() };
  }

  function renderByteInspector(bytes, text) {
    var box = els.byteInspector;
    if (!box) return;
    box.textContent = '';
    if (!bytes.length) {
      box.classList.add('hidden');
      return;
    }
    box.classList.remove('hidden');

    var head = document.createElement('div');
    head.className = 'flex flex-wrap items-center gap-2';
    var title = document.createElement('span');
    title.className = 'text-xs font-semibold text-slate-700';
    title.textContent = tr('byteInspectorTitle');
    head.appendChild(title);
    var count = document.createElement('span');
    count.className = 'rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600';
    count.textContent = tr('byteCount', { bytes: bytesFormat(bytes.length) });
    head.appendChild(count);
    box.appendChild(head);

    var chips = [];
    if (bytes[bytes.length - 1] === 0x0a) chips.push(tr('chipTrailingNewline'));
    var hasCrlf = false;
    for (var ci = 0; ci + 1 < bytes.length; ci++) {
      if (bytes[ci] === 0x0d && bytes[ci + 1] === 0x0a) { hasCrlf = true; break; }
    }
    if (hasCrlf) chips.push(tr('chipCrlf'));
    if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) chips.push(tr('chipBom'));
    if (/[​‌‍⁠﻿]/.test(text)) chips.push(tr('chipZeroWidth'));
    if (chips.length) {
      var chipRow = document.createElement('div');
      chipRow.className = 'mt-2 flex flex-wrap gap-1.5';
      chips.forEach(function (chipText) {
        var chip = document.createElement('span');
        chip.className = 'rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800';
        chip.textContent = chipText;
        chipRow.appendChild(chip);
      });
      box.appendChild(chipRow);
    }

    var limit = Math.min(bytes.length, 64);
    var hexRow = document.createElement('div');
    hexRow.className = 'mt-2 overflow-x-auto rounded-lg bg-slate-900 px-3 py-2 font-mono text-xs leading-relaxed text-slate-200';
    for (var i = 0; i < limit; i++) {
      var b = bytes[i];
      var span = document.createElement('span');
      span.textContent = b.toString(16).padStart(2, '0') + ' ';
      if (b === 0x0a || b === 0x0d) span.className = 'rounded bg-amber-400 px-0.5 font-bold text-slate-900';
      else if (b === 0x09 || b < 0x20 || b === 0x7f) span.className = 'rounded bg-sky-400 px-0.5 font-bold text-slate-900';
      else if (i < 3 && bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) span.className = 'rounded bg-fuchsia-400 px-0.5 font-bold text-slate-900';
      hexRow.appendChild(span);
    }
    if (bytes.length > limit) {
      var more = document.createElement('span');
      more.className = 'text-slate-400';
      more.textContent = '… ' + tr('firstBytesShown', { count: limit });
      hexRow.appendChild(more);
    }
    box.appendChild(hexRow);
  }

  function normalizeExpectedHash(raw) {
    var input = String(raw || '').trim().toLowerCase();
    if (!input) return null;
    var validLengths = { 32: 'md5', 40: 'sha1', 64: 'sha256', 96: 'sha384', 128: 'sha512' };
    var contiguous = input.match(/[0-9a-f]{32,128}/g) || [];
    for (var i = 0; i < contiguous.length; i++) {
      if (validLengths[contiguous[i].length]) {
        return { hex: contiguous[i], algorithm: validLengths[contiguous[i].length], valid: true };
      }
    }
    var stripped = input
      .replace(/sha-?512|sha-?384|sha-?256|sha-?1|md5/g, ' ')
      .replace(/[^0-9a-f]/g, '');
    if (validLengths[stripped.length]) {
      return { hex: stripped, algorithm: validLengths[stripped.length], valid: true };
    }
    return { hex: stripped, algorithm: null, valid: false };
  }

  function compareHex(a, b) {
    if (a.length !== b.length) return false;
    var diff = 0;
    for (var i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return diff === 0;
  }

  function copyText(text, button, doneKey, labelKey) {
    if (!text) return;
    function done() {
      if (!button) return;
      button.textContent = tr(doneKey || 'copied');
      window.setTimeout(function () { button.textContent = tr(labelKey || 'copyHash'); }, 1400);
    }
    function legacyCopy() {
      var area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', 'readonly');
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      try {
        if (document.execCommand('copy')) done();
      } catch (e) { /* clipboard unavailable */ }
      document.body.removeChild(area);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, legacyCopy);
      return;
    }
    legacyCopy();
  }

  function algorithmNote(id) {
    if (id === 'md5') return tr('legacyNote');
    if (id === 'sha1') return tr('sha1Note');
    if (id === 'gitblob') return 'git hash-object';
    return '';
  }

  function clearResults(message) {
    els.results.textContent = '';
    var empty = document.createElement('p');
    empty.className = 'px-4 py-8 text-center text-sm text-slate-500';
    empty.textContent = message;
    els.results.appendChild(empty);
  }

  function renderHashRows(entries, filename) {
    els.results.textContent = '';
    var wrap = document.createElement('div');
    wrap.className = 'divide-y divide-slate-200';
    entries.forEach(function (entry) {
      var row = document.createElement('div');
      row.className = 'px-4 py-3';

      var head = document.createElement('div');
      head.className = 'flex flex-wrap items-center justify-between gap-2';
      var left = document.createElement('div');
      left.className = 'flex min-w-0 flex-wrap items-center gap-2';
      var name = document.createElement('span');
      name.className = 'text-sm font-semibold text-slate-900';
      name.textContent = entry.label;
      left.appendChild(name);
      var note = algorithmNote(entry.id);
      if (note) {
        var noteEl = document.createElement('span');
        noteEl.className = 'rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800';
        noteEl.textContent = note;
        left.appendChild(noteEl);
      }
      head.appendChild(left);

      var actions = document.createElement('div');
      actions.className = 'flex flex-wrap gap-2';
      var copyHash = document.createElement('button');
      copyHash.type = 'button';
      copyHash.className = 'rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100';
      copyHash.textContent = tr('copyHash');
      copyHash.setAttribute('data-copy-hash', entry.hex);
      actions.appendChild(copyHash);
      if (filename) {
        var copyChecksum = document.createElement('button');
        copyChecksum.type = 'button';
        copyChecksum.className = 'rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100';
        copyChecksum.textContent = tr('copyChecksum');
        copyChecksum.setAttribute('data-copy-checksum', entry.hex + '  ' + filename);
        actions.appendChild(copyChecksum);
      }
      head.appendChild(actions);
      row.appendChild(head);

      var code = document.createElement('code');
      code.className = 'mt-2 block break-all font-mono text-xs leading-relaxed text-slate-800';
      code.textContent = entry.hex;
      row.appendChild(code);
      wrap.appendChild(row);
    });
    els.results.appendChild(wrap);
  }

  function updateCompare(entries) {
    var raw = els.compare.value;
    if (!raw.trim()) {
      setBadge(els.compareStatus, 'neutral', tr('compareEmpty'));
      return;
    }
    var expected = normalizeExpectedHash(raw);
    if (!expected || !expected.valid) {
      setBadge(els.compareStatus, 'warn', tr('compareInvalid'));
      return;
    }
    if (!entries.length) {
      setBadge(els.compareStatus, 'neutral', tr('compareWaiting'));
      return;
    }
    for (var i = 0; i < entries.length; i++) {
      if (compareHex(entries[i].hex, expected.hex)) {
        setBadge(els.compareStatus, 'ok', tr('compareMatch', { algorithm: entries[i].label }));
        return;
      }
    }
    var relevant = entries.filter(function (entry) { return entry.id === expected.algorithm; });
    if (!relevant.length) {
      setBadge(els.compareStatus, 'neutral', tr('compareWaiting'));
      return;
    }
    setBadge(els.compareStatus, 'err', tr('compareMismatch', { algorithm: relevant[0].label }));
  }

  function updateHmacCompare(hex) {
    var raw = els.hmacExpected.value;
    if (!raw.trim()) {
      setBadge(els.hmacStatus, 'neutral', tr('hmacCompareEmpty'));
      return;
    }
    var expected = normalizeExpectedHash(raw);
    if (!expected || !expected.valid) {
      setBadge(els.hmacStatus, 'warn', tr('compareInvalid'));
      return;
    }
    if (!hex) {
      setBadge(els.hmacStatus, 'neutral', tr('compareWaiting'));
      return;
    }
    if (compareHex(hex, expected.hex)) {
      setBadge(els.hmacStatus, 'ok', tr('hmacMatch'));
    } else {
      setBadge(els.hmacStatus, 'err', tr('hmacMismatch'));
    }
  }

  function bufferToHex(buffer) {
    return bytesToHex(new Uint8Array(buffer));
  }

  function digestWithWebCrypto(algorithm, bytes) {
    if (!window.crypto || !window.crypto.subtle) return Promise.resolve(null);
    return window.crypto.subtle.digest(algorithm, bytes).then(bufferToHex, function () { return null; });
  }

  function syncHash() {
    var payload = { v: 1, m: state.mode };
    var text = els.textInput.value;
    var compare = els.compare.value;
    var hmacMessage = els.hmacMessage.value;
    var hmacExpected = els.hmacExpected.value;
    if (text && text.length < 1200) payload.t = text;
    if (compare && compare.length < 240) payload.c = compare;
    if (hmacMessage && hmacMessage.length < 1200) payload.hm = hmacMessage;
    if (hmacExpected && hmacExpected.length < 240) payload.hv = hmacExpected;
    if (els.hmacAlg.value !== 'sha256') payload.ha = els.hmacAlg.value;
    if (els.hmacProvider && els.hmacProvider.value !== 'generic') payload.p = els.hmacProvider.value;
    if (els.normSelect && els.normSelect.value !== 'none') payload.n = els.normSelect.value;
    var hasShareableState = Boolean(payload.t || payload.c || payload.hm || payload.hv || payload.ha || payload.p || payload.n || payload.m !== 'text');
    if (!hasShareableState) {
      repairHash();
      return;
    }
    var encoded;
    try {
      encoded = encodeURIComponent(JSON.stringify(payload));
    } catch (e) { return; }
    try {
      history.replaceState(null, '', location.pathname + location.search + '#hash=' + encoded);
    } catch (e) { /* ignore */ }
  }

  function repairHash() {
    try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* ignore */ }
  }

  function loadHash() {
    if (!location.hash || location.hash.indexOf('#hash=') !== 0) return;
    var payload;
    try {
      payload = JSON.parse(decodeURIComponent(location.hash.slice('#hash='.length)));
    } catch (e) {
      repairHash();
      return;
    }
    if (!payload || typeof payload !== 'object') {
      repairHash();
      return;
    }
    if (['text', 'file', 'hmac'].indexOf(payload.m) >= 0) state.mode = payload.m;
    if (typeof payload.t === 'string' && payload.t.length < 1200) els.textInput.value = payload.t;
    if (typeof payload.c === 'string' && payload.c.length < 240) els.compare.value = payload.c;
    if (typeof payload.hm === 'string' && payload.hm.length < 1200) els.hmacMessage.value = payload.hm;
    if (typeof payload.hv === 'string' && payload.hv.length < 240) els.hmacExpected.value = payload.hv;
    if (['sha1', 'sha256', 'sha384', 'sha512'].indexOf(payload.ha) >= 0) {
      state.hmacAlgorithm = payload.ha;
      els.hmacAlg.value = payload.ha;
    }
    if (els.hmacProvider && ['generic', 'github', 'stripe', 'slack'].indexOf(payload.p) >= 0) {
      els.hmacProvider.value = payload.p;
    }
    if (els.normSelect && ['none', 'NFC', 'NFD'].indexOf(payload.n) >= 0) {
      els.normSelect.value = payload.n;
    }
    applyProviderConstraints();
  }

  var textTimer = null;
  function scheduleTextRender() {
    window.clearTimeout(textTimer);
    textTimer = window.setTimeout(renderTextHashes, 120);
    syncHash();
  }

  function renderTextHashes() {
    var run = ++textRun;
    var input = els.textInput.value;
    if (!input) {
      state.textHashes = [];
      setBadge(els.status, 'neutral', tr('emptyText'));
      clearResults(tr('emptyTextDetail'));
      renderByteInspector(new Uint8Array(0), '');
      updateCompare(stateModeEntries());
      return;
    }
    setBadge(els.status, 'neutral', tr('hashing'));
    var normForm = els.normSelect ? els.normSelect.value : 'none';
    if (normForm !== 'none' && input.normalize) input = input.normalize(normForm);
    var bytes = textEncoder.encode(input);
    renderByteInspector(bytes, input);
    var jobs = algorithms.map(function (algorithm) {
      if (!algorithm.webcrypto) {
        return Promise.resolve({ id: algorithm.id, label: algorithm.label, hex: hashBytes('md5', bytes) });
      }
      return digestWithWebCrypto(algorithm.webcrypto, bytes).then(function (hex) {
        return { id: algorithm.id, label: algorithm.label, hex: hex || hashBytes(algorithm.id, bytes) };
      });
    });
    Promise.all(jobs).then(function (entries) {
      if (run !== textRun || state.mode !== 'text') return;
      entries.push(gitBlobEntry(bytes));
      state.textHashes = entries;
      setBadge(els.status, 'ok', tr('hashesReady', { bytes: bytesFormat(bytes.length) }));
      renderHashRows(entries, '');
      updateCompare(entries);
    });
  }

  function stateModeEntries() {
    if (state.mode === 'file') return state.fileHashes;
    return state.textHashes;
  }

  function setProgressAria(pct) {
    var bar = els.progressBar.parentElement;
    if (bar && bar.getAttribute('role') === 'progressbar') bar.setAttribute('aria-valuenow', String(pct));
  }

  function resetFileProgress() {
    els.progressWrap.classList.add('hidden');
    els.progressBar.style.width = '0%';
    setProgressAria(0);
    els.progressText.textContent = '';
    els.cancelFile.disabled = true;
  }

  function renderFileMeta(file) {
    els.fileMeta.textContent = '';
    if (!file) return;
    var box = document.createElement('div');
    box.className = 'mt-3 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700';
    var name = document.createElement('div');
    name.className = 'break-all font-medium text-slate-900';
    name.textContent = file.name || tr('unnamedFile');
    var meta = document.createElement('div');
    meta.className = 'mt-1 text-xs text-slate-500';
    meta.textContent = bytesFormat(file.size) + (file.type ? ' · ' + file.type : '');
    box.appendChild(name);
    box.appendChild(meta);
    els.fileMeta.appendChild(box);
  }

  function hashFile(file) {
    if (!file) return;
    var run = ++fileRun;
    state.fileHashes = [];
    state.fileName = file.name || tr('unnamedFile');
    renderFileMeta(file);
    setBadge(els.status, 'neutral', tr('readingFile'));
    clearResults(tr('readingFileDetail'));
    els.progressWrap.classList.remove('hidden');
    els.cancelFile.disabled = false;

    var hashers = algorithms.map(function (algorithm) {
      return { id: algorithm.id, label: algorithm.label, hasher: createHasher(algorithm.id) };
    });
    var gitHasher = createHasher('sha1');
    gitHasher.update(gitBlobPrefix(file.size));
    hashers.push({ id: 'gitblob', label: 'Git blob SHA-1', hasher: gitHasher });
    var chunkSize = 4 * 1024 * 1024;
    var offset = 0;

    function step() {
      if (run !== fileRun) return;
      if (offset >= file.size) {
        var entries = hashers.map(function (entry) {
          return { id: entry.id, label: entry.label, hex: entry.hasher.digest() };
        });
        state.fileHashes = entries;
        els.progressBar.style.width = '100%';
        els.progressText.textContent = tr('progressDone');
        setProgressAria(100);
        els.cancelFile.disabled = true;
        if (state.mode === 'file') {
          setBadge(els.status, 'ok', tr('fileReady', { size: bytesFormat(file.size) }));
          renderHashRows(entries, state.fileName);
          updateCompare(entries);
        }
        window.setTimeout(function () {
          if (run === fileRun) els.progressWrap.classList.add('hidden');
        }, 1200);
        return;
      }
      var end = Math.min(offset + chunkSize, file.size);
      file.slice(offset, end).arrayBuffer().then(function (buffer) {
        if (run !== fileRun) return;
        var bytes = new Uint8Array(buffer);
        hashers.forEach(function (entry) { entry.hasher.update(bytes); });
        offset = end;
        var pct = file.size ? Math.round((offset / file.size) * 100) : 100;
        els.progressBar.style.width = pct + '%';
        setProgressAria(pct);
        els.progressText.textContent = tr('progressLine', { pct: pct, read: bytesFormat(offset), total: bytesFormat(file.size) });
        step();
      }, function () {
        if (run !== fileRun) return;
        els.cancelFile.disabled = true;
        if (state.mode === 'file') {
          setBadge(els.status, 'err', tr('fileError'));
          clearResults(tr('fileErrorDetail'));
        }
      });
    }

    step();
  }

  function cancelFileHash() {
    fileRun++;
    state.fileHashes = [];
    resetFileProgress();
    setBadge(els.status, 'neutral', tr('fileCancelled'));
    clearResults(tr('emptyFileDetail'));
    updateCompare([]);
  }

  function hmacAlgorithmName(id) {
    if (id === 'sha1') return 'SHA-1';
    if (id === 'sha256') return 'SHA-256';
    if (id === 'sha384') return 'SHA-384';
    return 'SHA-512';
  }

  function hmacLabel(id) {
    return 'HMAC-' + hmacAlgorithmName(id).replace('SHA-', 'SHA');
  }

  var hmacTimer = null;
  function scheduleHmacRender() {
    window.clearTimeout(hmacTimer);
    hmacTimer = window.setTimeout(renderHmac, 120);
    syncHash();
  }

  function hmacProviderInfo(provider, hex, ts) {
    if (provider === 'github') {
      var prefix = state.hmacAlgorithm === 'sha1' ? 'sha1=' : 'sha256=';
      var headerName = state.hmacAlgorithm === 'sha1' ? 'X-Hub-Signature' : 'X-Hub-Signature-256';
      return { headers: [headerName + ': ' + prefix + hex] };
    }
    if (provider === 'stripe') {
      return { headers: ['Stripe-Signature: t=' + ts + ',v1=' + hex] };
    }
    if (provider === 'slack') {
      return { headers: ['X-Slack-Request-Timestamp: ' + ts, 'X-Slack-Signature: v0=' + hex] };
    }
    return null;
  }

  function renderSignedCurl(provider, hex, ts, payload) {
    var info = hmacProviderInfo(provider, hex, ts);
    if (!info) return;
    var wrap = document.createElement('div');
    wrap.className = 'border-t border-slate-200 px-4 py-3';
    var title = document.createElement('div');
    title.className = 'flex flex-wrap items-center justify-between gap-2';
    var label = document.createElement('span');
    label.className = 'text-sm font-semibold text-slate-900';
    label.textContent = tr('curlTitle');
    title.appendChild(label);
    var copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100';
    copyBtn.textContent = tr('copyHash');
    title.appendChild(copyBtn);
    wrap.appendChild(title);

    var bs = String.fromCharCode(92);
    var lines = ['curl -X POST "http://localhost:3000/webhook" ' + bs, '  -H "Content-Type: application/json" ' + bs];
    info.headers.forEach(function (h) {
      lines.push('  -H "' + h + '" ' + bs);
    });
    var sq = String.fromCharCode(39);
    var escapedBody = payload.split(sq).join(sq + bs + sq + sq);
    lines.push('  --data-binary ' + sq + escapedBody + sq);
    var cmd = lines.join(String.fromCharCode(10));
    var pre = document.createElement('pre');
    pre.className = 'mt-2 overflow-x-auto rounded-lg bg-slate-900 px-3 py-2 font-mono text-xs leading-relaxed text-slate-100';
    pre.textContent = cmd;
    wrap.appendChild(pre);
    var note = document.createElement('p');
    note.className = 'mt-2 text-xs leading-relaxed text-slate-500';
    note.textContent = tr('curlNote', { ts: ts });
    wrap.appendChild(note);
    copyBtn.addEventListener('click', function () { copyText(cmd, copyBtn, 'copied', 'copyHash'); });
    els.results.appendChild(wrap);
  }

  function renderHmac() {
    var run = ++hmacRun;
    var message = els.hmacMessage.value;
    var secret = els.hmacSecret.value;
    var algorithm = els.hmacAlg.value;
    var provider = els.hmacProvider ? els.hmacProvider.value : 'generic';
    var ts = Math.floor(Date.now() / 1000);
    var signingInput = message;
    if (provider === 'stripe') signingInput = ts + '.' + message;
    else if (provider === 'slack') signingInput = 'v0:' + ts + ':' + message;
    state.hmacAlgorithm = algorithm;
    if (!message || !secret) {
      state.hmacHex = '';
      setBadge(els.status, 'neutral', tr('emptyHmac'));
      clearResults(tr('emptyHmacDetail'));
      updateHmacCompare('');
      return;
    }
    if (!window.crypto || !window.crypto.subtle) {
      setBadge(els.status, 'err', tr('webcryptoMissing'));
      clearResults(tr('webcryptoMissingDetail'));
      return;
    }
    setBadge(els.status, 'neutral', tr('hashing'));
    var keyBytes = textEncoder.encode(secret);
    var messageBytes = textEncoder.encode(signingInput);
    window.crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: hmacAlgorithmName(algorithm) }, false, ['sign'])
      .then(function (key) {
        return window.crypto.subtle.sign('HMAC', key, messageBytes);
      })
      .then(function (signature) {
        if (run !== hmacRun || state.mode !== 'hmac') return;
        var hex = bufferToHex(signature);
        state.hmacHex = hex;
        setBadge(els.status, 'ok', tr('hmacReady'));
        renderHashRows([{ id: algorithm, label: hmacLabel(algorithm), hex: hex }], '');
        if (provider !== 'generic') renderSignedCurl(provider, hex, ts, message);
        updateHmacCompare(hex);
      }, function () {
        if (run !== hmacRun || state.mode !== 'hmac') return;
        state.hmacHex = '';
        setBadge(els.status, 'err', tr('hmacError'));
        clearResults(tr('hmacErrorDetail'));
      });
  }

  function renderMode() {
    if (state.mode === 'file') {
      if (state.fileHashes.length) {
        setBadge(els.status, 'ok', tr('fileHashesReady'));
        renderHashRows(state.fileHashes, state.fileName);
      } else {
        setBadge(els.status, 'neutral', tr('emptyFile'));
        clearResults(tr('emptyFileDetail'));
      }
      updateCompare(state.fileHashes);
    } else if (state.mode === 'hmac') {
      renderHmac();
    } else {
      renderTextHashes();
    }
  }

  function setMode(mode) {
    state.mode = mode;
    els.panelText.classList.toggle('hidden', mode !== 'text');
    els.panelFile.classList.toggle('hidden', mode !== 'file');
    els.panelHmac.classList.toggle('hidden', mode !== 'hmac');
    els.comparePanel.classList.toggle('hidden', mode === 'hmac');
    var titleKey = mode === 'file' ? 'outputTitleFile' : mode === 'hmac' ? 'outputTitleHmac' : 'outputTitleText';
    els.outputTitle.textContent = tr(titleKey);
    [els.modeText, els.modeFile, els.modeHmac].forEach(function (button) {
      var active = button.getAttribute('data-mode') === mode;
      button.className = active
        ? 'rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white'
        : 'rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100';
    });
    renderMode();
    syncHash();
  }

  els.results.addEventListener('click', function (event) {
    var target = event.target;
    if (!(target instanceof HTMLElement)) return;
    var hashButton = target.closest('[data-copy-hash]');
    if (hashButton) {
      copyText(hashButton.getAttribute('data-copy-hash') || '', hashButton, 'copied', 'copyHash');
      return;
    }
    var checksumButton = target.closest('[data-copy-checksum]');
    if (checksumButton) {
      copyText(checksumButton.getAttribute('data-copy-checksum') || '', checksumButton, 'copied', 'copyChecksum');
    }
  });

  els.textInput.addEventListener('input', scheduleTextRender);
  els.compare.addEventListener('input', function () {
    updateCompare(stateModeEntries());
    syncHash();
  });
  function applyProviderConstraints() {
    if (!els.hmacProvider) return;
    var provider = els.hmacProvider.value;
    if (provider === 'stripe' || provider === 'slack') {
      els.hmacAlg.value = 'sha256';
      els.hmacAlg.disabled = true;
    } else {
      els.hmacAlg.disabled = false;
    }
  }

  if (els.normSelect) els.normSelect.addEventListener('change', function () { scheduleTextRender(); });
  if (els.hmacProvider) els.hmacProvider.addEventListener('change', function () { applyProviderConstraints(); scheduleHmacRender(); });
  els.hmacMessage.addEventListener('input', scheduleHmacRender);
  els.hmacSecret.addEventListener('input', scheduleHmacRender);
  els.hmacAlg.addEventListener('change', scheduleHmacRender);
  els.hmacExpected.addEventListener('input', function () {
    updateHmacCompare(state.hmacHex);
    syncHash();
  });

  els.modeText.addEventListener('click', function () { setMode('text'); });
  els.modeFile.addEventListener('click', function () { setMode('file'); });
  els.modeHmac.addEventListener('click', function () { setMode('hmac'); });

  els.drop.addEventListener('click', function () { els.fileInput.click(); });
  els.drop.addEventListener('keydown', function (event) {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      els.fileInput.click();
    }
  });
  els.drop.addEventListener('dragover', function (event) {
    event.preventDefault();
    els.drop.classList.add('border-brand-500', 'bg-brand-50');
  });
  els.drop.addEventListener('dragleave', function () {
    els.drop.classList.remove('border-brand-500', 'bg-brand-50');
  });
  els.drop.addEventListener('drop', function (event) {
    event.preventDefault();
    els.drop.classList.remove('border-brand-500', 'bg-brand-50');
    if (event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files.length) {
      hashFile(event.dataTransfer.files[0]);
    }
  });
  els.fileInput.addEventListener('change', function () {
    if (els.fileInput.files && els.fileInput.files.length) hashFile(els.fileInput.files[0]);
    els.fileInput.value = '';
  });
  els.cancelFile.addEventListener('click', cancelFileHash);

  els.share.addEventListener('click', function () {
    syncHash();
    copyText(location.href, els.share, 'copiedLink', 'shareLabel');
  });

  window.addEventListener('hashchange', function () {
    loadHash();
    setMode(state.mode);
  });

  loadHash();
  els.hmacAlg.value = state.hmacAlgorithm;
  applyProviderConstraints();
  resetFileProgress();
  updateCompare([]);
  updateHmacCompare('');
  setMode(state.mode);
  window.__hashToolkitReady = true;
})();
