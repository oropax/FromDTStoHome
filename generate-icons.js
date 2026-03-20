// PWA 아이콘 생성 스크립트 (node generate-icons.js 로 1회 실행)
// Node.js 내장 zlib 만으로 PNG 생성 (외부 의존성 없음)
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

function createPNG(size) {
  const width = size;
  const height = size;

  // 각 픽셀 RGBA 계산
  const pixels = Buffer.alloc(width * height * 4);
  const cx = width / 2;
  const cy = height / 2;
  const r = size * 0.42;
  const innerR = size * 0.30;
  const cornerR = size * 0.18;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.sqrt(dx * dx + dy * dy);

      // 배경: 검정 둥근 사각형
      const inRoundedRect =
        x >= cornerR && x < width - cornerR && (y >= 0 && y < height) ||
        y >= cornerR && y < height - cornerR && (x >= 0 && x < width) ||
        (Math.sqrt(Math.pow(x - cornerR, 2) + Math.pow(y - cornerR, 2)) < cornerR) ||
        (Math.sqrt(Math.pow(x - (width - cornerR), 2) + Math.pow(y - cornerR, 2)) < cornerR) ||
        (Math.sqrt(Math.pow(x - cornerR, 2) + Math.pow(y - (height - cornerR), 2)) < cornerR) ||
        (Math.sqrt(Math.pow(x - (width - cornerR), 2) + Math.pow(y - (height - cornerR), 2)) < cornerR);

      if (!inRoundedRect) {
        pixels[idx] = 0; pixels[idx+1] = 0; pixels[idx+2] = 0; pixels[idx+3] = 0; // 투명
        continue;
      }

      // 버스 아이콘 (단순화된 버스 모양, 초록색)
      const bx = (x - cx) / (size * 0.35);
      const by = (y - cy) / (size * 0.30);

      // 버스 본체
      const inBody = Math.abs(bx) < 0.9 && by > -1.0 && by < 0.7;
      // 버스 지붕 (위쪽 둥근 부분)
      const inRoof = Math.abs(bx) < 0.8 && by > -1.4 && by < -0.9;
      // 창문 (안 쪽 밝은 부분)
      const inWindow = (Math.abs(bx) > 0.25 && Math.abs(bx) < 0.75 && by > -0.9 && by < -0.3) ||
                       (Math.abs(bx) < 0.15 && by > -0.9 && by < -0.3);
      // 바퀴
      const wheel1 = Math.sqrt(Math.pow(bx - 0.55, 2) + Math.pow(by - 0.75, 2)) < 0.25;
      const wheel2 = Math.sqrt(Math.pow(bx + 0.55, 2) + Math.pow(by - 0.75, 2)) < 0.25;

      if (wheel1 || wheel2) {
        pixels[idx] = 48; pixels[idx+1] = 48; pixels[idx+2] = 48; pixels[idx+3] = 255;
      } else if (inWindow) {
        pixels[idx] = 0; pixels[idx+1] = 180; pixels[idx+2] = 255; pixels[idx+3] = 200;
      } else if (inBody || inRoof) {
        pixels[idx] = 48; pixels[idx+1] = 209; pixels[idx+2] = 88; pixels[idx+3] = 255; // #30d158
      } else {
        pixels[idx] = 0; pixels[idx+1] = 0; pixels[idx+2] = 0; pixels[idx+3] = 255; // 배경 검정
      }
    }
  }

  // PNG 인코딩
  // 필터 타입 0 (None) 적용: 각 행 앞에 0x00 바이트 추가
  const rawRows = [];
  for (let y = 0; y < height; y++) {
    const row = Buffer.alloc(1 + width * 4);
    row[0] = 0; // filter type None
    pixels.copy(row, 1, y * width * 4, (y + 1) * width * 4);
    rawRows.push(row);
  }
  const raw = Buffer.concat(rawRows);
  const compressed = zlib.deflateSync(raw, { level: 6 });

  // 청크 생성
  function chunk(type, data) {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const typeB = Buffer.from(type, 'ascii');
    const crcBuf = Buffer.concat([typeB, data]);
    const crc = crc32(crcBuf);
    const crcB = Buffer.alloc(4);
    crcB.writeInt32BE(crc, 0);
    return Buffer.concat([len, typeB, data, crcB]);
  }

  // CRC32
  const crcTable = (() => {
    const t = new Int32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let j = 0; j < 8; j++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      t[i] = c;
    }
    return t;
  })();
  function crc32(buf) {
    let c = -1;
    for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    return c ^ -1;
  }

  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdrData = Buffer.alloc(13);
  ihdrData.writeUInt32BE(width, 0);
  ihdrData.writeUInt32BE(height, 4);
  ihdrData[8] = 8;  // bit depth
  ihdrData[9] = 6;  // color type: RGBA
  ihdrData[10] = 0; // compression
  ihdrData[11] = 0; // filter
  ihdrData[12] = 0; // interlace

  return Buffer.concat([sig, chunk('IHDR', ihdrData), chunk('IDAT', compressed), chunk('IEND', Buffer.alloc(0))]);
}

const publicDir = path.join(__dirname, 'public');
fs.writeFileSync(path.join(publicDir, 'icon-192.png'), createPNG(192));
fs.writeFileSync(path.join(publicDir, 'icon-512.png'), createPNG(512));
console.log('아이콘 생성 완료: public/icon-192.png, public/icon-512.png');
